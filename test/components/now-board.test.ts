// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NowBoard, type NowBoardEntry } from "@/components/now-board";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// In December Berlin is an hour ahead of UTC.
const instant = (wall: string) => new Date(Date.parse(`2026-12-10T${wall}Z`) - 60 * 60_000).toISOString();
const entry = (courseCode: string, title: string, start: string, end: string, time: string): NowBoardEntry => ({
  key: `${courseCode}-${start}`, courseCode, courseHref: `/intern/kurse/${courseCode}?kalender=woche`, title, location: "Raum 108",
  start: `2026-12-10T${start}.000Z`, startsAt: instant(start), endsAt: instant(end), allDay: false, time, dateTime: `2026-12-10T${start}`,
});
const entries = [
  entry("TIF24A", "Mathematik II", "09:00:00", "10:30:00", "09:00–10:30"),
  entry("TIF24B", "Programmieren", "13:00:00", "14:30:00", "13:00–14:30"),
  entry("TIF24A", "Labor", "13:00:00", "16:00:00", "13:00–16:00"),
];
const board = (list = entries, serverNow = Date.parse(instant("10:05:00"))) =>
  createElement(NowBoard, { day: "2026-12-10", serverNow, entries: list, emptyNote: "Heute keine Termine mit Uhrzeit." });
const part = (name: string) => within(screen.getByRole("region", { name }));
const lines = (name: string) => part(name).queryAllByRole("listitem").map((item) => item.textContent);

it("shows what runs and what begins next, following the clock", () => {
  vi.setSystemTime(new Date(instant("10:05:00")));
  render(board());
  expect(lines("Läuft gerade")).toEqual(["09:00–10:30TIF24A Mathematik IIRaum 108noch 25 Min."]);
  expect(part("Läuft gerade").getByRole("link", { name: "TIF24A" }).getAttribute("href")).toBe("/intern/kurse/TIF24A?kalender=woche");
  expect(part("Läuft gerade").getByText("09:00–10:30").getAttribute("datetime")).toBe("2026-12-10T09:00:00");
  expect(lines("Als Nächstes")).toEqual([
    "13:00–14:30TIF24B ProgrammierenRaum 108in 2 Std. 55 Min.",
    "13:00–16:00TIF24A LaborRaum 108in 2 Std. 55 Min.",
  ]);

  act(() => vi.advanceTimersByTime(30 * 60_000));
  expect(lines("Läuft gerade")).toEqual([]);
  expect(part("Läuft gerade").getByText("Gerade läuft kein Termin.")).toBeTruthy();

  act(() => vi.advanceTimersByTime(3 * 60 * 60_000));
  expect(lines("Läuft gerade").map((line) => line?.slice(0, 11))).toEqual(["13:00–14:30", "13:00–16:00"]);
  expect(part("Als Nächstes").getByText("Heute keine weiteren Termine.")).toBeTruthy();
});

it("moves an entry over the moment it starts, seconds included, and counts the time left up to the minute", () => {
  vi.setSystemTime(new Date(instant("10:59:00")));
  render(board([entry("TIF24A", "Labor", "11:00:10", "12:00:00", "11:00:10–12:00")]));
  expect(lines("Als Nächstes")).toEqual(["11:00:10–12:00TIF24A LaborRaum 108in 2 Min."]);
  act(() => vi.advanceTimersByTime(60_000));
  expect(lines("Als Nächstes")).toEqual(["11:00:10–12:00TIF24A LaborRaum 108in 1 Min."]);
  act(() => vi.advanceTimersByTime(9_999));
  expect(lines("Läuft gerade")).toEqual([]);
  act(() => vi.advanceTimersByTime(1));
  expect(lines("Läuft gerade")).toEqual(["11:00:10–12:00TIF24A LaborRaum 108noch 1 Std."]);
});

it("counts down to an entry starting at seconds past the minute in steps of its own", () => {
  vi.setSystemTime(new Date(instant("10:59:00")));
  render(board([entry("TIF24A", "Labor", "11:00:10", "12:00:00", "11:00:10–12:00")]));
  act(() => vi.advanceTimersByTime(9_999));
  expect(lines("Als Nächstes")).toEqual(["11:00:10–12:00TIF24A LaborRaum 108in 2 Min."]);
  act(() => vi.advanceTimersByTime(1));
  expect(lines("Als Nächstes")).toEqual(["11:00:10–12:00TIF24A LaborRaum 108in 1 Min."]);
});

it("follows a clock set back rather than the moment it had planned for", () => {
  vi.setSystemTime(new Date(instant("12:59:00")));
  render(board([entry("TIF24B", "Programmieren", "13:00:00", "13:30:00", "13:00–13:30")]));
  expect(lines("Als Nächstes")).toEqual(["13:00–13:30TIF24B ProgrammierenRaum 108in 1 Min."]);
  vi.setSystemTime(new Date(instant("11:59:00")));
  act(() => vi.advanceTimersByTime(60_000));
  expect(lines("Als Nächstes")).toEqual(["13:00–13:30TIF24B ProgrammierenRaum 108in 1 Std."]);
});

it("keeps keyboard focus on the board when the day ends under an entry running overnight", () => {
  vi.setSystemTime(new Date(instant("23:59:00")));
  const overnight: NowBoardEntry = { ...entry("TIF24A", "Klausur", "23:00:00", "23:59:59", "23:00–02:00"),
    endsAt: new Date(Date.parse(instant("23:00:00")) + 3 * 60 * 60_000).toISOString() };
  render(board([overnight]));
  part("Läuft gerade").getByRole("link", { name: "TIF24A" }).focus();
  act(() => vi.advanceTimersByTime(60_000));
  expect(document.activeElement).toBe(screen.getByText("Dieser Tag ist vorbei."));
});

it("keeps keyboard focus on the board when the day ends under the heading focus fell back to", () => {
  vi.setSystemTime(new Date(instant("23:58:00")));
  render(board([entry("TIF24A", "Spätvorlesung", "23:00:00", "23:59:00", "23:00–23:59")]));
  part("Läuft gerade").getByRole("link", { name: "TIF24A" }).focus();
  act(() => vi.advanceTimersByTime(60_000));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Läuft gerade" }));
  act(() => vi.advanceTimersByTime(60_000));
  expect(document.activeElement).toBe(screen.getByText("Dieser Tag ist vorbei."));
});

it("shows the day still to come when the clock is set back to the day before", () => {
  vi.setSystemTime(new Date(instant("23:59:00")));
  render(board());
  // Past the day it is over; set back to 23:00:05 on the day before, the day is still to come.
  vi.setSystemTime(new Date("2026-12-10T23:00:05Z"));
  act(() => vi.advanceTimersByTime(60_000));
  expect(screen.getByText("Dieser Tag ist vorbei.")).toBeTruthy();
  vi.setSystemTime(new Date("2026-12-09T22:00:05Z"));
  act(() => vi.advanceTimersByTime(60_000));
  expect(new Date().toISOString().slice(0, 13)).toBe("2026-12-09T22");
  expect(screen.queryByText("Dieser Tag ist vorbei.")).toBeNull();
  expect(lines("Als Nächstes").map((line) => line?.slice(0, 11))).toEqual(["09:00–10:30"]);
});

it("ends a day without timed entries too", () => {
  vi.setSystemTime(new Date(instant("23:59:00")));
  render(board([]));
  expect(screen.getByText("Heute keine Termine mit Uhrzeit.")).toBeTruthy();
  act(() => vi.advanceTimersByTime(60_000));
  expect(screen.getByText("Dieser Tag ist vorbei.")).toBeTruthy();
  expect(screen.queryByText("Heute keine Termine mit Uhrzeit.")).toBeNull();
});

it("keeps keyboard focus on the board when a clock set back brings the lists back", () => {
  vi.setSystemTime(new Date("2026-12-10T23:00:05Z"));
  render(board());
  screen.getByText("Dieser Tag ist vorbei.").focus();
  vi.setSystemTime(new Date("2026-12-10T22:00:05Z"));
  act(() => vi.advanceTimersByTime(60_000));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Läuft gerade" }));
});

it("keeps keyboard focus on an entry as it moves from next to running, and on its list once it has ended", () => {
  vi.setSystemTime(new Date(instant("12:59:00")));
  render(board([entry("TIF24B", "Programmieren", "13:00:00", "13:30:00", "13:00–13:30")]));
  part("Als Nächstes").getByRole("link", { name: "TIF24B" }).focus();

  act(() => vi.advanceTimersByTime(60_000));
  expect(document.activeElement).toBe(part("Läuft gerade").getByRole("link", { name: "TIF24B" }));

  act(() => vi.advanceTimersByTime(30 * 60_000));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Läuft gerade" }));
});

it("leaves focus alone once it has left the board", async () => {
  vi.setSystemTime(new Date(instant("12:59:00")));
  render(board([entry("TIF24B", "Programmieren", "13:00:00", "13:30:00", "13:00–13:30")]));
  part("Als Nächstes").getByRole("link", { name: "TIF24B" }).focus();
  await act(async () => (document.activeElement as HTMLElement).blur());
  act(() => vi.advanceTimersByTime(60_000));
  expect(document.activeElement).toBe(document.body);
});

it("is no live region, so that the minutes ticking away are not announced", () => {
  vi.setSystemTime(new Date(instant("10:05:00")));
  const { container } = render(board());
  expect(container.querySelector("[aria-live], [role=status], [role=alert], [role=log], [role=timer]")).toBeNull();
});

it("renders on the server as of the time the page was served", () => {
  vi.setSystemTime(new Date(instant("21:00:00")));
  const html = renderToString(board());
  expect(html).toContain("noch 25 Min.");
  expect(html).toContain("in 2 Std. 55 Min.");
});

it("says the day is over once the clock has passed midnight", () => {
  vi.setSystemTime(new Date("2026-12-10T23:30:00Z"));
  render(board());
  expect(screen.getByText("Dieser Tag ist vorbei.")).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
});
