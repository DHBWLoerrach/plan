// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { DayGridNow } from "@/components/day-grid-now";

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockReset();
});
afterEach(() => {
  cleanup();
  // The minute between two requests for the grid ends before the next test, as on a page left open.
  vi.runOnlyPendingTimers();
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

it("asks for the grid anew once the clock runs past its end, and again a minute later while it still ends before now", () => {
  // 10:50 in Berlin, the grids fitted to an entry ending at 10:00 and so ending at 11:00.
  vi.setSystemTime(new Date("2026-12-11T09:50:00Z"));
  const grid = { day: "2026-12-11", fromHour: 6, toHour: 11 };
  const { container } = render(createElement("div", null, createElement(DayGridNow, grid), createElement(DayGridNow, grid)));
  expect(container.querySelectorAll(".day-grid__now")).toHaveLength(2);
  expect(refresh).not.toHaveBeenCalled();

  act(() => vi.advanceTimersByTime(10 * 60_000));
  expect(container.querySelectorAll(".day-grid__now")).toHaveLength(2);
  expect(refresh).not.toHaveBeenCalled();

  // Past 11:00 the line would leave the grid: the page is asked for it anew, once for both grids.
  act(() => vi.advanceTimersByTime(60_000));
  expect(refresh).toHaveBeenCalledOnce();
  // A server whose clock lags behind still answers with hours up to 11:00; it is asked again, but not before a minute.
  act(() => vi.advanceTimersByTime(40_000));
  expect(refresh).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(20_000));
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("keeps asking after the system clock has been set back, which does not hold the next request off", () => {
  vi.setSystemTime(new Date("2026-12-11T10:01:00Z"));
  render(createElement(DayGridNow, { day: "2026-12-11", fromHour: 6, toHour: 11 }));
  expect(refresh).toHaveBeenCalledOnce();

  // The clock is corrected by half an hour back to 10:31 and runs past 11:00 once more.
  act(() => vi.setSystemTime(new Date("2026-12-11T09:31:00Z")));
  expect(refresh).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(31 * 60_000));
  expect(refresh).toHaveBeenCalledTimes(2);
});
