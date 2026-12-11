// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { createElement } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { CourseCalendar } from "@/components/course-calendar";
import type { CalendarEvent } from "@/lib/domain/course-calendar";

beforeAll(() => {
  vi.stubGlobal("__UI_SDK_STRICT__", true);
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  HTMLElement.prototype.showPopover = () => {};
  HTMLElement.prototype.hidePopover = () => {};
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const style = document.createElement("style");
  style.textContent = "[popover] { display: block !important }";
  document.head.append(style);
});

afterEach(cleanup);

function entry(uid: string, title: string, location: string, description: string): CalendarEvent {
  return { uid, title, location, description, allDay: false,
    start: "2026-08-12T10:00:00.000Z", end: "2026-08-12T10:29:00.000Z",
    startsAt: "2026-08-12T08:00:00.000Z", endsAt: "2026-08-12T08:29:00.000Z" };
}

const alpha = entry("alpha", "Kurztermin Alpha", "online: https://meet.example.invalid/alpha", "Bitte Kamera an.");
const beta = entry("beta", "Kurztermin Beta", "A336", "");

function week() {
  return render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: [alpha, beta] },
  }));
}

/* Two short entries side by side show hardly more than their start; each opens its own details, which give title,
   time, room and description in full — the online room as a link. */
it("opens the full details of a short week entry on the entry itself", async () => {
  week();
  const trigger = screen.getByRole("button", { name: "10:00–10:29 Kurztermin Alpha" });
  await act(async () => fireEvent.click(trigger));

  const details = await screen.findByRole("dialog", { name: "Kurztermin Alpha" });
  expect(details.textContent).toContain("10:00–10:29");
  expect(details.textContent).toContain("Bitte Kamera an.");
  expect(details.querySelector("a")?.getAttribute("href")).toBe("https://meet.example.invalid/alpha");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" })));
  const other = await screen.findByRole("dialog", { name: "Kurztermin Beta" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(other.textContent).toContain("A336");
});

it("opens the details of an all-day entry as well", async () => {
  const holiday: CalendarEvent = { uid: "holiday", title: "Studientag", location: "", description: "Keine Vorlesungen.", allDay: true,
    start: "2026-08-13", end: "2026-08-13", startsAt: "2026-08-12T22:00:00.000Z", endsAt: "2026-08-13T22:00:00.000Z" };
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: [holiday] },
  }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Ganztägig: Studientag" })));
  const details = await screen.findByRole("dialog", { name: "Studientag" });
  expect(details.textContent).toContain("ganztägig");
  expect(details.textContent).toContain("Keine Vorlesungen.");
});

it("lets an agent open a week entry's details by its name", async () => {
  const agent = createAgent();
  week();
  const [details] = agent.snapshot().filter((item) => item.component === "popover");
  expect(details.buttons).toEqual(["10:00–10:29 Kurztermin Alpha", "10:00–10:29 Kurztermin Beta"]);

  const result = await agent.act({ steps: [{ ref: details.ref, action: "press", args: ["10:00–10:29 Kurztermin Beta"] }] });
  expect(result.ok, result.error?.message).toBe(true);
  await screen.findByRole("dialog", { name: "Kurztermin Beta" });
});

/* The calendar reads its feed again after ten minutes, the next time the page is looked at. */
async function readAgain(events: CalendarEvent[]) {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ events }));
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 11 * 60_000);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  });
  await act(async () => {});
  clock.mockRestore();
}

it("shows the open details as the feed has them after it is read again", async () => {
  week();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" })));
  expect((await screen.findByRole("dialog", { name: "Kurztermin Beta" })).textContent).toContain("A336");

  await readAgain([alpha, { ...beta, location: "B201" }]);
  await vi.waitFor(() => expect(screen.getByRole("dialog", { name: "Kurztermin Beta" }).textContent).toContain("B201"));
});

it("keeps the focus on its entry when the feed adds an earlier one on the same day", async () => {
  week();
  const focused = screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" });
  act(() => focused.focus());

  await readAgain([entry("early", "Frühtermin", "", ""), alpha, beta].map((event, index) =>
    index ? event : { ...event, start: "2026-08-12T08:00:00.000Z", end: "2026-08-12T08:29:00.000Z" }));
  expect(screen.getByRole("button", { name: "08:00–08:29 Frühtermin" })).toBeTruthy();
  expect(document.activeElement).toBe(focused);
});

it("widens a day by the entries it sets side by side", () => {
  const twelve = Array.from({ length: 12 }, (_, index) => entry(`parallel-${index}`, `Parallel ${index}`, "", ""));
  const { container } = render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: twelve },
  }));
  const grid = container.querySelector<HTMLElement>("[class*=weekGrid]")!;
  expect(grid.style.gridTemplateColumns).toBe("4.5rem minmax(9rem, 1fr) minmax(9rem, 1fr) minmax(72rem, 1fr) minmax(9rem, 1fr) minmax(9rem, 1fr)");
  expect(grid.style.minWidth).toBe("112.5rem");
});

it("names the day an entry running past midnight ends on", async () => {
  const late = { ...entry("late", "Nachtschicht", "", ""), start: "2026-08-12T23:55:00.000Z", end: "2026-08-13T00:10:00.000Z" };
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: [late] },
  }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Nachtschicht/u })));
  expect((await screen.findByRole("dialog", { name: "Nachtschicht" })).textContent).toContain("23:55 – 13.08., 00:10");
});

it("opens each all-day entry's own details, also beside one over several days with the same start and no UID", async () => {
  const allDay = (title: string, location: string, end: string): CalendarEvent => ({ uid: "", title, location, description: "",
    allDay: true, start: "2026-08-12", end, startsAt: "2026-08-11T22:00:00.000Z", endsAt: `${end}T22:00:00.000Z` });
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: [allDay("Eintägiger Hinweis", "A100", "2026-08-12"), allDay("Mehrtägiger Hinweis", "B200", "2026-08-14")] },
  }));
  await act(async () => {});
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Ganztägig: Eintägiger Hinweis" })));
  expect((await screen.findByRole("dialog", { name: "Eintägiger Hinweis" })).textContent).toContain("A100");
});

it("names the end and its day on a short entry running past midnight", () => {
  const late = { ...entry("late", "Kurz vor Mitternacht", "", ""), start: "2026-08-12T23:55:00.000Z", end: "2026-08-13T23:59:00.000Z" };
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: [late] },
  }));
  expect(screen.getByRole("button", { name: "23:55 – 13.08., 23:59 Kurz vor Mitternacht" })).toBeTruthy();
});

it("brings a focused entry back into view when a day before it grows", async () => {
  week();
  const focused = screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" });
  act(() => focused.focus());
  const scrolled = vi.spyOn(focused, "scrollIntoView");

  await readAgain([alpha, beta, ...Array.from({ length: 3 }, (_, index) =>
    ({ ...entry(`monday-${index}`, `Montag ${index}`, "", ""), start: "2026-08-10T10:00:00.000Z", end: "2026-08-10T11:00:00.000Z" }))]);
  expect(document.activeElement).toBe(focused);
  expect(scrolled).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
});

it("closes the month's details of an entry the feed no longer has, and gives the focus to its day", async () => {
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "month",
    initialResult: { kind: "available", events: [alpha, beta] },
  }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Kurztermin Beta — Details anzeigen/u })));
  const details = screen.getByRole("article", { name: "Termindetails: Kurztermin Beta" });
  await vi.waitFor(() => expect(document.activeElement).toBe(details));

  await readAgain([alpha]);
  expect(screen.queryByRole("article", { name: /Termindetails/u })).toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Woche für Mittwoch, 12. August öffnen" })));
});

it("closes the open details of an entry the feed no longer has, rather than show another one in its place", async () => {
  const note = (title: string, location: string) => ({ ...entry("", title, location, ""), uid: "" });
  const [a, b] = [note("Hinweis A", "A100"), note("Hinweis B", "B200")];
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "week",
    initialResult: { kind: "available", events: [a, b] },
  }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "10:00–10:29 Hinweis A" })));
  const details = await screen.findByRole("dialog", { name: "Hinweis A" });
  act(() => details.focus());

  await readAgain([b]);
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: "Wochenkalender" })));
});

it("brings a focused entry back into view when its own day sets it in another column", async () => {
  week();
  const focused = screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" });
  act(() => focused.focus());
  const scrolled = vi.spyOn(focused, "scrollIntoView");

  // Alpha gone, Beta moves from the second column to the first; the day stays as wide as it was.
  await readAgain([beta, entry("other", "Anderer Termin", "", "")]);
  expect(document.activeElement).toBe(focused);
  expect(scrolled).toHaveBeenCalled();
});

it("closes the month's details of an entry moved out of its day's first three", async () => {
  const at = (uid: string, title: string, hour: string) =>
    ({ ...entry(uid, title, "", ""), start: `2026-08-12T${hour}:00:00.000Z`, end: `2026-08-12T${hour}:30:00.000Z` });
  const three = [at("one", "Erster", "09"), at("two", "Zweiter", "10"), at("three", "Dritter", "11")];
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "month",
    initialResult: { kind: "available", events: three },
  }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Dritter — Details anzeigen/u })));
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("article", { name: "Termindetails: Dritter" })));

  await readAgain([at("early", "Früher", "08"), ...three]);
  expect(screen.queryByRole("article", { name: /Termindetails/u })).toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Woche für Mittwoch, 12. August öffnen" })));
});
