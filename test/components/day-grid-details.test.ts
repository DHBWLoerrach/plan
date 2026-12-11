// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { createElement } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { DayGridDetails, DayGridEntry, type DayGridEntryDetails } from "@/components/day-grid-details";

beforeAll(() => {
  vi.stubGlobal("__UI_SDK_STRICT__", true);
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

const lecture: DayGridEntryDetails = {
  id: "TIF24A-lecture",
  courseCode: "TIF24A",
  time: "13:00–16:15",
  dateTime: "2026-12-11T13:00",
  title: "Entwicklung Mobiler Apps",
  location: "A233 https://meet.example.invalid/room?pwd=secret",
  description: "Bitte Laptop mitbringen.\nAbgabe bis Freitag.",
};
const seminar: DayGridEntryDetails = { ...lecture, id: "TIF24B-seminar", courseCode: "TIF24B", time: "09:00–12:15", title: "Virtualisierung", location: "", description: "" };

function grid() {
  const placement = { lane: 0, start: 0, end: 0.5, startsEarlier: false, endsLater: false };
  return render(createElement(DayGridDetails, null, createElement("ol", null,
    createElement(DayGridEntry, { ...placement, details: lecture }),
    createElement(DayGridEntry, { ...placement, details: seminar }))));
}

it("names each entry by its time and title and opens its details on a press", async () => {
  grid();
  const entry = screen.getByRole("button", { name: "13:00–16:15 Entwicklung Mobiler Apps" });
  expect(entry.getAttribute("aria-haspopup")).toBe("dialog");
  await act(async () => fireEvent.click(entry));

  const details = await screen.findByRole("dialog", { name: "Entwicklung Mobiler Apps" });
  expect(details.textContent).toContain("TIF24A · 13:00–16:15");
  expect(details.textContent).toContain("A233");
  expect(details.querySelector("a")?.getAttribute("href")).toBe("https://meet.example.invalid/room?pwd=secret");
  expect(details.textContent).toContain("Bitte Laptop mitbringen.\nAbgabe bis Freitag.");
  expect(entry.getAttribute("aria-expanded")).toBe("true");

  await act(async () => fireEvent.keyDown(details, { key: "Escape" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(entry);
});

it("shows one panel, which follows the entry that opened it", async () => {
  grid();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "13:00–16:15 Entwicklung Mobiler Apps" })));
  await screen.findByRole("dialog", { name: "Entwicklung Mobiler Apps" });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "09:00–12:15 Virtualisierung" })));
  const details = await screen.findByRole("dialog", { name: "Virtualisierung" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(details.querySelector("a")).toBeNull();
});

/* One panel serves every entry, so it has no trigger of its own to take a name from while closed. The agent finds it
   by the entries it lists, presses one by its name, and the open panel is named by that entry's title. */
it("lets an agent open an entry's details by the entry's name", async () => {
  const agent = createAgent();
  grid();
  const [details] = agent.snapshot().filter((entry) => entry.component === "popover");
  expect(details.buttons).toEqual(["13:00–16:15 Entwicklung Mobiler Apps", "09:00–12:15 Virtualisierung"]);

  const result = await agent.act({ steps: [{ ref: details.ref, action: "press", args: ["09:00–12:15 Virtualisierung"] }] });
  expect(result.ok, result.error?.message).toBe(true);
  expect(result.open?.[0]).toMatchObject({ label: "Virtualisierung", open: true });
  await screen.findByRole("dialog", { name: "Virtualisierung" });
});

function rect(left: number, width: number): DOMRect {
  return { left, right: left + width, width, top: 0, bottom: 37, height: 37, x: left, y: 0, toJSON: () => ({}) };
}

/* Chrome leaves an entry a few pixels clear of the sticky course column where it is, mostly covered; the grid scrolls
   it beside the column instead, with room for its focus outline. */
it("scrolls an entry focused from the keyboard clear of the course column", () => {
  const { container } = render(createElement("div", { className: "day-grid" },
    createElement("div", { className: "day-grid__course" },
      createElement("div", { className: "day-grid__label" }),
      createElement(DayGridDetails, null, createElement("ol", null,
        createElement(DayGridEntry, { lane: 0, start: 0.2, end: 0.25, startsEarlier: false, endsLater: false, details: lecture }))))));
  const region = container.querySelector<HTMLElement>(".day-grid")!;
  const entry = screen.getByRole("button", { name: "13:00–16:15 Entwicklung Mobiler Apps" });
  Object.defineProperty(region, "clientWidth", { value: 286 });
  region.getBoundingClientRect = () => rect(0, 288);
  container.querySelector(".day-grid__label")!.getBoundingClientRect = () => rect(1, 112);
  region.scrollLeft = 192;
  entry.getBoundingClientRect = () => rect(90, 30);

  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => entry.focus());
  expect(entry.matches(":focus-visible")).toBe(true);
  expect(region.scrollLeft).toBe(192 - (113 + 8 - 90));

  entry.blur();
  region.scrollLeft = 0;
  entry.getBoundingClientRect = () => rect(270, 30);
  act(() => entry.focus());
  expect(region.scrollLeft).toBe(270 + 30 - (286 - 8));
});
