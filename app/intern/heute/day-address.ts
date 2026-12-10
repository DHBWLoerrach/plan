import { isCalendarDay, plusDays } from "@/lib/domain/calendar-day";

/** The address of the day page for a day. Today's has no date, so `/intern/heute` stays the one address of today. */
export function dayPageHref(day: string, today: string): string {
  return day === today ? "/intern/heute" : `/intern/heute?datum=${day}`;
}

/** The day a `datum` parameter asks for, or nothing for a missing or invalid value. */
export function requestedDay(value: unknown): string | null {
  return typeof value === "string" && isCalendarDay(value) ? value : null;
}

/** The day before or after, or nothing where the date format ends: 9999-12-31 has no day after it that it could name. */
export function adjacentDay(day: string, days: -1 | 1): string | null {
  const adjacent = plusDays(day, days);
  return isCalendarDay(adjacent) ? adjacent : null;
}

/** Sign-in for a day page, so that a link to a day still leads there once the session is established. */
export function signInHref(day: string | null): string {
  return day ? `/intern/anmelden?datum=${day}` : "/intern/anmelden";
}
