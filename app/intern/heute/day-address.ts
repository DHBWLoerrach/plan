import { isCalendarDay, plusDays } from "@/lib/domain/calendar-day";

/** How the day page lays out the courses: as a list, or as a grid of the courses over the hours of the day. */
export type DayView = "list" | "grid";

/**
 * What the address of the day page names: the day, and the view. Today and the list are what the page shows without
 * either parameter, so each has one address only, the one that leaves it out.
 */
export type DayPage = { day: string; view: DayView };

/** The address of the day page. Today's has no date and the list no view, so `/intern/heute` is today as a list. */
export function dayPageHref({ day, view }: DayPage, today: string): string {
  return `/intern/heute${dayPageQuery({ day: day === today ? null : day, view })}`;
}

function dayPageQuery({ day, view }: { day: string | null; view: DayView }): string {
  const query = new URLSearchParams();
  if (day) query.set("datum", day);
  if (view === "grid") query.set("ansicht", "raster");
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** The day a `datum` parameter asks for, or nothing for a missing or invalid value. */
export function requestedDay(value: unknown): string | null {
  return typeof value === "string" && isCalendarDay(value) ? value : null;
}

/** The view an `ansicht` parameter asks for; anything but the grid is the list. */
export function requestedView(value: unknown): DayView {
  return value === "raster" ? "grid" : "list";
}

/** The day before or after, or nothing where the date format ends: 9999-12-31 has no day after it that it could name. */
export function adjacentDay(day: string, days: -1 | 1): string | null {
  const adjacent = plusDays(day, days);
  return isCalendarDay(adjacent) ? adjacent : null;
}

/** Sign-in for a day page, so that a link to a day or view still leads there once the session is established. */
export function signInHref(day: string | null, view: DayView): string {
  return `/intern/anmelden${dayPageQuery({ day, view })}`;
}
