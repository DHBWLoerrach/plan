// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { DayViewStart } from "@/components/day-view-start";

/* jsdom lays nothing out: where an element stands on the screen is kept here, scrolling moves all of it, and the
   resize observer is called by hand where content would have grown. */
const tops = new Map<Element, number>();
let resized: (() => void) | null = null;
const scrolledBy = vi.fn((_: number, y: number) => {
  for (const [element, top] of tops) tops.set(element, top - y);
});
const scrolledIntoView = vi.fn(function (this: Element) {
  tops.set(this, 16);
});

beforeAll(() => {
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    unobserve() {}
    disconnect() { resized = null; }
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView = scrolledIntoView;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return { top: tops.get(this) ?? 0 } as DOMRect;
  };
  window.scrollBy = scrolledBy as unknown as typeof window.scrollBy;
});

beforeEach(() => {
  tops.clear();
  scrolledBy.mockClear();
  scrolledIntoView.mockClear();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/intern/heute");
});

const start = () => screen.getByText(/^Kurse des Tages als/u);
const loading = () => createElement("p", { key: "loading", "data-pending": "" }, "Kalendertermine werden geladen…");
const course = () => createElement("a", { key: "course", href: "/intern/kurse/tif24a" }, "TIF24A");
/** Content above grows by so much: everything below it moves down, and the observer hears of it. */
const grow = (pixels: number) => act(() => {
  for (const [element, top] of tops) tops.set(element, top + pixels);
  resized?.();
});

it("takes focus where an address names it, and holds the view in place until the page above it has loaded", () => {
  window.history.replaceState(null, "", "/intern/heute?ansicht=raster#tagesansicht");
  const { rerender } = render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "grid" })));
  expect(document.activeElement).toBe(start());
  expect(start().textContent).toBe("Kurse des Tages als Raster");
  expect(scrolledIntoView).toHaveBeenCalledOnce();

  // The board above grows while loading: the view is brought back to where it stood.
  grow(500);
  expect(scrolledBy).toHaveBeenLastCalledWith(0, 500);
  expect(tops.get(start())).toBe(16);
  expect(resized).not.toBeNull();

  // Once nothing is loading any more, it is held a last time and let go.
  rerender(createElement("div", null, createElement(DayViewStart, { key: "start", view: "grid" })));
  grow(200);
  expect(tops.get(start())).toBe(16);
  expect(resized).toBeNull();
});

it("holds the course tabbed to from the start where it stands while the page above loads", () => {
  window.history.replaceState(null, "", "/intern/heute?ansicht=raster#tagesansicht");
  render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "grid" }), course()));
  const link = screen.getByText("TIF24A");
  tops.set(link, 120);

  // Tabbing moves focus, not the page: the hold goes on, now for the course.
  fireEvent.keyDown(window, { key: "Tab" });
  act(() => link.focus());
  grow(300);
  expect(scrolledBy).toHaveBeenLastCalledWith(0, 300);
  expect(tops.get(link)).toBe(120);
  expect(resized).not.toBeNull();
});

it("lets go when the reader goes back to the view before, whose address does not lead here", () => {
  window.history.replaceState(null, "", "/intern/heute?ansicht=raster#tagesansicht");
  const { rerender } = render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "grid" })));
  expect(resized).not.toBeNull();

  // Back in the list, which is still loading as well: its board arrives and pushes the list down as it would.
  window.history.replaceState(null, "", "/intern/heute");
  rerender(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "list" })));
  expect(resized).toBeNull();
  grow(443);
  expect(scrolledBy).not.toHaveBeenCalled();
});

it("lets go when the address leads to another day, though the view stays the same", () => {
  window.history.replaceState(null, "", "/intern/heute#tagesansicht");
  render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "list" })));
  window.history.replaceState(null, "", "/intern/heute?datum=2026-12-12");
  grow(443);
  expect(scrolledBy).not.toHaveBeenCalled();
  expect(resized).toBeNull();
});

it("lets go when the reader goes back or forward in the history, even to the same page", () => {
  window.history.replaceState(null, "", "/intern/heute#tagesansicht");
  render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "list" })));
  window.history.replaceState(null, "", "/intern/heute");
  fireEvent.popState(window);
  expect(resized).toBeNull();
});

it("holds the view already shown, switched to again, while the page above loads, before the address names it", () => {
  window.history.replaceState(null, "", "/intern/heute");
  render(createElement("div", null, loading(),
    createElement("a", { key: "list", href: "/intern/heute#tagesansicht" }, "Liste"),
    createElement(DayViewStart, { key: "start", view: "list" })));
  fireEvent.click(screen.getByText("Liste"));
  act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement).toBe(start());
  // The app writes the fragment only later; the board grows in between.
  grow(300);
  expect(scrolledBy).toHaveBeenLastCalledWith(0, 300);
  expect(resized).not.toBeNull();
  window.history.replaceState(null, "", "/intern/heute#tagesansicht");
  grow(200);
  expect(scrolledBy).toHaveBeenLastCalledWith(0, 200);
  expect(resized).not.toBeNull();
});

it("follows the switch to the view already shown whatever else the address carries", () => {
  window.history.replaceState(null, "", "/intern/heute?ansicht=raster&utm_source=kalender");
  render(createElement("div", null,
    createElement("a", { href: "/intern/heute?ansicht=raster#tagesansicht" }, "Raster"),
    createElement(DayViewStart, { view: "grid" })));
  fireEvent.click(screen.getByText("Raster"));
  act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement).toBe(start());
});

it("follows the switch to the view already shown whatever the order of the address's parameters", () => {
  window.history.replaceState(null, "", "/intern/heute?ansicht=raster&datum=2026-12-10");
  render(createElement("div", null,
    createElement("a", { href: "/intern/heute?datum=2026-12-10&ansicht=raster#tagesansicht" }, "Raster"),
    createElement(DayViewStart, { view: "grid" })));
  fireEvent.click(screen.getByText("Raster"));
  act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement).toBe(start());
});

it("lets go as soon as the reader scrolls, points or moves the page by keys", () => {
  window.history.replaceState(null, "", "/intern/heute#tagesansicht");
  for (const leave of [() => fireEvent.wheel(window), () => fireEvent.pointerDown(window), () => fireEvent.keyDown(window, { key: "PageDown" })]) {
    render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "list" })));
    expect(resized).not.toBeNull();
    leave();
    expect(resized).toBeNull();
    cleanup();
  }
});

it("lets go after half a minute at the latest, past the time a feed is given to answer", () => {
  window.history.replaceState(null, "", "/intern/heute#tagesansicht");
  render(createElement("div", null, loading(), createElement(DayViewStart, { key: "start", view: "list" })));
  act(() => vi.advanceTimersByTime(29_999));
  expect(resized).not.toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(resized).toBeNull();
});

it("holds nothing where the page has loaded already", () => {
  window.history.replaceState(null, "", "/intern/heute#tagesansicht");
  render(createElement(DayViewStart, { view: "list" }));
  expect(document.activeElement).toBe(start());
  expect(scrolledIntoView).toHaveBeenCalledOnce();
  expect(resized).toBeNull();
});

it("leaves focus where it is on an address without it", () => {
  render(createElement(DayViewStart, { view: "list" }));
  expect(document.activeElement).toBe(document.body);
  expect(scrolledIntoView).not.toHaveBeenCalled();
});

it("follows the switch to the view already shown, which changes nothing else, but not when it opens elsewhere", () => {
  window.history.replaceState(null, "", "/intern/heute");
  render(createElement("div", null,
    createElement("a", { href: "/intern/heute#tagesansicht" }, "Liste"),
    createElement("a", { href: "/intern/heute?ansicht=raster#tagesansicht" }, "Raster"),
    createElement(DayViewStart, { view: "list" })));
  const list = screen.getByText("Liste");
  list.focus();
  // Clicking the other view is left to the navigation and the change of view it brings.
  fireEvent.click(screen.getByText("Raster"));
  act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement).toBe(list);

  // Opened in a new tab, it leaves this one where it is.
  fireEvent.click(list, { metaKey: true });
  fireEvent.click(list, { ctrlKey: true });
  fireEvent.click(list, { button: 1 });
  act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement).toBe(list);

  fireEvent.click(list);
  act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement).toBe(start());
});
