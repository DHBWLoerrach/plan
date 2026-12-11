"use client";

import { SegmentedControl, SegmentedControlItem } from "@/components/segmented-control";
import { Fragment, type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { berlinCalendarDay, plusDays, plusMonths } from "@/lib/domain/calendar-day";
import {
  calendarEventKeys,
  calendarEventPlacements,
  calendarEventTimeOnDay,
  calendarGroups,
  calendarMonthDays,
  calendarWeekDays,
  courseCalendarViewQuery,
  eventsOnCalendarDay,
  type CalendarEvent,
  type CourseCalendarView,
} from "@/lib/domain/course-calendar";

import { CalendarLocation } from "./calendar-location";
import { DayGridDetails, EntryDetailsTrigger } from "./day-grid-details";
import styles from "./course-calendar.module.css";

type CalendarResult =
  | { kind: "available"; events: CalendarEvent[] }
  | { kind: "not-found" }
  | { kind: "unavailable" };

type CalendarNavigation = {
  anchor: string;
  view: CourseCalendarView;
  onNavigate: (anchor: string, view: CourseCalendarView) => void;
};

/** One period asked for, and whether its answer is worth saying out loud — a reading taken by itself is not. */
type CalendarRequest = { anchor: string; view: CourseCalendarView; announce: boolean };

const refreshInterval = 10 * 60 * 1_000;
const pixelsPerMinute = 1.1;
/** Title and time on two lines, with the padding and border of an entry, need this height. A shorter entry sets both on
 * one line, time first, and leaves out room and description, which would only take the title's place there; its
 * details, opened on the entry itself, give them in full. */
const twoLineEventPixels = 40;
/** The least height an entry is drawn with, enough for one line and a target to press (WCAG 2.5.8), and the gap kept
 * below it. */
const minimumEventPixels = 24;
const eventGapPixels = 2;
/** Entries are placed side by side by the minutes they are drawn over, not only those they last. */
const minimumEventMinutes = (minimumEventPixels + eventGapPixels) / pixelsPerMinute;
/** A day is at least this wide, and wider by this much for each entry beside another: enough for a short entry's
 * start, the first letters of its title and an entry's padding and border, so that no two entries overlap. */
const dayRems = 9;
const entryColumnRems = 6;
const minutesPerDay = 24 * 60;
/** A day of the month shows this many entries, and a button to the week for the rest. */
const visibleEventsPerDay = 3;
/* The height of one all-day entry including the gap beneath it, and the padding the slot holding them adds — what
   `.allDayEvent` and `.allDaySlot` are given in the stylesheet. Both columns of the week are set from here, so the
   time scale beside the days keeps standing at the height the days themselves begin at. */
const allDayRowPixels = 28;
const allDaySlotPadding = 8;
const dayFormatter = new Intl.DateTimeFormat("de-DE", {
  timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const dayWithoutYearFormatter = new Intl.DateTimeFormat("de-DE", {
  timeZone: "UTC", weekday: "long", day: "numeric", month: "long",
});
const shortDayFormatter = new Intl.DateTimeFormat("de-DE", {
  timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit",
});
const monthFormatter = new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", month: "long", year: "numeric" });
const shortDateFormatter = new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
const dayMonthFormatter = new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", day: "numeric", month: "long" });
const dayMonthYearFormatter = new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });

function date(value: string): Date {
  return new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
}

function allDaySlotHeight(rows: number): string {
  return `${rows * allDayRowPixels + allDaySlotPadding}px`;
}

/**
 * The minutes of its day a timed entry runs from and to. The week draws one day per column, so an entry reaching into
 * the next one ends at midnight here rather than starting the following day over again from zero — otherwise it would
 * be given a height the column has no room for and would be drawn across everything below it.
 */
function dayMinutes(event: CalendarEvent): { from: number; to: number } {
  const start = date(event.start);
  const end = date(event.end);
  const from = start.getUTCHours() * 60 + start.getUTCMinutes();
  const endsOnStartDay = event.end.slice(0, 10) === event.start.slice(0, 10);
  return { from, to: endsOnStartDay ? Math.max(end.getUTCHours() * 60 + end.getUTCMinutes(), from) : minutesPerDay };
}

function eventTime(event: CalendarEvent): string {
  // An entry running past midnight names the day it ends on, as the day page does.
  if (!event.allDay) return calendarEventTimeOnDay(event);
  return event.start.slice(0, 10) === event.end.slice(0, 10)
    ? "ganztägig"
    : `${shortDateFormatter.format(date(event.start))}–${shortDateFormatter.format(date(event.end))}`;
}

/**
 * The key of every entry of the feed, counted over the whole feed rather than over one day: an entry over several days
 * keeps one key in each of them, and its details, kept under that key, are never those of another entry.
 */
function useEventKeys(events: CalendarEvent[]): (events: CalendarEvent[]) => Array<[CalendarEvent, string]> {
  return useMemo(() => {
    const keys = calendarEventKeys(events);
    const keyOf = new Map(events.map((event, index) => [event, keys[index]]));
    return (some) => some.map((event) => [event, keyOf.get(event)!]);
  }, [events]);
}

function entryDetails(event: CalendarEvent, id: string) {
  return { id, time: eventTime(event), dateTime: event.start, title: event.title, location: event.location, description: event.description };
}

/** A time split where its end begins, the end with its day if it falls on a later one. */
function startAndEnd(time: string): [string, string] {
  // At the dash, so that the space before it, where there is one, stays with the start in the name too.
  const end = time.indexOf("–");
  return [time.slice(0, end), time.slice(end)];
}

function EventLocation({ value }: { value: string }) {
  if (!value) return null;
  return <p className={styles.location}><CalendarLocation value={value} /></p>;
}

function EventDetails({ event }: { event: CalendarEvent }) {
  return <>
    <EventLocation value={event.location} />
    {event.description ? <p className={styles.description}>{event.description}</p> : null}
  </>;
}

export function CalendarEventList({
  events,
  anchor,
  onOpenWeek,
}: {
  events: CalendarEvent[];
  anchor: string;
  onOpenWeek?: (day: string) => void;
}) {
  const withKeys = useEventKeys(events);
  const groups = calendarGroups(events, anchor);
  if (!groups.length) return <p className={styles.empty}>Keine Kalendertermine ab diesem Datum im Vorlesungskalender.</p>;

  return <div className={styles.groups}>
    {groups.map((group) => <section className={styles.day} key={group.date}>
      <h3>{onOpenWeek
        ? <button className={styles.dayLink} type="button" onClick={() => onOpenWeek(group.date)} title="Wochenansicht öffnen">{dayFormatter.format(date(group.date))}</button>
        : dayFormatter.format(date(group.date))}</h3>
      <ol className={styles.events}>{withKeys(group.events).map(([event, key]) => <li className={styles.event} key={key}>
        <time className={styles.time} dateTime={event.start}>{eventTime(event)}</time>
        <div className={styles.eventMain}>
          <h4>{event.title}</h4>
          <EventDetails event={event} />
        </div>
      </li>)}</ol>
    </section>)}
  </div>;
}

function WeekCalendar({ events, anchor, today, onOpenList }: {
  events: CalendarEvent[];
  anchor: string;
  today: string;
  onOpenList: (day: string) => void;
}) {
  const withKeys = useEventKeys(events);
  const scroller = useRef<HTMLDivElement>(null);
  const allDays = calendarWeekDays(anchor);
  const visibleDays = allDays.filter((day, index) => index < 5 || eventsOnCalendarDay(events, day).length > 0);
  const timedEvents = visibleDays.flatMap((day) => eventsOnCalendarDay(events, day).filter((event) => !event.allDay));
  let startHour = 8;
  let endHour = 18;
  for (const event of timedEvents) {
    const { from, to } = dayMinutes(event);
    startHour = Math.min(startHour, Math.floor(from / 60));
    endHour = Math.max(endHour, Math.ceil(to / 60));
  }
  const startMinute = startHour * 60;
  const totalMinutes = Math.max((endHour - startHour) * 60, 60);
  const bodyHeight = totalMinutes * pixelsPerMinute;
  const allDayByDay = new Map(visibleDays.map((day) => [day, eventsOnCalendarDay(events, day).filter((event) => event.allDay)]));
  const maxAllDay = Math.max(0, ...visibleDays.map((day) => allDayByDay.get(day)!.length));
  const placementsByDay = new Map(visibleDays.map((day) =>
    [day, calendarEventPlacements(eventsOnCalendarDay(events, day).filter((event) => !event.allDay), minimumEventMinutes)]));
  const dayWidths = visibleDays.map((day) =>
    Math.max(dayRems, entryColumnRems * Math.max(0, ...placementsByDay.get(day)!.map(({ columns }) => columns))));
  /* The feed read again can move an entry that has the focus out of the scrolled view — a day before it grows, or the
     entries of its own day take other columns: it is brought back. */
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== scroller.current && scroller.current?.contains(focused)) {
      focused.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }, [events]);
  const gridStyle = {
    gridTemplateColumns: `4.5rem ${dayWidths.map((rems) => `minmax(${rems}rem, 1fr)`).join(" ")}`,
    minWidth: `${4.5 + dayWidths.reduce((sum, rems) => sum + rems, 0)}rem`,
  };

  return <DayGridDetails returnFocusTo={scroller}><div className={styles.calendarScroller} ref={scroller} role="region" aria-label="Wochenkalender" tabIndex={0}>
    <div className={styles.weekGrid} style={gridStyle}>
      <div className={styles.weekTimeColumn} aria-hidden="true">
        <div className={styles.weekHeadSpacer} />
        {maxAllDay ? <div className={styles.allDaySpacer} style={{ height: allDaySlotHeight(maxAllDay) }} /> : null}
        <div className={styles.weekTimeBody} style={{ height: `${bodyHeight}px` }}>
          {Array.from({ length: endHour - startHour }, (_, index) => startHour + index + 1).map((hour) =>
            <span key={hour} style={{ top: `${(hour * 60 - startMinute) * pixelsPerMinute}px` }}>{String(hour).padStart(2, "0")}:00</span>)}
        </div>
      </div>
      {visibleDays.map((day) => {
        const allDayEvents = allDayByDay.get(day)!;
        const placements = placementsByDay.get(day)!;
        const placementKeys = withKeys(placements.map(({ event }) => event)).map(([, key]) => key);
        return <section className={`${styles.weekDay}${day === today ? ` ${styles.today}` : ""}`} key={day} aria-labelledby={`calendar-day-${day}`}>
          <h3 id={`calendar-day-${day}`} className={styles.weekDayHeading}>
            <button type="button" onClick={() => onOpenList(day)} aria-current={day === today ? "date" : undefined} title="Listenansicht ab diesem Tag" aria-label={`${dayWithoutYearFormatter.format(date(day))}: Listenansicht ab diesem Tag öffnen`}>{shortDayFormatter.format(date(day))}</button>
          </h3>
          {maxAllDay ? <div className={styles.allDaySlot} style={{ height: allDaySlotHeight(maxAllDay) }}>
            {withKeys(allDayEvents).map(([event, key]) =>
              <EntryDetailsTrigger className={styles.allDayEvent} key={key} details={entryDetails(event, key)}>
                {/* The space outside the hidden prefix, where the name always keeps it; at the start of the line it shows nothing. */}
                <span className="sr-only">Ganztägig:</span> {event.title}
              </EntryDetailsTrigger>)}
          </div> : null}
          <div className={styles.weekDayBody} style={{ height: `${bodyHeight}px`, "--calendar-hour-pixels": `${60 * pixelsPerMinute}px` } as CSSProperties}>
            {placements.map(({ event, column, columns }, index) => {
              const { from, to } = dayMinutes(event);
              const duration = Math.max(to - from, 15);
              const height = Math.max(duration * pixelsPerMinute - eventGapPixels, minimumEventPixels);
              const placementStyle = {
                top: `${(from - startMinute) * pixelsPerMinute}px`,
                height: `${height}px`,
                left: `${(column / columns) * 100}%`,
                width: `calc(${100 / columns}% - 3px)`,
              };
              const short = height < twoLineEventPixels;
              const key = placementKeys[index];
              return <article className={styles.weekEvent} data-short={short ? "" : undefined} style={placementStyle} key={key}>
                <EntryDetailsTrigger details={entryDetails(event, key)} className={styles.weekEventTrigger}>
                  {short
                    ? <time dateTime={event.start}>{startAndEnd(eventTime(event)).map((part, index) => index ? <span key="end">{part}</span> : part)}</time>
                    : <time dateTime={event.start}>{eventTime(event)}</time>}
                  {" "}<span className={styles.weekEventTitle}>{event.title}</span>
                </EntryDetailsTrigger>
                {short ? null : <EventDetails event={event} />}
              </article>;
            })}
          </div>
        </section>;
      })}
    </div>
  </div></DayGridDetails>;
}

type MonthSelection = { key: string; day: string; weekStart: string };

function MonthCalendar({ events, anchor, today, onOpenWeek }: {
  events: CalendarEvent[];
  anchor: string;
  today: string;
  onOpenWeek: (day: string) => void;
}) {
  const withKeys = useEventKeys(events);
  const [selection, setSelection] = useState<MonthSelection | null>(null);
  const selectionTrigger = useRef<HTMLButtonElement | null>(null);
  const selectionDetail = useRef<HTMLElement | null>(null);
  const days = calendarMonthDays(anchor);
  const weeks = Array.from({ length: days.length / 7 }, (_, index) => days.slice(index * 7, index * 7 + 7));
  const month = anchor.slice(0, 7);
  const monthLabel = monthFormatter.format(date(anchor));
  const closeSelection = () => {
    setSelection(null);
    window.requestAnimationFrame(() => selectionTrigger.current?.focus());
  };

  /**
   * The details take the focus, and closing them gives it back. They stand at the end of their week and not beside
   * the entry they belong to, so leaving the focus where it was would have meant tabbing through the rest of the week
   * to reach them — and Escape, which closes them, would have gone nowhere until then. Taking the focus is also what
   * reads them out: a region that appears is announced unreliably, one that is entered is read.
   */
  useEffect(() => {
    if (selection) selectionDetail.current?.focus();
  }, [selection]);

  /* The open details show the entry as the feed has it now, read again since they were opened — while its day still
     shows its button: one moved past the first three by an earlier entry has nothing left to close them from. */
  const currentEvents = new Map(days.flatMap((day) =>
    withKeys(eventsOnCalendarDay(events, day).slice(0, visibleEventsPerDay)).map(([event, key]): [string, CalendarEvent] => [`${day}-${key}`, event])));
  // An entry the feed no longer has, or has at another time, closes its details.
  if (selection && !currentEvents.has(selection.key)) setSelection(null);
  const selectedEvent = selection && currentEvents.get(selection.key);
  /* Details closed with their entry gone leave no button to give the focus back to: a focus in them goes to their day,
     which opens its week, rather than to the page. Details closed from their button give it back there themselves. */
  const detailRef = (node: HTMLElement | null) => {
    selectionDetail.current = node;
    if (!node || !selection) return;
    const { day } = selection;
    return () => {
      if (!node.contains(document.activeElement)) return;
      window.requestAnimationFrame(() => {
        if (!selectionTrigger.current?.isConnected) document.getElementById(`calendar-month-day-${day}`)?.focus();
      });
    };
  };

  return <div className={styles.calendarScroller} role="region" aria-label={`Monatsansicht ${monthLabel}`} tabIndex={0}>
    <div className={styles.monthGrid}>
      {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((weekday) => <div className={styles.monthWeekday} aria-hidden="true" key={weekday}>{weekday}</div>)}
      {weeks.map((week) => <Fragment key={week[0]}>
        {week.map((day, dayIndex) => {
          const dayEvents = eventsOnCalendarDay(events, day);
          const visibleEvents = dayEvents.slice(0, visibleEventsPerDay);
          const additionalEvents = dayEvents.length - visibleEvents.length;
          return <section className={`${styles.monthDay}${dayIndex === 6 ? ` ${styles.monthDayEnd}` : ""}${day.slice(0, 7) !== month ? ` ${styles.outsideMonth}` : ""}${day === today ? ` ${styles.today}` : ""}`} key={day}>
            <h3>
              <button type="button" id={`calendar-month-day-${day}`} onClick={() => onOpenWeek(day)} aria-current={day === today ? "date" : undefined} aria-label={`Woche für ${dayWithoutYearFormatter.format(date(day))} öffnen`}>{date(day).getUTCDate()}</button>
            </h3>
            <ul>{withKeys(visibleEvents).map(([event, eventKey]) => {
              const key = `${day}-${eventKey}`;
              const expanded = selection?.key === key;
              const timeLabel = event.allDay ? "ganztägig" : timeFormatter.format(date(event.start));
              return <li key={key}><button
                className={styles.monthEvent}
                type="button"
                aria-expanded={expanded}
                aria-label={`${timeLabel} ${event.title} — Details ${expanded ? "ausblenden" : "anzeigen"}`}
                aria-controls={expanded ? "calendar-month-detail" : undefined}
                onClick={(clickEvent) => {
                  if (expanded) setSelection(null);
                  else {
                    selectionTrigger.current = clickEvent.currentTarget;
                    setSelection({ key, day, weekStart: week[0] });
                  }
                }}
              >
                <span>{timeLabel}</span>
                <strong>{event.title}</strong>
              </button></li>;
            })}</ul>
            {additionalEvents ? <button className={styles.moreEvents} type="button" onClick={() => onOpenWeek(day)}>
              {additionalEvents === 1 ? "1 weiterer Termin" : `${additionalEvents} weitere Termine`}
            </button> : null}
          </section>;
        })}
        {selection?.weekStart === week[0] && selectedEvent ? <article className={styles.monthDetail} id="calendar-month-detail"
          ref={detailRef} tabIndex={-1} aria-label={`Termindetails: ${selectedEvent.title}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeSelection();
          }}>
          <div className={styles.monthDetailCard}>
            <div>
              <h3>{selectedEvent.title}</h3>
              <time dateTime={selectedEvent.start}>{eventTime(selectedEvent)}</time>
              <EventDetails event={selectedEvent} />
            </div>
            <button type="button" onClick={closeSelection} aria-label="Termindetails schließen">×</button>
          </div>
        </article> : null}
      </Fragment>)}
    </div>
  </div>;
}

function calendarLabel(anchor: string, view: CourseCalendarView): string {
  if (view === "month") return monthFormatter.format(date(anchor));
  if (view === "list") return `Termine ab ${dayFormatter.format(date(anchor))}`;
  const days = calendarWeekDays(anchor);
  const start = date(days[0]);
  const end = date(days[6]);
  const sameMonth = start.getUTCFullYear() === end.getUTCFullYear() && start.getUTCMonth() === end.getUTCMonth();
  return `${sameMonth ? `${start.getUTCDate()}.` : dayMonthFormatter.format(start)}–${dayMonthYearFormatter.format(end)}`;
}

function CalendarControls({ anchor, view, onNavigate }: CalendarNavigation) {
  const viewOptions: Array<{ view: CourseCalendarView; label: string }> = [
    { view: "week", label: "Woche" },
    { view: "month", label: "Monat" },
    { view: "list", label: "Liste" },
  ];
  const previous = view === "month" ? plusMonths(anchor, -1) : plusDays(anchor, -7);
  const next = view === "month" ? plusMonths(anchor, 1) : plusDays(anchor, 7);
  const previousLabel = view === "month" ? "Vorheriger Monat" : view === "week" ? "Vorherige Woche" : "7 Tage zurück";
  const nextLabel = view === "month" ? "Nächster Monat" : view === "week" ? "Nächste Woche" : "7 Tage weiter";

  return <>
    <SegmentedControl className={styles.viewControls} aria-label="Kalenderansicht" value={view}
      onValueChange={(value) => { if (value) onNavigate(anchor, value as CourseCalendarView); }}>
      {viewOptions.map((option) => <SegmentedControlItem key={option.view} value={option.view}>{option.label}</SegmentedControlItem>)}
    </SegmentedControl>
    <div className={styles.calendarHead}>
      <div>
        <h2 id="course-calendar-heading">Vorlesungskalender</h2>
        <p>{calendarLabel(anchor, view)}</p>
      </div>
      <div className={styles.navigation} role="group" aria-label="Kalenderzeitraum">
        <button type="button" onClick={() => onNavigate(previous, view)}>{previousLabel}</button>
        <button type="button" onClick={() => onNavigate(berlinCalendarDay(), view)}>Heute</button>
        <button type="button" onClick={() => onNavigate(next, view)}>{nextLabel}</button>
      </div>
    </div>
  </>;
}

/** Reads one visible period from the internal route. It answers with a result and touches no state, so a caller that
    has been overtaken can drop what it got. */
async function loadCalendar(courseId: string, anchor: string, view: CourseCalendarView): Promise<CalendarResult> {
  try {
    const query = new URLSearchParams({ datum: anchor, ansicht: courseCalendarViewQuery(view) });
    const response = await fetch(`/api/internal/courses/${encodeURIComponent(courseId)}/calendar?${query}`, { cache: "no-store" });
    const data = await response.json() as { events?: CalendarEvent[]; error?: string };
    if (response.ok && Array.isArray(data.events)) return { kind: "available", events: data.events };
    return { kind: response.status === 404 ? "not-found" : "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

function errorMessage(result: Exclude<CalendarResult, { kind: "available" }>): string {
  return result.kind === "not-found"
    ? "Für diese Kurskennung wurde kein Vorlesungskalender gefunden."
    : "Der Vorlesungskalender ist zurzeit nicht erreichbar. Bitte versuchen Sie es später erneut.";
}

export function CourseCalendar({
  courseId,
  initialAnchor,
  initialView,
  initialResult,
}: {
  courseId: string;
  initialAnchor: string;
  initialView: CourseCalendarView;
  initialResult: CalendarResult;
}) {
  const [anchor, setAnchor] = useState(initialAnchor);
  const [view, setView] = useState(initialView);
  const [result, setResult] = useState(initialResult);
  const [loading, setLoading] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const lastLoadedAt = useRef(0);
  const requestInFlight = useRef(false);
  const pendingRequest = useRef<CalendarRequest | null>(null);

  /**
   * One request at a time, and the period asked for last is the one that answers. A period opened while an earlier
   * request is still running is remembered and read afterwards instead of being dropped: dropping it left address,
   * controls and heading on the new period while the entries beneath them still belonged to the old one — and because
   * both ends cut the entries down to what the visible period needs, what stood there was mostly nothing at all.
   *
   * An answer that has been overtaken in the meantime is discarded rather than shown. It belongs to a period that is
   * no longer on screen, and putting it up only to replace it a moment later would show a stranger's week.
   */
  const refresh = useCallback(async (requestedAnchor: string, requestedView: CourseCalendarView, announce = true) => {
    pendingRequest.current = { anchor: requestedAnchor, view: requestedView, announce };
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setLoading(true);
    try {
      while (pendingRequest.current) {
        const request: CalendarRequest = pendingRequest.current;
        if (request.announce) setAnnouncement("Vorlesungskalender wird geladen.");
        const loaded = await loadCalendar(courseId, request.anchor, request.view);
        if (pendingRequest.current !== request) continue;
        pendingRequest.current = null;
        setResult(loaded);
        if (loaded.kind === "available") lastLoadedAt.current = Date.now();
        if (request.announce) setAnnouncement(loaded.kind === "available" ? "Vorlesungskalender wurde aktualisiert." : "");
      }
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (lastLoadedAt.current === 0) lastLoadedAt.current = Date.now();
    const checkForRefresh = () => {
      if (document.hidden || Date.now() - lastLoadedAt.current < refreshInterval) return;
      void refresh(anchor, view, false);
    };
    const interval = window.setInterval(checkForRefresh, 60_000);
    document.addEventListener("visibilitychange", checkForRefresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", checkForRefresh);
    };
  }, [anchor, refresh, view]);

  const navigate = (nextAnchor: string, nextView: CourseCalendarView) => {
    if (nextAnchor === anchor && nextView === view) return;
    setAnchor(nextAnchor);
    setView(nextView);
    const url = new URL(window.location.href);
    url.searchParams.set("kalender", courseCalendarViewQuery(nextView));
    if (nextAnchor === berlinCalendarDay()) url.searchParams.delete("datum");
    else url.searchParams.set("datum", nextAnchor);
    window.history.replaceState(null, "", url);
    void refresh(nextAnchor, nextView);
  };

  const today = berlinCalendarDay();
  return <section className={styles.calendar} aria-labelledby="course-calendar-heading" aria-busy={loading}>
    <p className={styles.explanation}>Die Einträge werden aktuell aus dem DHBW-Kalendersystem gelesen. Sie gehören nicht zum gespeicherten Planungsstand dieses Kurses.</p>
    <CalendarControls anchor={anchor} view={view} onNavigate={navigate} />
    <p className={styles.status} role="status" aria-live="polite">{announcement}</p>
    {result.kind === "available"
      ? view === "week"
        ? <WeekCalendar events={result.events} anchor={anchor} today={today} onOpenList={(day) => navigate(day, "list")} />
        : view === "month"
          ? <MonthCalendar key={anchor} events={result.events} anchor={anchor} today={today} onOpenWeek={(day) => navigate(day, "week")} />
          : <CalendarEventList events={result.events} anchor={anchor} onOpenWeek={(day) => navigate(day, "week")} />
      : <div className={styles.error} role="alert">
        <p>{errorMessage(result)}</p>
        <button className={styles.retry} type="button" onClick={() => void refresh(anchor, view)}>Erneut laden</button>
      </div>}
  </section>;
}
