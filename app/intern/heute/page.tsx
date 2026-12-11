import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Fragment, Suspense } from "react";

import { CalendarLocation } from "@/components/calendar-location";
import { EventTimeText } from "@/components/event-time-text";
import { CourseAreaContent, CourseAreaScope, CourseAreaSelector } from "@/components/course-area-selector";
import { DayGridDetails, DayGridEntry } from "@/components/day-grid-details";
import { DayGridNow } from "@/components/day-grid-now";
import { DayNavigation } from "@/components/day-navigation";
import { DayPicker } from "@/components/day-picker";
import { DayViewStart } from "@/components/day-view-start";
import { DayViewSwitch } from "@/components/day-view-switch";
import { NowBoard, type NowBoardEntry } from "@/components/now-board";
import { SiteShell } from "@/components/site-shell";
import { sqlite } from "@/lib/db";
import { berlinCalendarDay, berlinWallMinute, currentInstant } from "@/lib/domain/calendar-day";
import { formatLongCalendarDay, relativeDayName, weekdayName } from "@/lib/domain/calendar-format";
import {
  calendarDescriptionParts,
  calendarEventDateTimeOnDay,
  calendarEventKeys,
  calendarEventTimeOnDay,
  dayGridHoursFor,
  dayGridRow,
  defaultDayGridHours,
  eventsDuringCalendarDay,
  type CalendarEvent,
  type DayGridHours,
} from "@/lib/domain/course-calendar";
import { getActiveAccount, managesAnyArea } from "@/lib/internal-auth";
import { readCourseCalendar } from "@/lib/services/course-calendar-feed";

import { readCourseAreaSelection, selectCourseAreaAction } from "../course-area";
import { studyingPrograms } from "../kurse/data";
import { searchParam } from "../search-params";
import { adjacentDay, courseWeekHref, dayPageHref, dayViewStartId, requestedDay, requestedView, signInHref, type DayView } from "./day-address";

/* Any other day than today is named by its date in the title: on a client-side change of day the title is what is
   announced, so a title that kept saying „Tagesplan“ would not tell that the day changed. */
export async function generateMetadata({ searchParams }: PageProps<"/intern/heute">): Promise<Metadata> {
  await connection();
  const day = requestedDay(searchParam(await searchParams, "datum"));
  return { title: day && day !== berlinCalendarDay() ? formatLongCalendarDay(day) : "Tagesplan" };
}

function EventLocation({ value }: { value: string }) {
  if (!value) return null;
  return <p className="today-event__detail"><CalendarLocation value={value} linkClassName="text-link" /></p>;
}

/**
 * A description that may run to a whole pasted meeting invitation. Closed, its first line stands for it, cut to one
 * line; opened, that line is shown whole and the rest follows below it, so nothing is shown twice. The control is the
 * browser's own disclosure: operable without a pointer and without JavaScript, and it reports its state itself.
 */
function EventDescription({ value }: { value: string }) {
  const { firstLine, rest, collapsible } = calendarDescriptionParts(value);
  if (!collapsible) return <p className="today-event__detail">{firstLine}</p>;
  return <details className="today-description">
    <summary><span className="today-description__first">{firstLine}</span></summary>
    {rest ? <p className="today-description__rest">{rest}</p> : null}
  </details>;
}

type CourseDayProps = { courseCode: string; day: string; dayPhrase: string; noteClassName: string };

/** The calendar entries of one course on one day, or the note that stands for them where there are none to show. */
async function readCourseDay({ courseCode, day, dayPhrase, noteClassName }: CourseDayProps) {
  const result = await readCourseCalendar(courseCode);
  if (result.kind === "not-found") return { note: <p className={noteClassName}>Kein Vorlesungskalender gefunden.</p> };
  if (result.kind === "unavailable") return { note: <p className={noteClassName}>Vorlesungskalender zurzeit nicht erreichbar.</p> };
  const events = eventsDuringCalendarDay(result.events, day);
  if (!events.length) return { note: <p className={noteClassName}>{dayPhrase} keine Kalendertermine.</p> };
  return { events };
}

/**
 * The calendar entries of one course on one day, read from the external lecture calendar (ADR 0015). Each course
 * streams in on its own, so one slow or unreachable feed holds up its own row and not the page.
 */
async function CourseDay(props: CourseDayProps) {
  const { day } = props;
  const { note, events } = await readCourseDay(props);
  if (!events) return note;
  const keys = calendarEventKeys(events);
  return <ol className="today-events">{events.map((event, index) => <li className="today-event" key={keys[index]}>
    <time className="today-event__time" dateTime={calendarEventDateTimeOnDay(event, day)}><EventTimeText text={calendarEventTimeOnDay(event, day)} /></time>
    <div>
      <p className="today-event__title">{event.title}</p>
      <EventLocation value={event.location} />
      {event.description ? <EventDescription value={event.description} /> : null}
    </div>
  </li>)}</ol>;
}

/**
 * The same entries as a row of the day grid: each placed by its clock times, overlapping ones in lanes below each
 * other. The time and title of every entry stay text, so the row reads as the list does; only the layout is visual.
 * Location and description, for which an entry has no room, are in the details it opens.
 */
function CourseDayGrid({ courseCode, day, hours, read: { note, events } }: { courseCode: string; day: string; hours: DayGridHours;
  read: { note?: React.ReactNode; events?: CalendarEvent[] } }) {
  if (!events) return note;
  const { entries, lanes } = dayGridRow(events, day, hours);
  const keys = calendarEventKeys(entries.map(({ event }) => event));
  return <ol className="day-grid__lanes" style={{ "--day-grid-lanes": lanes, "--day-grid-hours": hours.to - hours.from } as React.CSSProperties}>
    {entries.map(({ event, ...placement }, index) => <DayGridEntry key={keys[index]} {...placement}
      details={{ id: `${courseCode}-${keys[index]}`, courseCode, time: calendarEventTimeOnDay(event, day), dateTime: calendarEventDateTimeOnDay(event, day), title: event.title,
        location: event.location, description: event.description }} />)}
  </ol>;
}
type BoardCourse = { id: string; code: string };

/**
 * The board of what runs now and next across the shown courses of today. It waits for all their feeds, in a boundary
 * of its own, so the course rows below still stream in one by one. The feeds are read through the same cache as the
 * rows, which also joins a read already under way.
 */
async function TodayBoard({ courses, day }: { courses: BoardCourse[]; day: string }) {
  const results = await Promise.all(courses.map(async (course) => ({ course, result: await readCourseCalendar(course.code) })));
  const entries: NowBoardEntry[] = results.flatMap(({ course, result }) => result.kind !== "available" ? []
    : eventsDuringCalendarDay(result.events, day).filter((event) => !event.allDay).map((event, index) => ({
      key: `${course.id}-${event.uid}-${event.start}-${index}`, courseCode: course.code,
      // The week the entry is listed under, which for one running in from Sunday night is the one before.
      courseHref: courseWeekHref(course.id, event.start.slice(0, 10), day), title: event.title, location: event.location,
      start: event.start, startsAt: event.startsAt, endsAt: event.endsAt, allDay: false,
      time: calendarEventTimeOnDay(event, day), dateTime: calendarEventDateTimeOnDay(event, day),
    })));
  const unavailable = results.filter(({ result }) => result.kind === "unavailable").map(({ course }) => course.code);
  return <>
    {/* Rendered at the time the page is served, so the board reads right without a script, if only as of then. */}
    <NowBoard day={day} serverNow={currentInstant()} entries={entries} emptyNote={results.some(({ result }) => result.kind === "available")
      ? "Heute keine Termine mit Uhrzeit." : "Kein Vorlesungskalender verfügbar."} />
    {unavailable.length ? <p className="now-board__note">Nicht erreichbar, Termine können fehlen: {unavailable.join(", ")}</p> : null}
  </>;
}

/** The hours the grids of a day span, fitted to the timed entries of all the courses shown, as far as they could be read. */
async function readDayGridHours(courseCodes: string[], day: string, nowMinute: string | null): Promise<DayGridHours> {
  const results = await Promise.all(courseCodes.map((courseCode) => readCourseCalendar(courseCode)));
  return dayGridHoursFor(results.flatMap((result) => result.kind === "available" ? eventsDuringCalendarDay(result.events, day) : []),
    day, nowMinute);
}

type GridCourse = { id: string; code: string; currentPhase: string };

/* Marks what is still loading, so that the start of the view can tell when the page has settled. */
const pending = { "data-pending": "" };

/**
 * The day grid of one study program. All grids of the page share one span of hours, fitted to the entries of every
 * course shown, so the hours and entries of each wait for all feeds rather than streaming in row by row as the list
 * does. The courses themselves are there from the start: the keyboard reaches them while the entries load, and a
 * course link in focus stays in place when they arrive.
 */
function ProgramDayGrid({ programId, courses, day, today, dayPhrase, hours }: { programId: string; courses: GridCourse[];
  day: string; today: string; dayPhrase: string; hours: Promise<DayGridHours> }) {
  const loadingHours = defaultDayGridHours.to - defaultDayGridHours.from;
  /* The grid is wider than a narrow screen and scrolls in a region of its own, which the keyboard reaches. */
  return <div className="day-grid" role="region" aria-labelledby={`program-${programId}`} tabIndex={0}>
    <div className="day-grid__inner">
      <Suspense key={`hours-${day}`} fallback={<div className="day-grid__hours" style={{ "--day-grid-hours": loadingHours } as React.CSSProperties}
        aria-hidden="true" />}>
        <DayGridHourLabels hours={hours} />
      </Suspense>
      <ul className="day-grid__courses">{courses.map((course) => <li className="day-grid__course" key={course.id}>
        <div className="day-grid__label">
          <CourseHeading course={course} day={day} today={today} className="today-course__code" />
          <p className="today-course__standing">{course.currentPhase}</p>
        </div>
        <Suspense key={day} fallback={<p className="day-grid__note" {...pending}>Kalendertermine werden geladen…</p>}>
          <CourseDayGridRow courseCode={course.code} day={day} dayPhrase={dayPhrase} hours={hours} />
        </Suspense>
      </li>)}</ul>
      {day === today ? <Suspense key={`now-${day}`} fallback={null}><DayGridNowLine day={day} hours={hours} /></Suspense> : null}
    </div>
  </div>;
}

/** The hours along the top of a grid; their count also sets its width. */
async function DayGridHourLabels({ hours }: { hours: Promise<DayGridHours> }) {
  const span = await hours;
  const length = span.to - span.from;
  return <div className="day-grid__hours" style={{ "--day-grid-hours": length } as React.CSSProperties} aria-hidden="true">
    {Array.from({ length: length + 1 }, (_, index) => span.from + index).map((hour) => <span key={hour}
      style={{ "--day-grid-start": (hour - span.from) / length } as React.CSSProperties}>
      {String(hour).padStart(2, "0")}
    </span>)}
  </div>;
}

async function CourseDayGridRow({ courseCode, day, dayPhrase, hours }: { courseCode: string; day: string; dayPhrase: string;
  hours: Promise<DayGridHours> }) {
  const [span, read] = await Promise.all([hours, readCourseDay({ courseCode, day, dayPhrase, noteClassName: "day-grid__note" })]);
  return <CourseDayGrid courseCode={courseCode} day={day} hours={span} read={read} />;
}

async function DayGridNowLine({ day, hours }: { day: string; hours: Promise<DayGridHours> }) {
  const span = await hours;
  return <DayGridNow day={day} fromHour={span.from} toHour={span.to} />;
}

/** The course leads to its week in the lecture calendar, the view this page is a one-day excerpt of. */
function CourseHeading({ course, day, today, className }: { course: { id: string; code: string }; day: string; today: string; className: string }) {
  return <h3 className={className}><Link href={courseWeekHref(course.id, day, today)}>{course.code}</Link></h3>;
}

/**
 * The entry page after sign-in shows lecture calendars for courses whose study period includes today, or the day
 * `datum` names. The area selector can narrow the day to one of the account's managed areas.
 */
export default async function TodayPage({ searchParams }: PageProps<"/intern/heute">) {
  await connection();
  const raw = await searchParams;
  const asked = requestedDay(searchParam(raw, "datum"));
  const view: DayView = requestedView(searchParam(raw, "ansicht"));
  const account = await getActiveAccount();
  if (!account) redirect(signInHref(asked, view));
  // Without an area there are no own courses, and the overview is where that is explained.
  if (!managesAnyArea(account)) redirect("/intern");
  const today = berlinCalendarDay();
  const day = asked ?? today;
  /* Today and the list have one address each, the one without their parameter; a date or view that is none — invalid,
     empty or given twice — goes there too. */
  if ((raw.datum !== undefined && day === today) || (raw.ansicht !== undefined && view === "list")) redirect(dayPageHref({ day, view }, today));
  // Only today's page, whose own address has no date, links to today without one.
  const href = (page: { day: string; view: DayView }) => dayPageHref(page, asked ? null : today);
  const previousDay = adjacentDay(day, -1);
  const nextDay = adjacentDay(day, 1);
  const relativeName = relativeDayName(day, today);
  const dayPhrase = relativeName ?? "An diesem Tag";
  // Only the grid has entries that open details; the list shows them in full.
  const GridDetails = view === "grid" ? DayGridDetails : Fragment;
  const { areas, selectedArea } = await readCourseAreaSelection(account, "today", day);
  const programs = studyingPrograms(sqlite, account, day, selectedArea?.id);
  /* As on the overview: the area is named only once more than one is shown, since only then can a study program name
     occur twice. */
  const namesAreas = new Set(programs.map((program) => program.areaName)).size > 1;
  const shownCourses = programs.flatMap((program) => program.years.flatMap((year) => year.courses));
  // Started once for all grids, through the same cache their rows read from.
  const gridHours = view === "grid"
    ? readDayGridHours(shownCourses.map((course) => course.code), day, day === today ? berlinWallMinute(new Date(currentInstant())) : null)
    : null;

  return <SiteShell section="heute"><section className="today" aria-labelledby="today-heading">
    <header className="course-overview__header">
      {/* Every day is headed the same way, a short name and the date beside it, so the heading keeps its shape while
          paging: the relative name where there is one, the weekday further away. Both stand in the heading, so the
          section it names is named by the date as well. The non-breaking space keeps the dot with the name. */}
      <h1 id="today-heading">{relativeName ?? weekdayName(day)}{"\u00a0"}<span className="day-heading__separator" aria-hidden="true">·</span>{" "}
        <time className="day-heading__date" dateTime={day}>{formatLongCalendarDay(day, { weekday: !!relativeName })}</time></h1>
      <DayNavigation previousHref={previousDay && href({ day: previousDay, view })} todayHref={dayPageHref({ day: today, view }, today)}
        nextHref={nextDay && href({ day: nextDay, view })}>
        {/* Keyed by the area: the marks it has read count the courses of the area it was shown for. */}
        <DayPicker key={selectedArea?.id ?? ""} day={day} today={today} view={view} area={selectedArea ? { id: selectedArea.id, name: selectedArea.name } : null} />
      </DayNavigation>
    </header>
    {/* Keyed by the day so an open list closes on day change and the unscripted fallback drops any unsubmitted choice. */}
    {/* The area and the view share one row where both fit: both choose what the page below shows. */}
    <CourseAreaScope>
      <div className="today-controls">
        {areas.length > 0 ? <CourseAreaSelector key={day} areas={areas} selectedArea={selectedArea}
          allowAll action={selectCourseAreaAction.bind(null, "today")}>
          {day !== today ? <input type="hidden" name="datum" value={day} /> : null}
          {view === "grid" ? <input type="hidden" name="ansicht" value="raster" /> : null}
        </CourseAreaSelector> : null}
        {/* The board of today stands between the switch and the view it switches, so the switch leads past it. */}
        <DayViewSwitch listHref={`${href({ day, view: "list" })}#${dayViewStartId}`} gridHref={`${href({ day, view: "grid" })}#${dayViewStartId}`}
          current={view} />
      </div>
      <CourseAreaContent>
        {day === today && programs.length ? <section className="now-board" aria-labelledby="now-board-heading">
          <h2 id="now-board-heading" className="now-board__name">Jetzt</h2>
          <Suspense fallback={<p className="now-board__empty" {...pending}>Kalendertermine werden geladen…</p>}>
            <TodayBoard day={day} courses={shownCourses.map(({ id, code }) => ({ id, code }))} />
          </Suspense>
        </section> : null}
        <DayViewStart view={view} />
        {programs.length
          ? <GridDetails>{programs.map((program) => {
            const courses = program.years.flatMap((year) => year.courses);
            return <section className="program-group" key={program.id}>
              <h2 className="program-group__name" id={`program-${program.id}`}>
                <span className="program-group__abbreviation">{program.abbreviation}</span> {program.name}
                {/* An area bearing the name of its study program would only repeat it, as in the course list. */}
                {namesAreas && program.areaName !== program.name ? <span className="program-group__area"> {program.areaName}</span> : null}
              </h2>
              {/* Keyed by the day, so that a change of day shows it loading anew; a kept boundary would instead hold the
                  previous day on screen until the slowest feed has answered. */}
              {view === "list"
                ? <ul className="today-courses">{courses.map((course) => <li className="today-course" key={course.id}>
                  <div>
                    <CourseHeading course={course} day={day} today={today} className="today-course__code" />
                    <p className="today-course__standing">{course.currentPhase}</p>
                  </div>
                  <Suspense key={day} fallback={<p className="today-course__note" {...pending}>Kalendertermine werden geladen…</p>}>
                    <CourseDay courseCode={course.code} day={day} dayPhrase={dayPhrase} noteClassName="today-course__note" />
                  </Suspense>
                </li>)}</ul>
                : <ProgramDayGrid programId={program.id} courses={courses} day={day} today={today} dayPhrase={dayPhrase} hours={gridHours!} />}
            </section>;
          })}</GridDetails>
          : <p className="empty-note">{selectedArea ? `Im Bereich ${selectedArea.name}` : "In Ihren Bereichen"} studiert {relativeName?.toLowerCase() ?? "an diesem Tag"} kein Kurs.</p>}
      </CourseAreaContent>
    </CourseAreaScope>
  </section></SiteShell>;
}
