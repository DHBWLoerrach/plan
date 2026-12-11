import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CalendarEventList, CourseCalendar } from "@/components/course-calendar";
import { parseCourseCalendar, type CalendarEvent } from "@/lib/domain/course-calendar";

const events: CalendarEvent[] = [
  {
    uid: "one",
    title: "Analysis",
    start: "2026-08-10T09:00:00.000Z",
    end: "2026-08-10T12:15:00.000Z",
    location: "A336",
    description: "Bitte Laptop mitbringen",
    allDay: false,
    startsAt: "2026-08-10T07:00:00.000Z",
    endsAt: "2026-08-10T10:15:00.000Z",
  },
  {
    uid: "two",
    title: "Online-Seminar",
    start: "2026-08-11T13:00:00.000Z",
    end: "2026-08-11T14:00:00.000Z",
    location: "online: https://example.test/room",
    description: "",
    allDay: false,
    startsAt: "2026-08-11T11:00:00.000Z",
    endsAt: "2026-08-11T12:00:00.000Z",
  },
];

describe("CalendarEventList", () => {
  it("renders the readable calendar details grouped by day", () => {
    const markup = renderToStaticMarkup(createElement(CalendarEventList, { events, anchor: "2026-08-10" }));

    expect(markup).toContain("Montag, 10. August 2026");
    expect(markup).toContain("09:00–12:15");
    expect(markup).toContain("Analysis");
    expect(markup).toContain("A336");
    expect(markup).toContain("Bitte Laptop mitbringen");
    // An address inside the location is linked wherever it stands, and the words before it stay.
    expect(markup).toContain('online: </span><a href="https://example.test/room"');
    expect(markup).toContain('rel="noopener noreferrer"');
  });

  it("states when the feed has no future calendar entries", () => {
    const markup = renderToStaticMarkup(createElement(CalendarEventList, { events: [], anchor: "2026-08-10" }));
    expect(markup).toContain("Keine Kalendertermine ab diesem Datum");
  });

  /* An entry lasting one day says so and does not name a period from that day to the next — what the feed writes as
     its end is the day after the last one it covers, and the day is what is read here. */
  it("names a single all-day entry as lasting the whole day", () => {
    const [holiday] = parseCourseCalendar([
      "BEGIN:VEVENT", "UID:holiday", "SUMMARY:Feiertag", "DTSTART;VALUE=DATE:20260810", "DTEND;VALUE=DATE:20260811", "END:VEVENT",
    ].join("\r\n"));
    const markup = renderToStaticMarkup(createElement(CalendarEventList, { events: [holiday], anchor: "2026-08-10" }));

    expect(markup).toContain("ganztägig");
    expect(markup).not.toContain("11.08.");
  });
});

describe("CourseCalendar", () => {
  it("kennzeichnet die Zeitraum-Navigation als benannte Gruppe", () => {
    const markup = renderToStaticMarkup(createElement(CourseCalendar, {
      courseId: "course-1",
      initialAnchor: "2026-08-06",
      initialView: "week",
      initialResult: { kind: "available", events: [] },
    }));

    expect(markup).toContain('role="group"');
    expect(markup).toContain('aria-label="Kalenderzeitraum"');
    expect(markup).toContain('aria-label="Kalenderansicht"');
  });

  it("renders a weekly time grid with parallel teaching events", () => {
    const markup = renderToStaticMarkup(createElement(CourseCalendar, {
      courseId: "course-1",
      initialAnchor: "2026-08-10",
      initialView: "week",
      initialResult: { kind: "available", events },
    }));

    expect(markup).toContain("Montag, 10. August");
    expect(markup).toContain("10.–16. August 2026");
    expect(markup).toContain("Analysis");
    expect(markup).toContain("Listenansicht ab diesem Tag");
  });

  it("sets a short entry on one line with time and title only, so neither gives way to room or description", () => {
    const short: CalendarEvent = { ...events[0], uid: "short", title: "Sprechstunde", start: "2026-08-12T09:00:00.000Z", end: "2026-08-12T09:29:00.000Z",
      startsAt: "2026-08-12T07:00:00.000Z", endsAt: "2026-08-12T07:29:00.000Z" };
    const markup = renderToStaticMarkup(createElement(CourseCalendar, {
      courseId: "course-1",
      initialAnchor: "2026-08-10",
      initialView: "week",
      initialResult: { kind: "available", events: [...events, short] },
    }));

    // Time first, its end an element of its own that a narrow entry hides from sight but not from a screen reader;
    // then the title, and nothing else — room and description are in the entry's details.
    expect(markup).toMatch(/<article[^>]*data-short=""[^>]*><button[^>]*><time[^>]*>09:00<span>–09:29<\/span><\/time> <span class="[^"]*">Sprechstunde<\/span><\/button><\/article>/);
    expect(markup).toMatch(/<article(?![^>]*data-short)[^>]*><button[^>]*><time[^>]*>09:00–12:15<\/time> <span class="[^"]*">Analysis<\/span><\/button><p/);
  });

  it("renders a monthly grid whose entries open their details", () => {
    const markup = renderToStaticMarkup(createElement(CourseCalendar, {
      courseId: "course-1",
      initialAnchor: "2026-08-10",
      initialView: "month",
      initialResult: { kind: "available", events },
    }));

    expect(markup).toContain('aria-label="Monatsansicht August 2026"');
    // The start shows; the end is in the name, as in the week.
    expect(markup).toMatch(/<button[^>]*><span>09:00<span class="sr-only">–12:15<\/span><\/span> <strong>Analysis<\/strong><\/button>/);
    expect(markup).toContain("Woche für Montag, 10. August öffnen");
  });
});
