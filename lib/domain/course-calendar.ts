import { inclusiveDays, isCalendarDay, plusDays, weekdayIndex } from "@/lib/domain/calendar-day";

/** One current teaching entry read from the external calendar of a course. Dates encode Berlin wall time in UTC fields. */
export type CalendarEvent = {
  uid: string;
  title: string;
  start: string;
  end: string;
  location: string;
  description: string;
  allDay: boolean;
  /** The real moments as UTC instants. The wall times above cannot tell them apart in the hour the clocks go back,
      and an entry across that change may end at an earlier wall time than it starts. */
  startsAt: string;
  endsAt: string;
};

export type CalendarGroup = { date: string; events: CalendarEvent[] };
export type CourseCalendarView = "week" | "month" | "list";
export type CalendarEventPlacement = { event: CalendarEvent; column: number; columns: number };

const calendarViewQueries: Record<string, CourseCalendarView> = {
  woche: "week",
  monat: "month",
  liste: "list",
};

export function courseCalendarView(value: string | null | undefined): CourseCalendarView | null {
  return value ? calendarViewQueries[value] ?? null : null;
}

export function courseCalendarViewQuery(view: CourseCalendarView): string {
  return view === "week" ? "woche" : view === "month" ? "monat" : "liste";
}

const berlinParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** UTC is used as a neutral container for Berlin wall time so rendering is independent of the browser time zone. */
function toBerlinWallTime(date: Date): Date {
  const parts: Record<string, string> = {};
  for (const part of berlinParts.formatToParts(date)) parts[part.type] = part.value;
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second));
}

/** The instant a Berlin wall time names; of the two in the hour the clocks go back, the earlier. */
function fromBerlinWallTime(wall: Date): Date {
  let instant = wall.getTime();
  for (let step = 0; step < 2; step += 1) instant = wall.getTime() - (toBerlinWallTime(new Date(instant)).getTime() - instant);
  const earlier = instant - 60 * 60_000;
  return new Date(toBerlinWallTime(new Date(earlier)).getTime() === wall.getTime() ? earlier : instant);
}

function parseDate(value: string | undefined): { wall: Date; instant: Date } | null {
  if (!value) return null;
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/u.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour = "0", minute = "0", second = "0", utc] = match;
  const date = new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second));
  if (utc) return { wall: toBerlinWallTime(date), instant: date };
  /* The wall time is read back off the instant, so that the two cannot disagree: a time the clocks skip in spring, such
     as 02:30, names the moment it would be at the offset before the gap (RFC 5545, 3.3.5), and that is 03:30. */
  const instant = fromBerlinWallTime(date);
  return { wall: toBerlinWallTime(instant), instant };
}

function unescapeText(value: string): string {
  return value
    .replace(/\\n/giu, "\n")
    .replace(/\\,/gu, ",")
    .replace(/\\;/gu, ";")
    .replace(/\\\\/gu, "\\");
}

function eventFromProperties(properties: Record<string, string>): CalendarEvent | null {
  const parsedStart = parseDate(properties.DTSTART);
  const parsedEnd = parseDate(properties.DTEND);
  if (!parsedStart || !parsedEnd) return null;
  const { wall: start, instant: startsAt } = parsedStart;
  const { wall: end, instant: endsAt } = parsedEnd;
  const allDay = !properties.DTSTART.includes("T");
  /* DTEND does not belong to the event (RFC 5545): a single all-day entry on the sixth is written as ending on the
     seventh. Every view here reckons in the days an entry covers and asks its end whether a day is still one of them,
     so what is kept is the last covered day. A feed that already writes both the same way round keeps its one day. */
  if (allDay && end > start) end.setUTCDate(end.getUTCDate() - 1);
  return {
    uid: properties.UID ?? "",
    title: unescapeText(properties.SUMMARY ?? "").trim() || "(ohne Titel)",
    start: start.toISOString(),
    end: end.toISOString(),
    location: unescapeText(properties.LOCATION ?? "").trim(),
    description: unescapeText(properties.DESCRIPTION ?? "").trim(),
    allDay,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

/** In the order the entries really begin: the wall time alone puts 02:15 winter time before 02:45 summer time in the
    hour the clocks go back, though it begins half an hour later. Equal moments, and entries built without them, go by
    wall time. */
function byRealStart(left: CalendarEvent, right: CalendarEvent): number {
  return left.startsAt.localeCompare(right.startsAt) || left.start.localeCompare(right.start)
    || left.endsAt.localeCompare(right.endsAt) || left.end.localeCompare(right.end);
}

/** Parses the deliberately small ICS subset supplied by the DHBW feeds: flat VEVENTs without recurrence rules. */
export function parseCourseCalendar(text: string): CalendarEvent[] {
  const lines = text.replace(/\r\n/gu, "\n").replace(/\n[ \t]/gu, "").split("\n");
  const events: CalendarEvent[] = [];
  let properties: Record<string, string> | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      properties = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (properties) {
        const event = eventFromProperties(properties);
        if (event) events.push(event);
      }
      properties = null;
      continue;
    }
    if (!properties) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(";", 1)[0].toUpperCase();
    properties[name] = line.slice(colon + 1);
  }

  return events.toSorted(byRealStart);
}

export function normalizeCalendarAnchor(value: string | null | undefined, fallback: string): string {
  return value && isCalendarDay(value) ? value : fallback;
}

export function calendarWeekDays(anchor: string): string[] {
  const monday = plusDays(anchor, -((weekdayIndex(anchor) + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => plusDays(monday, index));
}

export function calendarMonthDays(anchor: string): string[] {
  const first = `${anchor.slice(0, 7)}-01`;
  const start = calendarWeekDays(first)[0];
  const nextMonth = new Date(`${first}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const last = plusDays(nextMonth.toISOString().slice(0, 10), -1);
  const end = calendarWeekDays(last)[6];
  const days = Math.round((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000) + 1;
  return Array.from({ length: days }, (_, index) => plusDays(start, index));
}

export function eventsOnCalendarDay(events: CalendarEvent[], day: string): CalendarEvent[] {
  return events.filter((event) => event.allDay
    ? event.start.slice(0, 10) <= day && day <= event.end.slice(0, 10)
    : event.start.slice(0, 10) === day);
}

/**
 * Every entry that runs on a day at all, for the day page: those listed under it, and timed ones that began on an
 * earlier day and run past its midnight, such as an exam overnight. The course calendar lists an entry under the day
 * it begins only, so that a week does not show it twice.
 */
export function eventsDuringCalendarDay(events: CalendarEvent[], day: string): CalendarEvent[] {
  // Compared whole, seconds included: an entry ending at 00:00:30 still runs on into the day.
  const midnight = `${day}T00:00:00.000Z`;
  return events.filter((event) => event.allDay
    ? event.start.slice(0, 10) <= day && day <= event.end.slice(0, 10)
    : event.start.slice(0, 10) === day || (event.start < midnight && event.end > midnight));
}

/** The days from `from` to `to` on which at least one course has a calendar entry while it studies, as the day page
    would show it. */
export function daysWithCourseEvents(courses: { studyStart: string; studyEnd: string; events: CalendarEvent[] }[], from: string,
  to: string): string[] {
  // Counted rather than compared: past the end of the date format the next day is no date that compares as later.
  return Array.from({ length: Math.max(inclusiveDays(from, to), 0) }, (_, index) => plusDays(from, index)).filter((day) =>
    courses.some(({ studyStart, studyEnd, events }) => studyStart <= day && day <= studyEnd && eventsDuringCalendarDay(events, day).length));
}

/** Between the start and an end on a later day. Its no-break space holds the start to the dash, so that a line too
    narrow for the whole wraps after the dash; `EventTimeText` keeps the end day with its time where they fit. */
export const laterEndSeparator = "\u00a0– ";

/**
 * When an entry runs on the one day it is listed under: its clock times, or „ganztägig“ for an all-day entry, which
 * fills that day whether or not it began before it. A timed entry ending on a later day names that day with its end,
 * as „08:00 – 12.12., 18:00“, since its clock times alone would read as one day; only an end at the very next midnight
 * needs none, unless the entry also began at a midnight. Given the day, a timed entry that began before it reads as
 * running until its end on that day, or the whole day where it runs past it too. The times are read straight off the
 * stored wall time, so no time zone is involved in writing them.
 */
export function calendarEventTimeOnDay(event: CalendarEvent, day?: string): string {
  if (event.allDay) return "ganztägig";
  if (day && event.start.slice(0, 10) < day) return event.end.slice(0, 10) > day ? "ganztägig" : `bis ${clockTime(event.end)}`;
  const endDay = event.end.slice(0, 10);
  // Not from midnight, though: „00:00–00:00“ would read as no time at all rather than a whole day.
  const endsAtNextMidnight = endDay === plusDays(event.start.slice(0, 10), 1) && event.end.slice(11, 19) === "00:00:00"
    && event.start.slice(11, 19) !== "00:00:00";
  if (endDay > event.start.slice(0, 10) && !endsAtNextMidnight) {
    return `${clockTime(event.start)}${laterEndSeparator}${endDay.slice(8, 10)}.${endDay.slice(5, 7)}., ${clockTime(event.end)}`;
  }
  return `${clockTime(event.start)}–${clockTime(event.end)}`;
}

// To the minute, or to the second where the feed gives one: an entry ending at 00:00:30 does not end at midnight.
function clockTime(value: string): string {
  return value.slice(17, 19) === "00" ? value.slice(11, 16) : value.slice(11, 19);
}

/**
 * The machine-readable moment `calendarEventTimeOnDay` names on a day. The stored value is Berlin wall time carried
 * in UTC fields, so its zone marker would be a lie: the local date and time are written without one. An entry that
 * fills the day is the day alone; one running in from the day before is the moment it ends, which is what it shows.
 */
export function calendarEventDateTimeOnDay(event: CalendarEvent, day: string): string {
  if (event.allDay) return day;
  if (event.start.slice(0, 10) < day) return event.end.slice(0, 10) > day ? day : localDateTime(event.end);
  return localDateTime(event.start);
}

function localDateTime(value: string): string {
  return `${value.slice(0, 10)}T${clockTime(value)}`;
}

/**
 * What runs at a moment and what begins next, for the board of a day. Both are reckoned in real instants, to the
 * millisecond: a wall time is ambiguous in the hour the clocks go back, and rounding would hold an entry starting at
 * 11:00:10 among the next ones until 11:01. An entry runs from its start up to, not including, its end; next are all
 * entries sharing the earliest start still ahead that falls on the day. All-day entries are left out: they run all day
 * and would fill the board.
 */
export function runningAndNext<T extends { start: string; startsAt: string; endsAt: string; allDay: boolean }>(entries: T[],
  day: string, now: number): { running: T[]; next: T[] } {
  const timed = entries.filter((entry) => !entry.allDay);
  const running = timed.filter((entry) => Date.parse(entry.startsAt) <= now && now < Date.parse(entry.endsAt))
    .sort((left, right) => Date.parse(left.endsAt) - Date.parse(right.endsAt));
  const ahead = timed.filter((entry) => Date.parse(entry.startsAt) > now && entry.start.slice(0, 10) === day);
  const first = Math.min(...ahead.map((entry) => Date.parse(entry.startsAt)));
  return { running, next: ahead.filter((entry) => Date.parse(entry.startsAt) === first) };
}

/** The time from `now` to an instant, as „25 Min.“ or „1 Std. 5 Min.“. Rounded up to the minute only here: with 24½
    minutes left it says 25, and it says 1 until the moment has come. */
export function minutesFromNowPhrase(now: number, instant: string): string {
  const minutes = Math.max(Math.ceil((Date.parse(instant) - now) / 60_000), 0);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} Min.`;
  return rest ? `${hours} Std. ${rest} Min.` : `${hours} Std.`;
}

/** A location as written in the feed, cut into the text around its addresses and the addresses themselves. */
export type CalendarLocationPart = { kind: "text"; text: string } | { kind: "link"; href: string };

const locationUrlPattern = /https?:\/\/[^\s<>"]+/giu;

/**
 * The address a match stands for. Punctuation that closes the sentence around it is not part of it, and a closing
 * parenthesis only is where the address opened one itself. Only web addresses are ever linked, so no feed can place a
 * `javascript:` or similar target into the page.
 */
/* `new URL` rather than `URL.canParse`: the course calendar renders this in the browser, and older Safari lacks it. */
function isWebAddress(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function trimmedUrl(match: string): string {
  let url = match.replace(/[.,;:!?]+$/u, "");
  if (url.endsWith(")") && !url.includes("(")) url = url.slice(0, -1).replace(/[.,;:!?]+$/u, "");
  return url;
}

/**
 * Splits a location into text and links. Feeds write a room, an address on its own, or an address inside a sentence
 * such as „online: https://…“ or „ONLINE; https://…“; every address in it becomes a link, wherever it stands.
 */
export function calendarLocationParts(location: string): CalendarLocationPart[] {
  const parts: CalendarLocationPart[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.kind === "text") last.text += text;
    else parts.push({ kind: "text", text });
  };
  let position = 0;
  for (const match of location.matchAll(locationUrlPattern)) {
    const url = trimmedUrl(match[0]);
    pushText(location.slice(position, match.index));
    if (isWebAddress(url)) parts.push({ kind: "link", href: url });
    else pushText(url);
    position = match.index + url.length;
  }
  pushText(location.slice(position));
  return parts;
}

/** A description split for a page that shows it collapsed: the line that stands for it, and what opening adds. */
export type CalendarDescriptionParts = { firstLine: string; rest: string; collapsible: boolean };

/** Up to this length a single line is shown as it is; anything longer would run past the column of a day page. */
const shortDescriptionLength = 120;

/**
 * Splits a description into its first line and the rest. Feeds carry anything from a lecturer's name to a whole
 * pasted meeting invitation, so a page listing many entries shows the first line and lets the rest be opened. A
 * description of one short line is not worth a control and stays as it is. Blank lines around the rest are dropped,
 * since opening would otherwise start with empty space.
 */
export function calendarDescriptionParts(description: string): CalendarDescriptionParts {
  const value = description.trim();
  const lineBreak = value.indexOf("\n");
  const firstLine = (lineBreak < 0 ? value : value.slice(0, lineBreak)).trim();
  /* Runs of blank lines shrink to one: pasted invitations space their parts out, and opened they would otherwise
     stand as gaps several lines high. */
  const rest = lineBreak < 0 ? "" : value.slice(lineBreak + 1).replace(/\n[^\S\n]*(?:\n[^\S\n]*)+\n/gu, "\n\n").trim();
  return { firstLine, rest, collapsible: Boolean(rest) || firstLine.length > shortDescriptionLength };
}

/** Upcoming calendar entries, grouped by their visible first day and capped to keep the interactive payload bounded. */
export function calendarGroups(events: CalendarEvent[], anchor: string): CalendarGroup[] {
  const anchorStart = `${anchor}T00:00:00.000Z`;
  const upcoming = events.filter((event) => event.end >= anchorStart).slice(0, 200);
  const groups: CalendarGroup[] = [];

  for (const event of upcoming) {
    const date = event.start < anchorStart ? anchor : event.start.slice(0, 10);
    const last = groups.at(-1);
    if (last?.date === date) last.events.push(event);
    else groups.push({ date, events: [event] });
  }
  return groups;
}

/**
 * A key for each entry that stays its own while the feed changes around it: its UID and its start, in which the
 * occurrences of a recurring entry differ, so an entry added before it changes no key — and leaves focus where it is.
 * Where these do not tell an entry apart — it has no UID, or shares UID and start with another — its content does:
 * counting such entries would hand one's key to the next when the first is gone, and the details open for it would
 * show another entry. Only entries alike in every respect are counted, and taking one's place for the other changes
 * nothing that shows.
 */
export function calendarEventKeys(events: CalendarEvent[]): string[] {
  const shared = new Map<string, number>();
  for (const event of events) shared.set(`${event.uid}@${event.start}`, (shared.get(`${event.uid}@${event.start}`) ?? 0) + 1);
  const seen = new Map<string, number>();
  return events.map((event) => {
    const base = `${event.uid}@${event.start}`;
    const key = event.uid && shared.get(base) === 1
      ? base
      : `${base}~${JSON.stringify([event.end, event.allDay, event.title, event.location, event.description])}`;
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count ? `${key}#${count}` : key;
  });
}

/** The bounded event payload needed by the list view from one anchor day onward. */
export function calendarEventsFrom(events: CalendarEvent[], anchor: string): CalendarEvent[] {
  return calendarGroups(events, anchor).flatMap((group) => group.events);
}

/** The bounded payload that can contribute to one visible calendar view. */
export function calendarEventsForView(events: CalendarEvent[], anchor: string, view: CourseCalendarView): CalendarEvent[] {
  if (view === "list") return calendarEventsFrom(events, anchor);
  const days = view === "week" ? calendarWeekDays(anchor) : calendarMonthDays(anchor);
  const from = days[0];
  const to = days.at(-1)!;
  return events.filter((event) => event.allDay
    ? event.start.slice(0, 10) <= to && event.end.slice(0, 10) >= from
    : event.start.slice(0, 10) >= from && event.start.slice(0, 10) <= to).slice(0, 200);
}

/**
 * Greedy column allocation for one day's timed events; all events in an overlap cluster share its column count. An
 * event takes up at least `minimumMinutes` of the grid, the least height an entry is drawn with, so an entry drawn
 * taller than it lasts never covers the next one and takes its presses.
 */
export function calendarEventPlacements(events: CalendarEvent[], minimumMinutes = 0): CalendarEventPlacement[] {
  const result: CalendarEventPlacement[] = [];
  let cluster: Array<Omit<CalendarEventPlacement, "columns">> = [];
  let clusterEnd = -Infinity;
  let columnEnds: number[] = [];

  const flush = () => {
    if (!cluster.length) return;
    const columns = Math.max(...cluster.map((placement) => placement.column)) + 1;
    result.push(...cluster.map((placement) => ({ ...placement, columns })));
    cluster = [];
    columnEnds = [];
  };

  for (const event of events.toSorted((left, right) => left.start.localeCompare(right.start))) {
    const start = Date.parse(event.start);
    const end = Math.max(Date.parse(event.end), start + minimumMinutes * 60_000);
    if (cluster.length && start >= clusterEnd) flush();
    let column = columnEnds.findIndex((columnEnd) => columnEnd <= start);
    if (column < 0) column = columnEnds.length;
    columnEnds[column] = end;
    cluster.push({ event, column });
    clusterEnd = Math.max(clusterEnd, end);
  }
  flush();
  return result;
}

/** The hours of the day grid, as whole hours of the day from 0 to 24. */
export type DayGridHours = { from: number; to: number };

/** The hours the day grid spans where no entry says otherwise: on a day without timed entries, or none read. */
export const defaultDayGridHours: DayGridHours = { from: 7, to: 20 };
/* Fewer hours would stretch a single short entry across the whole width of a wide screen. */
const minimumDayGridHours = 6;

/**
 * One entry in a course's row of the day grid: its lane, counted from the top, and where it starts and ends as a
 * share of the grid's width. An entry reaching beyond the grid, or beyond the day, is cut at its edge and says so, so
 * that the edge can be drawn open; its time is still written out in full. An all-day entry spans the whole width in a lane of its own.
 */
export type DayGridEntry = { event: CalendarEvent; lane: number; start: number; end: number; startsEarlier: boolean; endsLater: boolean };
export type DayGridRow = { entries: DayGridEntry[]; lanes: number };

const minutesPerDay = 24 * 60;
/** An entry cut down to a sliver, or lying wholly outside the grid, still gets this much width at the nearer edge.
    At the narrowest hour width (4rem) that is 32px, enough for the 24px target size of WCAG 2.5.8. */
const minimumGridMinutes = 30;

function clockMinutes(value: string): number {
  return Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16));
}

/** Where a timed entry runs on a day, in minutes from its midnight: one running in from the day before starts at
    midnight, one running on into the next ends there. */
function minutesOnDay(event: CalendarEvent, day: string): { from: number; to: number } {
  const from = event.start.slice(0, 10) < day ? 0 : clockMinutes(event.start);
  const to = event.end.slice(0, 10) > day ? minutesPerDay : Math.max(clockMinutes(event.end), from);
  return { from, to };
}

/**
 * The hours the day grid spans on a day: from the hour before the earliest timed entry of all the courses shown to the
 * hour after the latest, so that a short day is not drawn across thirteen hours and an early or late entry is not cut
 * off. It is one span for the whole page, so that the grids of all study programs keep one scale. On the day of
 * `nowMinute` (`YYYY-MM-DD HH:MM`, Berlin wall time) the present hour lies within it, for the line that marks it. It is
 * at least six hours, widened evenly where the day allows; without any timed entry it is the usual working day, again
 * with the present hour.
 */
export function dayGridHoursFor(events: CalendarEvent[], day: string, nowMinute: string | null = null): DayGridHours {
  const timed = events.filter((event) => !event.allDay);
  let from = timed.length ? Math.min(...timed.map((event) => Math.floor(minutesOnDay(event, day).from / 60) - 1)) : defaultDayGridHours.from;
  let to = timed.length ? Math.max(...timed.map((event) => Math.ceil(minutesOnDay(event, day).to / 60) + 1)) : defaultDayGridHours.to;
  if (nowMinute?.slice(0, 10) === day) {
    const hour = Number(nowMinute.slice(11, 13));
    from = Math.min(from, hour);
    to = Math.max(to, hour + 1);
  }
  from = Math.max(from, 0);
  to = Math.min(to, 24);
  const missing = minimumDayGridHours - (to - from);
  if (missing > 0) {
    from -= Math.floor(missing / 2);
    to += Math.ceil(missing / 2);
    if (from < 0) [from, to] = [0, to - from];
    if (to > 24) [from, to] = [from - (to - 24), 24];
  }
  return { from, to };
}

export function dayGridRow(events: CalendarEvent[], day: string, hours: DayGridHours = defaultDayGridHours): DayGridRow {
  const gridFrom = hours.from * 60;
  const gridTo = hours.to * 60;
  const span = gridTo - gridFrom;
  const allDay = events.filter((event) => event.allDay);
  const entries: DayGridEntry[] = allDay.map((event, lane) => ({ event, lane, start: 0, end: 1, startsEarlier: false, endsLater: false }));
  const drawn = events.filter((event) => !event.allDay).map((event) => {
    const { from, to } = minutesOnDay(event, day);
    let start = Math.min(Math.max(from, gridFrom), gridTo);
    let end = Math.min(Math.max(to, gridFrom), gridTo);
    if (end - start < minimumGridMinutes) {
      start = Math.min(start, gridTo - minimumGridMinutes);
      end = start + minimumGridMinutes;
    }
    return { event, from, to, start, end };
  });
  // Lanes follow the drawn intervals, as clamping and the minimum width can make separate events share a stretch of
  // the grid; the entries themselves stay in order of their real times, which is the order they are read and tabbed in.
  const lanes = new Map<CalendarEvent, number>();
  const laneEnds: number[] = [];
  for (const { event, start, end } of drawn.toSorted((left, right) =>
    left.start - right.start || left.end - right.end || left.event.start.localeCompare(right.event.start))) {
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    lanes.set(event, lane);
  }
  drawn.sort((left, right) => byRealStart(left.event, right.event));
  for (const { event, from, to, start, end } of drawn) {
    entries.push({
      event,
      lane: allDay.length + lanes.get(event)!,
      start: (start - gridFrom) / span,
      end: (end - gridFrom) / span,
      // Running in from the day before or on into the next, it is open at that edge even where the grid reaches midnight.
      startsEarlier: from < gridFrom || event.start < `${day}T00:00:00.000Z`,
      endsLater: to > gridTo || event.end > `${plusDays(day, 1)}T00:00:00.000Z`,
    });
  }
  return { entries, lanes: allDay.length + laneEnds.length };
}
