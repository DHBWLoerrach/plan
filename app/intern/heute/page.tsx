import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { CalendarLocation } from "@/components/calendar-location";
import { CourseAreaSelector } from "@/components/course-area-selector";
import { DayNavigation } from "@/components/day-navigation";
import { InternalNav } from "@/components/internal-nav";
import { SiteShell } from "@/components/site-shell";
import { sqlite } from "@/lib/db";
import { berlinCalendarDay } from "@/lib/domain/calendar-day";
import { formatLongCalendarDay, relativeDayName } from "@/lib/domain/calendar-format";
import { calendarDescriptionParts, calendarEventTimeOnDay, eventsOnCalendarDay, type CalendarEvent } from "@/lib/domain/course-calendar";
import { getActiveAccount, managesAnyArea } from "@/lib/internal-auth";
import { readCourseCalendar } from "@/lib/services/course-calendar-feed";

import { readCourseAreaSelection, selectCourseAreaAction } from "../course-area";
import { studyingPrograms } from "../kurse/data";
import { searchParam } from "../search-params";
import { adjacentDay, dayPageHref, requestedDay, signInHref } from "./day-address";

/* Any other day than today is named by its date in the title: on a client-side change of day the title is what is
   announced, so a title that kept saying „Heute“ would not tell that the day changed. */
export async function generateMetadata({ searchParams }: PageProps<"/intern/heute">): Promise<Metadata> {
  await connection();
  const day = requestedDay(searchParam(await searchParams, "datum"));
  return { title: day && day !== berlinCalendarDay() ? formatLongCalendarDay(day) : "Heute" };
}

/**
 * The machine-readable moment an entry begins. The stored value is Berlin wall time carried in UTC fields, so its
 * zone marker would be a lie: the local date and time are written without one, an all-day entry as the day alone.
 */
function eventDateTime(event: CalendarEvent, day: string): string {
  return event.allDay ? day : event.start.slice(0, 16);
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

/**
 * The calendar entries of one course on one day, read from the external lecture calendar (ADR 0015). Each course
 * streams in on its own, so one slow or unreachable feed holds up its own row and not the page.
 */
async function CourseDay({ courseCode, day, dayPhrase }: { courseCode: string; day: string; dayPhrase: string }) {
  const result = await readCourseCalendar(courseCode);
  if (result.kind === "not-found") return <p className="today-course__note">Kein Vorlesungskalender gefunden.</p>;
  if (result.kind === "unavailable") return <p className="today-course__note">Vorlesungskalender zurzeit nicht erreichbar.</p>;
  const events = eventsOnCalendarDay(result.events, day);
  if (!events.length) return <p className="today-course__note">{dayPhrase} keine Kalendertermine.</p>;
  return <ol className="today-events">{events.map((event, index) => <li className="today-event" key={`${event.uid}-${event.start}-${index}`}>
    <time className="today-event__time" dateTime={eventDateTime(event, day)}>{calendarEventTimeOnDay(event)}</time>
    <div>
      <p className="today-event__title">{event.title}</p>
      <EventLocation value={event.location} />
      {event.description ? <EventDescription value={event.description} /> : null}
    </div>
  </li>)}</ol>;
}

/**
 * The entry page after sign-in shows lecture calendars for courses whose study period includes today, or the day
 * `datum` names. The area selector can narrow the day to one of the account's managed areas.
 */
export default async function TodayPage({ searchParams }: PageProps<"/intern/heute">) {
  await connection();
  const raw = await searchParams;
  const asked = requestedDay(searchParam(raw, "datum"));
  const account = await getActiveAccount();
  if (!account) redirect(signInHref(asked));
  // Without an area there are no own courses, and the overview is where that is explained.
  if (!managesAnyArea(account)) redirect("/intern");
  const today = berlinCalendarDay();
  const day = asked ?? today;
  // Today and a date that is none — invalid, empty or given twice — have one address, the one without a date.
  if (raw.datum !== undefined && day === today) redirect("/intern/heute");
  const previousDay = adjacentDay(day, -1);
  const nextDay = adjacentDay(day, 1);
  const relativeName = relativeDayName(day, today);
  const { areas, selectedArea } = await readCourseAreaSelection(account, "today", day);
  const programs = studyingPrograms(sqlite, account, day, selectedArea?.id);
  /* As on the overview: the area is named only once more than one is shown, since only then can a study program name
     occur twice. */
  const namesAreas = new Set(programs.map((program) => program.areaName)).size > 1;

  return <SiteShell nav={<InternalNav account={account} current="heute" />}><section className="today" aria-labelledby="today-heading">
    <header className="course-overview__header">
      {relativeName
        ? <div className="course-overview__title"><h1 id="today-heading">{relativeName}</h1><span className="course-overview__separator" aria-hidden="true">·</span>
          <p className="course-overview__count"><time dateTime={day}>{formatLongCalendarDay(day)}</time></p></div>
        : <div className="course-overview__title"><h1 id="today-heading"><time dateTime={day}>{formatLongCalendarDay(day)}</time></h1></div>}
      <DayNavigation previousHref={previousDay && dayPageHref(previousDay, today)} todayHref={dayPageHref(today, today)}
        nextHref={nextDay && dayPageHref(nextDay, today)} />
    </header>
    {/* Keyed by the day: a choice left unsubmitted would otherwise outlast the change of day, and where the new day has
        no option for it the field would show „Alle Bereiche“ while the saved area still filters the list. */}
    {areas.length > 0 ? <CourseAreaSelector key={day} areas={areas} selectedArea={selectedArea}
      allowAll action={selectCourseAreaAction.bind(null, "today")}>
      {day !== today ? <input type="hidden" name="datum" value={day} /> : null}
    </CourseAreaSelector> : null}
    {programs.length
      ? programs.map((program) => <section className="program-group" key={program.id}>
        <h2 className="program-group__name">
          <span className="program-group__abbreviation">{program.abbreviation}</span> {program.name}
          {/* An area bearing the name of its study program would only repeat it, as in the course list. */}
          {namesAreas && program.areaName !== program.name ? <span className="program-group__area"> {program.areaName}</span> : null}
        </h2>
        <ul className="today-courses">{program.years.flatMap((year) => year.courses).map((course) => <li className="today-course" key={course.id}>
          <div>
            {/* The course leads to its week in the lecture calendar, the view this page is a one-day excerpt of. */}
            <h3 className="today-course__code"><Link href={`/intern/kurse/${course.id}?kalender=woche${day !== today ? `&datum=${day}` : ""}`}>{course.code}</Link></h3>
            <p className="today-course__standing">{course.currentPhase}</p>
          </div>
          {/* Keyed by the day, so that a change of day shows each row loading anew; a kept boundary would instead hold
              the previous day on screen until the slowest feed has answered. */}
          <Suspense key={day} fallback={<p className="today-course__note">Kalendertermine werden geladen…</p>}>
            <CourseDay courseCode={course.code} day={day} dayPhrase={relativeName ?? "An diesem Tag"} />
          </Suspense>
        </li>)}</ul>
      </section>)
      : <p className="empty-note">{selectedArea ? `Im Bereich ${selectedArea.name}` : "In Ihren Bereichen"} studiert {relativeName?.toLowerCase() ?? "an diesem Tag"} kein Kurs.</p>}
  </section></SiteShell>;
}
