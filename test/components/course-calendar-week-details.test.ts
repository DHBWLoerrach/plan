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

/* The calendar reads its feed again after ten minutes, at the next turn of its timer or when the page is looked at
   again; `answer` is what the feed then says. */
async function timeToReadAgain(answer: CalendarEvent[]) {
  vi.mocked(fetch).mockReset().mockResolvedValueOnce(Response.json({ events: answer }));
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 11 * 60_000);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await act(async () => {});
  clock.mockRestore();
}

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

/* Reading the feed again replaces every entry: under open details or a focused entry it would change or take away what
   is being read or about to be pressed. */
it("waits with reading the feed again while an entry's details are open, and reads it once they are closed", async () => {
  week();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" })));
  const details = await screen.findByRole("dialog", { name: "Kurztermin Beta" });

  await timeToReadAgain([alpha]);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Kurztermin Beta" }).textContent).toContain("A336");

  await act(async () => fireEvent.keyDown(details, { key: "Escape" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  act(() => screen.getByRole("button", { name: "Nächste Woche" }).focus());
  await timeToReadAgain([alpha]);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(screen.queryByRole("button", { name: /Kurztermin Beta/u })).toBeNull());
});

it("waits while the focus is on an entry of the grid", async () => {
  week();
  act(() => screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" }).focus());
  await timeToReadAgain([alpha]);
  expect(fetch).not.toHaveBeenCalled();
});

it("waits while an entry's details in the month are open", async () => {
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "month",
    initialResult: { kind: "available", events: [alpha, beta] },
  }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" })));
  await screen.findByRole("dialog", { name: "Kurztermin Beta" });
  await timeToReadAgain([alpha]);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Kurztermin Beta" })).toBeTruthy();
});

it("drops an answer that arrives once an entry's details have been opened, and asks again later", async () => {
  week();
  let answer!: (response: Response) => void;
  vi.mocked(fetch).mockReset().mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 11 * 60_000);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(fetch).toHaveBeenCalledTimes(1);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" })));
  await act(async () => answer(Response.json({ events: [alpha] })));
  expect(screen.getByRole("dialog", { name: "Kurztermin Beta" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "10:00–10:29 Kurztermin Beta" })).toBeTruthy();
  clock.mockRestore();
});

it("opens a month entry's details in the same panel as the week's, and gives the focus back on Escape", async () => {
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "month",
    initialResult: { kind: "available", events: [alpha, beta] },
  }));
  const trigger = screen.getByRole("button", { name: "10:00–10:29 Kurztermin Alpha" });
  await act(async () => fireEvent.click(trigger));
  const details = await screen.findByRole("dialog", { name: "Kurztermin Alpha" });
  expect(details.textContent).toContain("10:00–10:29");
  expect(details.querySelector("a")?.getAttribute("href")).toBe("https://meet.example.invalid/alpha");

  await act(async () => fireEvent.keyDown(details, { key: "Escape" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(trigger);
});

it("lets a period someone opened answer, even when a refresh in the background falls due meanwhile", async () => {
  week();
  let answer!: (response: Response) => void;
  vi.mocked(fetch).mockReset().mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Nächste Woche" })));
  expect(fetch).toHaveBeenCalledTimes(1);

  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 11 * 60_000);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(fetch).toHaveBeenCalledTimes(1);

  const next = { ...entry("next", "Termin der nächsten Woche", "", ""), start: "2026-08-19T10:00:00.000Z", end: "2026-08-19T11:00:00.000Z" };
  await act(async () => answer(Response.json({ events: [next] })));
  act(() => screen.getByRole("region", { name: "Wochenkalender" }).focus());
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "10:00–11:00 Termin der nächsten Woche" })).toBeTruthy());
  expect(screen.getByRole("status").textContent).toBe("Vorlesungskalender wurde aktualisiert.");
  clock.mockRestore();
});

it("waits while the focus is on an entry of the list, such as its online room", async () => {
  render(createElement(CourseCalendar, {
    courseId: "course-1", initialAnchor: "2026-08-10", initialView: "list",
    initialResult: { kind: "available", events: [alpha, beta] },
  }));
  act(() => screen.getByRole("link", { name: /meet\.example\.invalid\/alpha|Online-Raum/u }).focus());
  await timeToReadAgain([beta]);
  expect(fetch).not.toHaveBeenCalled();
});
