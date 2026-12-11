import { isCalendarDay, plusDays, plusMonths } from "@/lib/domain/calendar-day";

/** How the day page lays out the courses: as a list, or as a grid of the courses over the hours of the day. */
export type DayView = "list" | "grid";

/**
 * What the address of the day page names: the day, and the view. Today and the list are what the page shows without
 * either parameter, so each has one address only, the one that leaves it out.
 */
export type DayPage = { day: string; view: DayView };

/** Where the view of the day page begins, which its view switch links to. Here rather than beside the component that
    marks it, which is a client one: the server would get a reference in its place, not the text. */
export const dayViewStartId = "tagesansicht";

/** The week of a course's lecture calendar that holds `day`: the current one without a date. */
export function courseWeekHref(courseId: string, day: string, today: string): string {
  return `/intern/kurse/${courseId}?kalender=woche${day !== today ? `&datum=${day}` : ""}`;
}

/**
 * The address of the day page. The list has no view, and `undatedDay` no date: today where the address is built for
 * whatever day it is when followed, so `/intern/heute` is today as a list. A page that names its day passes null, so
 * that its links keep naming theirs: one left open past midnight would otherwise lead from yesterday's "today" to the
 * new one. The page itself leads a date that is today to the address without it.
 */
export function dayPageHref({ day, view }: DayPage, undatedDay: string | null): string {
  return `/intern/heute${dayPageQuery({ day: day === undatedDay ? null : day, view })}`;
}

function dayPageQuery({ day, view }: { day: string | null; view: DayView }): string {
  const query = new URLSearchParams();
  if (day) query.set("datum", day);
  if (view === "grid") query.set("ansicht", "raster");
  const text = query.toString();
  return text ? `?${text}` : "";
}

/**
 * The days the day page shows. Far wider than any course needs, and well inside the date format: at its ends, year 0
 * and the days after 9999-12-31, neither the picker's calendar nor day arithmetic holds up.
 */
export const dayPageRange = { from: "1900-01-01", to: "2199-12-31" } as const;

function inDayPageRange(day: string): boolean {
  return dayPageRange.from <= day && day <= dayPageRange.to;
}

/** The day a `datum` parameter asks for, or nothing for a missing or invalid value, or a day outside the range. */
export function requestedDay(value: unknown): string | null {
  return typeof value === "string" && isCalendarDay(value) && inDayPageRange(value) ? value : null;
}

/** The view an `ansicht` parameter asks for; anything but the grid is the list. */
export function requestedView(value: unknown): DayView {
  return value === "raster" ? "grid" : "list";
}

/** The day before or after, or nothing at either end of the range. */
export function adjacentDay(day: string, days: -1 | 1): string | null {
  const adjacent = plusDays(day, days);
  return inDayPageRange(adjacent) ? adjacent : null;
}

/** Sign-in for a day page, so that a link to a day or view still leads there once the session is established. */
export function signInHref(day: string | null, view: DayView): string {
  return `/intern/anmelden${dayPageQuery({ day, view })}`;
}

/**
 * The days the day picker shows for a month (`JJJJ-MM`): the month and the days of its first and last week that
 * belong to the months around it, as far as the range reaches. Nothing for a month that is none, or lies outside it.
 */
export function dayPickerSpan(month: unknown): { from: string; to: string } | null {
  if (typeof month !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(month)) return null;
  const first = `${month}-01`;
  if (!inDayPageRange(first)) return null;
  const from = plusDays(first, -6);
  const to = plusDays(plusMonths(first, 1), 5);
  return { from: from < dayPageRange.from ? dayPageRange.from : from, to: to > dayPageRange.to ? dayPageRange.to : to };
}
