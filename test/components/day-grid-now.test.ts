// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DayGridNow } from "@/components/day-grid-now";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const line = (container: HTMLElement) => container.querySelector<HTMLElement>(".day-grid__now");
const share = (container: HTMLElement) => Number(line(container)?.style.getPropertyValue("--day-grid-now"));

it("marks the Berlin wall time on the grid of today and moves on with the clock", () => {
  // 09:30 UTC is 10:30 in Berlin in winter: three and a half of the grid's thirteen hours.
  vi.setSystemTime(new Date("2026-12-10T09:30:00Z"));
  const { container } = render(createElement(DayGridNow, { day: "2026-12-10", fromHour: 7, toHour: 20 }));
  expect(line(container)?.getAttribute("aria-hidden")).toBe("true");
  expect(line(container)?.textContent).toBe("jetzt");
  expect(share(container)).toBeCloseTo(3.5 / 13);

  act(() => vi.advanceTimersByTime(60 * 60_000));
  expect(share(container)).toBeCloseTo(4.5 / 13);
});

it("draws nothing on another day or outside the grid's hours", () => {
  vi.setSystemTime(new Date("2026-12-10T09:30:00Z"));
  expect(line(render(createElement(DayGridNow, { day: "2026-12-11", fromHour: 7, toHour: 20 })).container)).toBeNull();
  cleanup();
  // 21:30 in Berlin.
  vi.setSystemTime(new Date("2026-12-10T20:30:00Z"));
  expect(line(render(createElement(DayGridNow, { day: "2026-12-10", fromHour: 7, toHour: 20 })).container)).toBeNull();
});
