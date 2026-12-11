import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Fragment, Suspense } from "react";

import { CalendarLocation } from "@/components/calendar-location";
import { EventTimeText } from "@/components/event-time-text";
import { CourseAreaSelector } from "@/components/course-area-selector";
import { DayGridDetails, DayGridEntry } from "@/components/day-grid-details";
import { DayGridNow } from "@/components/day-grid-now";
import { DayNavigation } from "@/components/day-navigation";
import { DayPicker } from "@/components/day-picker";
import { DayViewSwitch } from "@/components/day-view-switch";
import { NowBoard, type NowBoardEntry } from "@/components/now-board";
import { SiteShell } from "@/components/site-shell";
import { sqlite } from "@/lib/db";
import { berlinCalendarDay, currentInstant } from "@/lib/domain/calendar-day";
import { formatLongCalendarDay, relativeDayName } from "@/lib/domain/calendar-format";
import { calendarDescriptionParts, calendarEventDateTimeOnDay, calendarEventTimeOnDay, dayGridHours, dayGridRow, eventsDuringCalendarDay } from "@/lib/domain/course-calendar";
import { getActiveAccount, managesAnyArea } from "@/lib/internal-auth";
import { readCourseCalendar } from "@/lib/services/course-calendar-feed";

import { readCourseAreaSelection, selectCourseAreaAction } from "../course-area";
import { studyingPrograms } from "../kurse/data";
import { searchParam } from "../search-params";
import { adjacentDay, courseWeekHref, dayPageHref, requestedDay, requestedView, signInHref, type DayView } from "./day-address";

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
  return <ol className="today-events">{events.map((event, index) => <li className="today-event" key={`${event.uid}-${event.start}-${index}`}>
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
async function CourseDayGrid(props: CourseDayProps) {
  const { courseCode, day } = props;
  const { note, events } = await readCourseDay(props);
  if (!events) return note;
  const { entries, lanes } = dayGridRow(events, day);
  return <ol className="day-grid__lanes" style={{ "--day-grid-lanes": lanes } as React.CSSProperties}>
    {entries.map(({ event, ...placement }, index) => <DayGridEntry key={`${event.uid}-${event.start}-${index}`} {...placement}
      details={{ courseCode, time: calendarEventTimeOnDay(event, day), dateTime: calendarEventDateTimeOnDay(event, day), title: event.title,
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

const gridHourLabels = Array.from({ length: dayGridHours.to - dayGridHours.from + 1 }, (_, index) => dayGridHours.from + index);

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
  const href = (page: { day: string; view: DayView }) => dayPageHref(page, today);
  /* Today and the list have one address each, the one without their parameter; a date or view that is none — invalid,
     empty or given twice — goes there too. */
  if ((raw.datum !== undefined && day === today) || (raw.ansicht !== undefined && view === "list")) redirect(href({ day, view }));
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

  return <SiteShell section="heute"><section className="today" aria-labelledby="today-heading">
    <header className="course-overview__header">
      {relativeName
        ? <div className="course-overview__title"><h1 id="today-heading">{relativeName}</h1><span className="course-overview__separator" aria-hidden="true">·</span>
          <p className="course-overview__count"><time dateTime={day}>{formatLongCalendarDay(day)}</time></p></div>
        : <div className="course-overview__title"><h1 id="today-heading"><time dateTime={day}>{formatLongCalendarDay(day)}</time></h1></div>}
      <DayNavigation previousHref={previousDay && href({ day: previousDay, view })} todayHref={href({ day: today, view })}
        nextHref={nextDay && href({ day: nextDay, view })}>
        {/* Keyed by the area: the marks it has read count the courses of the area it was shown for. */}
        <DayPicker key={selectedArea?.id ?? ""} day={day} today={today} view={view} area={selectedArea ? { id: selectedArea.id, name: selectedArea.name } : null} />
      </DayNavigation>
    </header>
    {/* Keyed by the day: a choice left unsubmitted would otherwise outlast the change of day, and where the new day has
        no option for it the field would show „Alle Bereiche“ while the saved area still filters the list. */}
    {/* The area and the view share one row where both fit: both choose what the page below shows. */}
    <div className="today-controls">
      {areas.length > 0 ? <CourseAreaSelector key={day} areas={areas} selectedArea={selectedArea}
        allowAll action={selectCourseAreaAction.bind(null, "today")}>
        {day !== today ? <input type="hidden" name="datum" value={day} /> : null}
        {view === "grid" ? <input type="hidden" name="ansicht" value="raster" /> : null}
      </CourseAreaSelector> : null}
      <DayViewSwitch listHref={href({ day, view: "list" })} gridHref={href({ day, view: "grid" })} current={view} />
    </div>
    {day === today && programs.length ? <section className="now-board" aria-labelledby="now-board-heading">
      <h2 id="now-board-heading" className="now-board__name">Jetzt</h2>
      <Suspense fallback={<p className="now-board__empty">Kalendertermine werden geladen…</p>}>
        <TodayBoard day={day} courses={programs.flatMap((program) => program.years.flatMap((year) => year.courses))
          .map(({ id, code }) => ({ id, code }))} />
      </Suspense>
    </section> : null}
    {programs.length
      ? <GridDetails>{programs.map((program) => {
        const courses = program.years.flatMap((year) => year.courses);
        const courseHeading = (course: (typeof courses)[number], className: string) => <h3 className={className}>
          {/* The course leads to its week in the lecture calendar, the view this page is a one-day excerpt of. */}
          <Link href={courseWeekHref(course.id, day, today)}>{course.code}</Link>
        </h3>;
        /* Keyed by the day, so that a change of day shows each row loading anew; a kept boundary would instead hold the
           previous day on screen until the slowest feed has answered. */
        const courseDay = (course: (typeof courses)[number], noteClassName: string, Content: typeof CourseDay) =>
          <Suspense key={day} fallback={<p className={noteClassName}>Kalendertermine werden geladen…</p>}>
            <Content courseCode={course.code} day={day} dayPhrase={dayPhrase} noteClassName={noteClassName} />
          </Suspense>;
        return <section className="program-group" key={program.id}>
          <h2 className="program-group__name" id={`program-${program.id}`}>
            <span className="program-group__abbreviation">{program.abbreviation}</span> {program.name}
            {/* An area bearing the name of its study program would only repeat it, as in the course list. */}
            {namesAreas && program.areaName !== program.name ? <span className="program-group__area"> {program.areaName}</span> : null}
          </h2>
          {view === "list"
            ? <ul className="today-courses">{courses.map((course) => <li className="today-course" key={course.id}>
              <div>
                {courseHeading(course, "today-course__code")}
                <p className="today-course__standing">{course.currentPhase}</p>
              </div>
              {courseDay(course, "today-course__note", CourseDay)}
            </li>)}</ul>
            /* The grid is wider than a narrow screen and scrolls in a region of its own, which the keyboard reaches. */
            : <div className="day-grid" role="region" aria-labelledby={`program-${program.id}`} tabIndex={0}>
              <div className="day-grid__inner" style={{ "--day-grid-hours": dayGridHours.to - dayGridHours.from } as React.CSSProperties}>
                <div className="day-grid__hours" aria-hidden="true">
                  {gridHourLabels.map((hour) => <span key={hour}
                    style={{ "--day-grid-start": (hour - dayGridHours.from) / (dayGridHours.to - dayGridHours.from) } as React.CSSProperties}>
                    {String(hour).padStart(2, "0")}
                  </span>)}
                </div>
                <ul className="day-grid__courses">{courses.map((course) => <li className="day-grid__course" key={course.id}>
                  <div className="day-grid__label">
                    {courseHeading(course, "today-course__code")}
                    <p className="today-course__standing">{course.currentPhase}</p>
                  </div>
                  {courseDay(course, "day-grid__note", CourseDayGrid)}
                </li>)}</ul>
                {day === today ? <DayGridNow day={day} fromHour={dayGridHours.from} toHour={dayGridHours.to} /> : null}
              </div>
            </div>}
        </section>;
      })}</GridDetails>
      : <p className="empty-note">{selectedArea ? `Im Bereich ${selectedArea.name}` : "In Ihren Bereichen"} studiert {relativeName?.toLowerCase() ?? "an diesem Tag"} kein Kurs.</p>}
  </section></SiteShell>;
}
