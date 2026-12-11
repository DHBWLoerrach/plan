"use client";

import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker,
  DatePickerContent,
  DatePickerHint,
  DatePickerInput,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { dayPageHref, dayPageRange, type DayView } from "@/app/intern/heute/day-address";
import { formatCalendarDay } from "@/lib/domain/calendar-format";

/** A month's marks; loaded ones say when the open calendar reads them again by itself, if at all. */
type MonthMarks = { state: "loading" } | { state: "failed" }
  | { state: "loaded"; days: Set<string>; incomplete: boolean; refreshAt: number | null };

/* Marks that run out while the calendar is open are read again by themselves, but no sooner than this after their
   answer. Marks built from a feed renewed while they were read come with no time left: they are read again once, and
   should that answer have none either, only when the calendar is opened again, so that nothing can make the open
   calendar read every feed of a month over and over. */
const minimumMarksRefresh = 10_000;

const rangeMessage = `Bitte ein Datum im Format TT.MM.JJJJ zwischen dem ${formatCalendarDay(dayPageRange.from)} und dem ${
  formatCalendarDay(dayPageRange.to)} eingeben.`;

type DayPickerProps = { day: string; today: string; view: DayView; area: { id: string; name: string } | null };

/**
 * Goes to any day, typed or chosen from a month in which the days with calendar entries are marked: in the area the
 * day page is narrowed to, or else in all of the account's. A month's marks are read when the calendar shows it, and
 * not for a day typed into the field, which may lie in any month.
 */
export function DayPicker({ day, today, view, area }: DayPickerProps) {
  const router = useRouter();
  /* The picked day shows at once, as the picker asks of a controlled value, while the page of that day is on its way;
     the page's day takes over again once it changes. */
  const [value, setValue] = useState(day);
  const [pageDay, setPageDay] = useState(day);
  if (pageDay !== day) {
    setPageDay(day);
    setValue(day);
  }
  const [month, setMonth] = useState(day.slice(0, 7));
  const [marks, setMarks] = useState<Record<string, MonthMarks>>({});
  const expiresAt = useRef(new Map<string, number>());
  const [open, setOpen] = useState(false);
  const [pickerKey, setPickerKey] = useState(0);
  const refocusTrigger = useRef(false);
  const triggerId = useId();
  useEffect(() => {
    if (!refocusTrigger.current) return;
    refocusTrigger.current = false;
    document.getElementById(triggerId)?.focus();
  }, [pickerKey, triggerId]);
  const inputId = useId();
  const markedId = useId();

  /** Reads a month's marks unless those held are still current. Read again by itself while shown, the held marks stay
      in view until the new ones are there, rather than disappearing behind a loading note. */
  function readMarks(next: string, { automatic = false } = {}) {
    if ((expiresAt.current.get(next) ?? 0) > Date.now()) return;
    expiresAt.current.set(next, Infinity);
    if (!automatic) setMarks((current) => ({ ...current, [next]: { state: "loading" } }));
    const query = new URLSearchParams({ monat: next });
    if (area) query.set("bereich", area.id);
    fetch(`/api/internal/days-with-events?${query}`)
      .then((response) => response.ok
        ? response.json() as Promise<{ days: string[]; incomplete: boolean; freshFor: number }>
        : Promise.reject(new Error(String(response.status))))
      .then(({ days, incomplete, freshFor }) => {
        /* As long as the server still keeps the feeds the marks came from: a month asked for again within that time
           would only get the same marks, and asked for later it gets what the day page shows by then. */
        expiresAt.current.set(next, Date.now() + freshFor);
        const refreshAt = freshFor > 0 || !automatic ? Date.now() + Math.max(freshFor, minimumMarksRefresh) : null;
        setMarks((current) => ({ ...current, [next]: { state: "loaded", days: new Set(days), incomplete, refreshAt } }));
      })
      .catch(() => {
        expiresAt.current.delete(next);
        setMarks((current) => ({ ...current, [next]: { state: "failed" } }));
      });
  }

  const shown = marks[month];
  const refreshMarks = useEffectEvent((shownMonth: string) => readMarks(shownMonth, { automatic: true }));
  useEffect(() => {
    if (!open || shown?.state !== "loaded" || shown.refreshAt === null) return;
    const timer = setTimeout(() => refreshMarks(month), shown.refreshAt - Date.now());
    return () => clearTimeout(timer);
  }, [open, month, shown]);
  const marked = (date: string) => shown?.state === "loaded" && shown.days.has(date);
  const scope = area ? `im Bereich ${area.name}` : "in Ihren Bereichen";

  return <div className="day-picker">
    <label htmlFor={inputId}>Datum</label>
    <DatePicker key={pickerKey} value={value} month={month} locale="de-DE" weekStartsOn={1} timeZone="Europe/Berlin" today={today}
      min={dayPageRange.from} max={dayPageRange.to}
      onOpenChange={(opening, details) => {
        setOpen(opening);
        /* Picking the day the picker already holds changes no value, and the picker keeps a refused entry and its
           message in the field. It starts over from its day instead, with focus back on the button that opened it. */
        if (!opening && details.reason === "item-press") {
          refocusTrigger.current = true;
          setPickerKey((key) => key + 1);
        }
        if (!opening) return;
        setMonth(value.slice(0, 7));
        readMarks(value.slice(0, 7));
      }}
      onMonthChange={(next) => {
        setMonth(next);
        if (open) readMarks(next);
      }}
      onValueChange={(next, details) => {
        // Emptying the field leaves the day as it is: the page always shows one.
        if (typeof next !== "string") return details.cancel();
        setValue(next);
        /* The shown day too: picked again while the page of another is on its way, it has to replace that change
           rather than be lost to it. */
        router.push(dayPageHref({ day: next, view }, day === today ? today : null));
      }}>
      {({ invalid }) => <>
        <DatePickerInput id={inputId} className="day-picker__input" />
        {/* The hint describes the field: its format, and once a typed day is refused, which keeps the page on its day,
            why, in view. The status line beside it says so the moment it happens. */}
        <DatePickerHint className={invalid ? "day-picker__error" : "sr-only"}>{({ placeholder }) => invalid ? rangeMessage : placeholder}</DatePickerHint>
        <span className="sr-only" role="status">{invalid ? rangeMessage : null}</span>
        {/* Named by its own text: the default name, in English, would also hide the visible word from speech input. */}
        <DatePickerTrigger id={triggerId} className="day-picker__trigger" aria-label="Kalender">Kalender</DatePickerTrigger>
        <DatePickerContent className="day-picker__content" aria-label="Tag wählen" align="end" sideOffset={6} collisionPadding={12}>
          <div className="day-picker__header">
            <CalendarPrevious className="day-picker__step" aria-label="Vorheriger Monat"><span aria-hidden="true">‹</span></CalendarPrevious>
            <CalendarHeading className="day-picker__heading" />
            <CalendarNext className="day-picker__step" aria-label="Nächster Monat"><span aria-hidden="true">›</span></CalendarNext>
          </div>
          <CalendarGrid className="day-picker__grid">
            <CalendarWeekdays>{(index) => <CalendarWeekday index={index} />}</CalendarWeekdays>
            <CalendarWeeks>
              {(cell) => <CalendarDay value={cell.date} className="day-picker__day" data-marked={marked(cell.date) || undefined}
                aria-describedby={marked(cell.date) ? markedId : undefined} />}
            </CalendarWeeks>
          </CalendarGrid>
          <span id={markedId} hidden>mit Kalenderterminen</span>
          <p className="day-picker__legend"><span className="day-picker__mark" aria-hidden="true" /> Tage mit Kalenderterminen {scope}</p>
          <p className="day-picker__status" role="status">
            {shown?.state === "loading" ? "Kalendertermine werden geladen…"
              : shown?.state === "failed" ? "Kalendertermine konnten nicht geladen werden."
                : shown?.state === "loaded" && shown.incomplete ? "Nicht alle Kalender sind erreichbar, Markierungen können fehlen." : null}
          </p>
        </DatePickerContent>
      </>}
    </DatePicker>
  </div>;
}
