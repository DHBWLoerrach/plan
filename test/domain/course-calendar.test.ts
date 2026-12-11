import { describe, expect, it } from "vitest";

import {
  minutesFromNowPhrase,
  runningAndNext,
  calendarDescriptionParts,
  calendarLocationParts,
  calendarEventKeys,
  calendarEventPlacements,
  calendarEventsForView,
  calendarEventDateTimeOnDay,
  calendarEventTimeOnDay,
  calendarMonthDays,
  calendarWeekDays,
  courseCalendarView,
  eventsDuringCalendarDay,
  eventsOnCalendarDay,
  normalizeCalendarAnchor,
  parseCourseCalendar,
  calendarGroups,
  dayGridHoursFor,
  dayGridRow,
  daysWithCourseEvents,
  defaultDayGridHours,
} from "@/lib/domain/course-calendar";

const calendar = (events: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events}\r\nEND:VCALENDAR\r\n`;

describe("parseCourseCalendar", () => {
  it("reads DHBW calendar events and represents UTC times as Berlin wall time", () => {
    const [event] = parseCourseCalendar(calendar([
      "BEGIN:VEVENT",
      "UID:event-1",
      "SUMMARY:Analysis\\, Teil 1",
      "DTSTART:20260513T070000Z",
      "DTEND:20260513T101500Z",
      "LOCATION:A336",
      "DESCRIPTION:Zeile 1\\nZeile 2",
      "END:VEVENT",
    ].join("\r\n")));

    expect(event).toEqual({
      uid: "event-1",
      title: "Analysis, Teil 1",
      start: "2026-05-13T09:00:00.000Z",
      end: "2026-05-13T12:15:00.000Z",
      location: "A336",
      description: "Zeile 1\nZeile 2",
      allDay: false,
      startsAt: "2026-05-13T07:00:00.000Z",
      endsAt: "2026-05-13T10:15:00.000Z",
    });
  });

  it("unfolds lines, reads an all-day period down to its last covered day and ignores incomplete events", () => {
    const events = parseCourseCalendar(calendar([
      "BEGIN:VEVENT",
      "UID:event-1",
      "SUMMARY:Klausurwo",
      " che",
      "DTSTART;VALUE=DATE:20260706",
      "DTEND;VALUE=DATE:20260711",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "SUMMARY:Ohne Ende",
      "DTSTART:20260706T090000",
      "END:VEVENT",
    ].join("\r\n")));

    // Monday to Friday: the feed writes the following Saturday, which the week does not reach into.
    expect(events).toEqual([expect.objectContaining({
      title: "Klausurwoche",
      start: "2026-07-06T00:00:00.000Z",
      end: "2026-07-10T00:00:00.000Z",
      allDay: true,
    })]);
    expect(eventsOnCalendarDay(events, "2026-07-10").map((event) => event.title)).toEqual(["Klausurwoche"]);
    expect(eventsOnCalendarDay(events, "2026-07-11")).toEqual([]);
  });

  /* The one day an entry lasts is written as two, and a day that begins and ends the entry is what the views ask for
     to say „ganztägig“ rather than a period from one day to the next. */
  it("keeps a single all-day entry on the one day it covers", () => {
    const [event] = parseCourseCalendar(calendar([
      "BEGIN:VEVENT", "UID:holiday", "SUMMARY:Feiertag", "DTSTART;VALUE=DATE:20260706", "DTEND;VALUE=DATE:20260707", "END:VEVENT",
    ].join("\r\n")));

    expect(event).toMatchObject({ start: "2026-07-06T00:00:00.000Z", end: "2026-07-06T00:00:00.000Z", allDay: true });
    expect(eventsOnCalendarDay([event], "2026-07-07")).toEqual([]);
  });
});

describe("calendarGroups", () => {
  it("groups upcoming events by day and places a running all-day event on the anchor day", () => {
    const events = parseCourseCalendar(calendar([
      "BEGIN:VEVENT",
      "UID:week",
      "SUMMARY:Klausurwoche",
      "DTSTART;VALUE=DATE:20260706",
      "DTEND;VALUE=DATE:20260711",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:lecture",
      "SUMMARY:Vorlesung",
      "DTSTART:20260708T090000",
      "DTEND:20260708T120000",
      "END:VEVENT",
    ].join("\r\n")));

    expect(calendarGroups(events, "2026-07-08")).toEqual([{
      date: "2026-07-08",
      events: [expect.objectContaining({ title: "Klausurwoche" }), expect.objectContaining({ title: "Vorlesung" })],
    }]);
  });
});

describe("normalizeCalendarAnchor", () => {
  it("accepts real ISO calendar days and otherwise falls back", () => {
    expect(normalizeCalendarAnchor("2026-02-28", "2026-08-06")).toBe("2026-02-28");
    expect(normalizeCalendarAnchor("2026-02-29", "2026-08-06")).toBe("2026-08-06");
    expect(normalizeCalendarAnchor(undefined, "2026-08-06")).toBe("2026-08-06");
  });
});

describe("courseCalendarView", () => {
  it("übersetzt ausschließlich die drei adressierbaren Kalenderansichten", () => {
    expect(courseCalendarView("woche")).toBe("week");
    expect(courseCalendarView("monat")).toBe("month");
    expect(courseCalendarView("liste")).toBe("list");
    expect(courseCalendarView("unbekannt")).toBeNull();
  });
});

describe("calendar view periods", () => {
  it("builds a Monday-based week and a month made of complete weeks", () => {
    expect(calendarWeekDays("2026-07-08")).toEqual([
      "2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10", "2026-07-11", "2026-07-12",
    ]);

    const july = calendarMonthDays("2026-07-15");
    expect(july).toHaveLength(35);
    expect(july.at(0)).toBe("2026-06-29");
    expect(july.at(-1)).toBe("2026-08-02");
  });

  it("includes events intersecting the visible week or month", () => {
    const events = parseCourseCalendar(calendar([
      "BEGIN:VEVENT", "UID:running", "SUMMARY:Klausurwoche", "DTSTART;VALUE=DATE:20260706", "DTEND;VALUE=DATE:20260711", "END:VEVENT",
      "BEGIN:VEVENT", "UID:sunday", "SUMMARY:Sonntag", "DTSTART:20260712T090000", "DTEND:20260712T100000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:later", "SUMMARY:Später", "DTSTART:20260803T090000", "DTEND:20260803T100000", "END:VEVENT",
    ].join("\r\n")));

    expect(calendarEventsForView(events, "2026-07-08", "week").map((event) => event.uid)).toEqual(["running", "sunday"]);
    expect(calendarEventsForView(events, "2026-07-15", "month").map((event) => event.uid)).toEqual(["running", "sunday"]);
    expect(eventsOnCalendarDay(events, "2026-07-08").map((event) => event.uid)).toEqual(["running"]);
  });
});

describe("calendarEventKeys", () => {
  const event = (uid: string, start: string) => ({ uid, start, end: start, title: "", location: "", description: "", allDay: false, startsAt: "", endsAt: "" });

  it("keys an entry by its UID and start, so an entry added before changes no key", () => {
    const keys = calendarEventKeys([event("a", "2026-07-06T09:00:00.000Z"), event("b", "2026-07-06T10:00:00.000Z")]);
    expect(keys).toEqual(["a@2026-07-06T09:00:00.000Z", "b@2026-07-06T10:00:00.000Z"]);
    expect(calendarEventKeys([event("early", "2026-07-06T08:00:00.000Z"), event("b", "2026-07-06T10:00:00.000Z")])[1]).toBe(keys[1]);
  });

  /* Counted, the second of two entries without a UID would take the first one's key once it is gone, and details open
     for the first would show the second. */
  it("keys entries that UID and start do not tell apart by their content, and counts only exact copies", () => {
    const start = "2026-07-06T09:00:00.000Z";
    const a = { ...event("", start), title: "Hinweis A", location: "A100" };
    const b = { ...event("", start), title: "Hinweis B", location: "B200" };
    const [keyA, keyB, copyOfB] = calendarEventKeys([a, b, { ...b }]);
    expect(new Set([keyA, keyB, copyOfB]).size).toBe(3);
    expect(calendarEventKeys([b])[0]).toBe(keyB);
    expect(copyOfB).toBe(`${keyB}#1`);
    // Twins under one UID are told apart the same way.
    const [first, second] = calendarEventKeys([{ ...a, uid: "x" }, { ...b, uid: "x" }]);
    expect(first).not.toBe(second);
    expect(calendarEventKeys([{ ...b, uid: "x" }])[0]).toBe("x@2026-07-06T09:00:00.000Z");
  });
});

describe("calendarEventPlacements", () => {
  it("places overlapping events beside each other and starts a new cluster afterwards", () => {
    const events = parseCourseCalendar(calendar([
      "BEGIN:VEVENT", "UID:first", "SUMMARY:Erster Termin", "DTSTART:20260706T090000", "DTEND:20260706T110000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:parallel", "SUMMARY:Parallel", "DTSTART:20260706T100000", "DTEND:20260706T120000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:later", "SUMMARY:Danach", "DTSTART:20260706T120000", "DTEND:20260706T130000", "END:VEVENT",
    ].join("\r\n")));

    expect(calendarEventPlacements(events)).toEqual([
      { event: expect.objectContaining({ uid: "first" }), column: 0, columns: 2 },
      { event: expect.objectContaining({ uid: "parallel" }), column: 1, columns: 2 },
      { event: expect.objectContaining({ uid: "later" }), column: 0, columns: 1 },
    ]);
  });

  it("keeps back-to-back short events apart that are drawn taller than they last", () => {
    const events = parseCourseCalendar(calendar([
      "BEGIN:VEVENT", "UID:first", "SUMMARY:Erster", "DTSTART:20260706T090000", "DTEND:20260706T091000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:second", "SUMMARY:Zweiter", "DTSTART:20260706T091000", "DTEND:20260706T092000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:later", "SUMMARY:Danach", "DTSTART:20260706T094000", "DTEND:20260706T100000", "END:VEVENT",
    ].join("\r\n")));

    expect(calendarEventPlacements(events)).toEqual([
      expect.objectContaining({ column: 0, columns: 1 }), expect.objectContaining({ column: 0, columns: 1 }), expect.objectContaining({ column: 0, columns: 1 }),
    ]);
    expect(calendarEventPlacements(events, 24)).toEqual([
      { event: expect.objectContaining({ uid: "first" }), column: 0, columns: 2 },
      { event: expect.objectContaining({ uid: "second" }), column: 1, columns: 2 },
      { event: expect.objectContaining({ uid: "later" }), column: 0, columns: 1 },
    ]);
  });
});

describe("calendarEventTimeOnDay", () => {
  const event = { uid: "one", title: "Analysis", location: "", description: "", startsAt: "", endsAt: "" };

  it("writes the Berlin wall time a timed entry runs from and to", () => {
    const [parsed] = parseCourseCalendar(calendar("BEGIN:VEVENT\r\nUID:one\r\nSUMMARY:Analysis\r\nDTSTART:20261105T071500Z\r\nDTEND:20261105T103000Z\r\nEND:VEVENT"));
    expect(calendarEventTimeOnDay(parsed)).toBe("08:15–11:30");
  });

  it("calls an all-day entry all-day on every day it covers", () => {
    expect(calendarEventTimeOnDay({ ...event, allDay: true, start: "2026-11-02T00:00:00.000Z", end: "2026-11-06T00:00:00.000Z" })).toBe("ganztägig");
  });
});

describe("calendarDescriptionParts", () => {
  it("leaves a single short line as it is", () => {
    expect(calendarDescriptionParts("  Herr Schmidt  ")).toEqual({ firstLine: "Herr Schmidt", rest: "", collapsible: false });
  });

  it("splits a description of several lines after its first, dropping the blank lines around the rest", () => {
    expect(calendarDescriptionParts("Zoom-Einladung\n\nMeeting-ID: 648\nKenncode: 356\n"))
      .toEqual({ firstLine: "Zoom-Einladung", rest: "Meeting-ID: 648\nKenncode: 356", collapsible: true });
  });

  it("shrinks runs of blank lines in the rest to one", () => {
    expect(calendarDescriptionParts("Einladung\nMeeting-ID: 648\n\n \n\t\u00a0\n---\n\n\nSIP").rest).toBe("Meeting-ID: 648\n\n---\n\nSIP");
  });

  it("makes a single line collapsible once it is too long to stand in the column", () => {
    const line = "x".repeat(121);
    expect(calendarDescriptionParts(line)).toEqual({ firstLine: line, rest: "", collapsible: true });
    expect(calendarDescriptionParts("x".repeat(120)).collapsible).toBe(false);
  });
});

describe("calendarLocationParts", () => {
  it("keeps a room as text", () => {
    expect(calendarLocationParts("A336")).toEqual([{ kind: "text", text: "A336" }]);
  });

  it("links an address standing alone", () => {
    expect(calendarLocationParts("https://zoom.us/j/1?pwd=x")).toEqual([{ kind: "link", href: "https://zoom.us/j/1?pwd=x" }]);
  });

  it("links an address inside a sentence and keeps the words around it", () => {
    expect(calendarLocationParts("ONLINE; https://eu02web.zoom-x.de/j/648?pwd=s.1 oder Raum K102")).toEqual([
      { kind: "text", text: "ONLINE; " },
      { kind: "link", href: "https://eu02web.zoom-x.de/j/648?pwd=s.1" },
      { kind: "text", text: " oder Raum K102" },
    ]);
  });

  it("leaves closing punctuation and an unopened parenthesis outside the address", () => {
    expect(calendarLocationParts("(Zoom: https://zoom.us/j/1).")).toEqual([
      { kind: "text", text: "(Zoom: " },
      { kind: "link", href: "https://zoom.us/j/1" },
      { kind: "text", text: ")." },
    ]);
    expect(calendarLocationParts("https://de.wikipedia.org/wiki/Raum_(Physik)")).toEqual([
      { kind: "link", href: "https://de.wikipedia.org/wiki/Raum_(Physik)" },
    ]);
  });

  it("never links anything but a web address", () => {
    expect(calendarLocationParts("javascript:alert(1)")).toEqual([{ kind: "text", text: "javascript:alert(1)" }]);
  });
});

describe("dayGridRow", () => {
  const timed = (uid: string, start: string, end: string) =>
    ({ uid, title: uid, start: `2026-12-10T${start}:00.000Z`, end: `2026-12-10T${end}:00.000Z`, location: "", description: "", allDay: false,
      startsAt: "", endsAt: "" });
  // The grid spans 07:00 to 20:00, 13 hours, so an hour is 1/13 of its width.
  const hour = 1 / 13;

  it("places entries by their clock times and stacks overlapping ones in lanes", () => {
    const { entries, lanes } = dayGridRow([timed("a", "09:45", "17:00"), timed("b", "16:00", "18:30"), timed("c", "08:00", "09:00")], "2026-12-10");
    expect(lanes).toBe(2);
    expect(entries.map(({ event, lane }) => [event.uid, lane])).toEqual([["c", 0], ["a", 0], ["b", 1]]);
    const [first] = entries;
    expect(first.start).toBeCloseTo(hour);
    expect(first.end).toBeCloseTo(2 * hour);
  });

  it("cuts entries at the edges of the grid and says so", () => {
    const { entries } = dayGridRow([timed("early", "06:00", "08:00"), timed("late", "19:00", "21:00")], "2026-12-10");
    expect(entries.map(({ start, end, startsEarlier, endsLater }) => ({ start, end, startsEarlier, endsLater }))).toEqual([
      { start: 0, end: expect.closeTo(hour), startsEarlier: true, endsLater: false },
      { start: expect.closeTo(12 * hour), end: 1, startsEarlier: false, endsLater: true },
    ]);
  });

  it("keeps an entry wholly outside the grid visible at the nearer edge", () => {
    const { entries } = dayGridRow([timed("evening", "20:30", "21:30")], "2026-12-10");
    expect(entries[0].end).toBe(1);
    expect(entries[0].start).toBeCloseTo(1 - 30 / (13 * 60));
    expect(entries[0].endsLater).toBe(true);
  });

  it("stacks separate entries that end up drawn on the same stretch", () => {
    const outside = dayGridRow([timed("five", "05:00", "05:30"), timed("six", "06:00", "06:30")], "2026-12-10");
    expect(outside.lanes).toBe(2);
    expect(outside.entries.map(({ event, lane }) => [event.uid, lane])).toEqual([["five", 0], ["six", 1]]);

    const short = dayGridRow([timed("first", "10:00", "10:05"), timed("second", "10:10", "10:15"), timed("later", "10:30", "10:40")], "2026-12-10");
    expect(short.entries.map(({ event, lane }) => [event.uid, lane])).toEqual([["first", 0], ["second", 1], ["later", 0]]);
  });

  it("keeps the entries in order of their real times when the minimum width moves them at the edge", () => {
    const { entries } = dayGridRow([timed("short", "19:45", "19:47"), timed("earlier", "19:31", "19:42")], "2026-12-10");
    expect(entries.map(({ event, lane, start, end }) => [event.uid, lane, start, end])).toEqual([
      ["earlier", 0, expect.closeTo(1 - 30 / (13 * 60)), 1],
      ["short", 1, expect.closeTo(1 - 30 / (13 * 60)), 1],
    ]);
  });

  it("gives every all-day entry a full lane above the timed ones", () => {
    const allDay = { ...timed("holiday", "00:00", "00:00"), end: "2026-12-11T00:00:00.000Z", allDay: true };
    const { entries, lanes } = dayGridRow([timed("a", "10:00", "11:00"), allDay], "2026-12-10");
    expect(lanes).toBe(2);
    expect(entries.map(({ event, lane, start, end }) => [event.uid, lane, start, end])).toEqual([["holiday", 0, 0, 1], ["a", 1, expect.closeTo(3 * hour), expect.closeTo(4 * hour)]]);
  });
});

describe("dayGridHoursFor", () => {
  const timed = (start: string, end: string, allDay = false) =>
    ({ uid: start, title: start, start: `${start}:00.000Z`, end: `${end}:00.000Z`, location: "", description: "", allDay, startsAt: "",
      endsAt: "" });

  it("spans from the hour before the earliest entry to the hour after the latest", () => {
    expect(dayGridHoursFor([timed("2026-12-10T08:15", "2026-12-10T11:30"), timed("2026-12-10T13:00", "2026-12-10T16:45")], "2026-12-10"))
      .toEqual({ from: 7, to: 18 });
    expect(dayGridHoursFor([timed("2026-12-10T18:00", "2026-12-10T21:00"), timed("2026-12-10T05:30", "2026-12-10T07:00")], "2026-12-10"))
      .toEqual({ from: 4, to: 22 });
  });

  it("spans at least six hours, widened evenly as far as the day allows", () => {
    expect(dayGridHoursFor([timed("2026-12-10T10:00", "2026-12-10T11:00")], "2026-12-10")).toEqual({ from: 8, to: 14 });
    expect(dayGridHoursFor([timed("2026-12-10T00:30", "2026-12-10T01:00")], "2026-12-10")).toEqual({ from: 0, to: 6 });
    expect(dayGridHoursFor([timed("2026-12-10T23:00", "2026-12-10T23:30")], "2026-12-10")).toEqual({ from: 18, to: 24 });
  });

  it("reaches midnight for an entry running in from the day before or on into the next", () => {
    expect(dayGridHoursFor([timed("2026-12-09T22:00", "2026-12-10T02:00"), timed("2026-12-10T08:00", "2026-12-10T10:00")], "2026-12-10"))
      .toEqual({ from: 0, to: 11 });
    expect(dayGridHoursFor([timed("2026-12-10T20:00", "2026-12-11T02:00")], "2026-12-10")).toEqual({ from: 18, to: 24 });
  });

  it("holds the present hour on its day, and only there", () => {
    const lecture = timed("2026-12-10T09:00", "2026-12-10T12:00");
    expect(dayGridHoursFor([lecture], "2026-12-10", "2026-12-10 06:40")).toEqual({ from: 6, to: 13 });
    expect(dayGridHoursFor([lecture], "2026-12-10", "2026-12-10 18:05")).toEqual({ from: 8, to: 19 });
    expect(dayGridHoursFor([lecture], "2026-12-10", "2026-12-11 06:40")).toEqual({ from: 8, to: 14 });
  });

  it("spans the usual working day where no timed entry says otherwise, still holding the present hour", () => {
    expect(dayGridHoursFor([], "2026-12-10", "2026-12-10 12:40")).toEqual(defaultDayGridHours);
    // Otherwise the line of the present would leave a grid left open in the evening, and it would be built anew for nothing.
    expect(dayGridHoursFor([], "2026-12-10", "2026-12-10 20:05")).toEqual({ from: 7, to: 21 });
    expect(dayGridHoursFor([], "2026-12-10", "2026-12-10 06:40")).toEqual({ from: 6, to: 20 });
    expect(dayGridHoursFor([timed("2026-12-10T00:00", "2026-12-10T00:00", true)], "2026-12-10")).toEqual({ from: 7, to: 20 });
  });

  it("places the entries of a row on the span it is given", () => {
    const { entries } = dayGridRow([timed("2026-12-10T09:00", "2026-12-10T10:00")], "2026-12-10", { from: 8, to: 14 });
    expect(entries[0]).toMatchObject({ start: expect.closeTo(1 / 6), end: expect.closeTo(2 / 6), startsEarlier: false, endsLater: false });
  });

  it("leaves an entry open at midnight where it runs in from the day before or on into the next", () => {
    const overnight = timed("2026-12-09T22:00", "2026-12-10T02:00");
    const late = timed("2026-12-10T20:00", "2026-12-11T02:00");
    const toMidnight = timed("2026-12-10T20:00", "2026-12-11T00:00");
    const { entries } = dayGridRow([overnight, late, toMidnight], "2026-12-10", { from: 0, to: 24 });
    expect(entries.map(({ event, startsEarlier, endsLater }) => [event.end.slice(0, 16), startsEarlier, endsLater])).toEqual([
      ["2026-12-10T02:00", true, false], ["2026-12-11T00:00", false, false], ["2026-12-11T02:00", false, true]]);
  });
});

describe("daysWithCourseEvents", () => {
  const event = (start: string, end: string, allDay = false) =>
    ({ uid: start, title: start, start: `${start}:00.000Z`, end: `${end}:00.000Z`, location: "", description: "", allDay, startsAt: "",
      endsAt: "" });

  it("marks the days on which a course has an entry while it studies, as the day page shows them", () => {
    const studying = { studyStart: "2026-12-02", studyEnd: "2026-12-31", events: [
      event("2026-12-01T09:00", "2026-12-01T12:00"),
      event("2026-12-03T09:00", "2026-12-03T12:00"),
      event("2026-12-05T00:00", "2026-12-06T00:00", true),
    ] };
    const elsewhere = { studyStart: "2026-12-07", studyEnd: "2026-12-07", events: [event("2026-12-07T13:00", "2026-12-07T14:00")] };
    expect(daysWithCourseEvents([studying, elsewhere], "2026-11-30", "2026-12-08")).toEqual(["2026-12-03", "2026-12-05", "2026-12-06", "2026-12-07"]);
    expect(daysWithCourseEvents([], "2026-11-30", "2026-12-08")).toEqual([]);
  });
});

describe("entries running overnight", () => {
  const at = (uid: string, start: string, end: string) =>
    ({ uid, title: uid, start: `${start}:00.000Z`, end: `${end}:00.000Z`, location: "", description: "", allDay: false, startsAt: "",
      endsAt: "" });
  const overnight = at("exam", "2026-12-10T22:00", "2026-12-11T02:00");
  const toMidnight = at("party", "2026-12-10T20:00", "2026-12-11T00:00");
  const throughDay = at("fair", "2026-12-10T08:00", "2026-12-12T18:00");

  it("belong to every day they run on, on the day page", () => {
    const events = [overnight, toMidnight, throughDay];
    expect(eventsDuringCalendarDay(events, "2026-12-10").map((event) => event.uid)).toEqual(["exam", "party", "fair"]);
    expect(eventsDuringCalendarDay(events, "2026-12-11").map((event) => event.uid)).toEqual(["exam", "fair"]);
    expect(eventsDuringCalendarDay(events, "2026-12-12").map((event) => event.uid)).toEqual(["fair"]);
    expect(eventsDuringCalendarDay(events, "2026-12-13")).toEqual([]);
    // The course calendar keeps listing them under the day they begin only.
    expect(eventsOnCalendarDay(events, "2026-12-11")).toEqual([]);
  });

  it("run on into the next day even when they end seconds after its midnight", () => {
    const late = { ...overnight, start: "2026-12-10T23:00:00.000Z", end: "2026-12-11T00:00:30.000Z" };
    expect(eventsDuringCalendarDay([late], "2026-12-11")).toEqual([late]);
    expect(calendarEventDateTimeOnDay(late, "2026-12-11")).toBe("2026-12-11T00:00:30");
    expect(calendarEventTimeOnDay(late, "2026-12-11")).toBe("bis 00:00:30");
    expect(calendarEventTimeOnDay(late, "2026-12-10")).toBe("23:00\u00a0– 11.12., 00:00:30");
    expect(calendarEventDateTimeOnDay({ ...late, start: "2026-12-11T09:00:15.000Z" }, "2026-12-11")).toBe("2026-12-11T09:00:15");
    // The seconds come from the feed itself.
    const [parsed] = parseCourseCalendar(calendar("BEGIN:VEVENT\r\nUID:late\r\nSUMMARY:Spät\r\nDTSTART:20261210T220000Z\r\nDTEND:20261210T230030Z\r\nEND:VEVENT"));
    expect(calendarEventDateTimeOnDay(parsed, "2026-12-11")).toBe("2026-12-11T00:00:30");
    expect(daysWithCourseEvents([{ studyStart: "2026-10-01", studyEnd: "2029-09-30", events: [late] }], "2026-12-11", "2026-12-11"))
      .toEqual(["2026-12-11"]);
  });

  it("name the day they end on where it is a later one", () => {
    expect(calendarEventTimeOnDay(throughDay, "2026-12-10")).toBe("08:00\u00a0– 12.12., 18:00");
    expect(calendarEventTimeOnDay(throughDay)).toBe("08:00\u00a0– 12.12., 18:00");
    expect(calendarEventTimeOnDay(overnight, "2026-12-10")).toBe("22:00\u00a0– 11.12., 02:00");
    // Midnight closes the day it begins on, so the clock times say it all.
    expect(calendarEventTimeOnDay(toMidnight, "2026-12-10")).toBe("20:00–00:00");
    expect(calendarEventTimeOnDay(at("day", "2026-12-10T00:00", "2026-12-11T00:00"), "2026-12-10")).toBe("00:00\u00a0– 11.12., 00:00");
    expect(calendarEventTimeOnDay(at("long", "2026-12-10T20:00", "2026-12-12T00:00"), "2026-12-10")).toBe("20:00\u00a0– 12.12., 00:00");
    expect(calendarEventTimeOnDay(at("turn", "2026-12-31T22:00", "2027-01-01T02:00"))).toBe("22:00\u00a0– 01.01., 02:00");
  });

  it("say how they run on a later day", () => {
    expect(calendarEventTimeOnDay(overnight, "2026-12-11")).toBe("bis 02:00");
    expect(calendarEventTimeOnDay(throughDay, "2026-12-11")).toBe("ganztägig");
    expect(calendarEventTimeOnDay(throughDay, "2026-12-12")).toBe("bis 18:00");
  });

  // What the time element says by machine is what it shows: the start, the end it runs until, or the day it fills.
  it("give the moment their time names", () => {
    expect(calendarEventDateTimeOnDay(overnight, "2026-12-10")).toBe("2026-12-10T22:00");
    expect(calendarEventDateTimeOnDay(overnight, "2026-12-11")).toBe("2026-12-11T02:00");
    expect(calendarEventDateTimeOnDay(throughDay, "2026-12-11")).toBe("2026-12-11");
    expect(calendarEventDateTimeOnDay({ ...overnight, allDay: true }, "2026-12-10")).toBe("2026-12-10");
  });

  it("run to the edge of the grid on the day they begin and from it on the next", () => {
    const evening = dayGridRow([overnight], "2026-12-10").entries[0];
    expect(evening).toMatchObject({ end: 1, startsEarlier: false, endsLater: true });
    expect(evening.start).toBeCloseTo(1 - 30 / (13 * 60));
    const morning = dayGridRow([overnight], "2026-12-11").entries[0];
    expect(morning).toMatchObject({ start: 0, startsEarlier: true, endsLater: false });
    expect(morning.end).toBeCloseTo(30 / (13 * 60));
  });

  // Past 9999-12-31 the next day is no date at all, so the days are counted rather than compared.
  it("are marked up to the last day the date format names, and no further", () => {
    const course = { studyStart: "9999-01-01", studyEnd: "9999-12-31", events: [at("last", "9999-12-31T09:00", "9999-12-31T10:00")] };
    expect(daysWithCourseEvents([course], "9999-12-30", "9999-12-31")).toEqual(["9999-12-31"]);
    expect(daysWithCourseEvents([], "9999-12-30", "9999-12-31")).toEqual([]);
  });

  it("mark the days they run on", () => {
    const course = { studyStart: "2026-10-01", studyEnd: "2029-09-30", events: [overnight] };
    expect(daysWithCourseEvents([course], "2026-12-09", "2026-12-12")).toEqual(["2026-12-10", "2026-12-11"]);
  });
});

describe("the board of today", () => {
  // In December Berlin is an hour ahead of UTC.
  const instant = (wall: string) => new Date(Date.parse(`${wall}Z`) - 60 * 60_000).toISOString();
  const entry = (start: string, end: string, allDay = false) =>
    ({ start: `${start}.000Z`, end: `${end}.000Z`, startsAt: instant(start), endsAt: instant(end), allDay });
  const at = (wall: string) => Date.parse(instant(wall));
  const lecture = entry("2026-12-10T09:00:00", "2026-12-10T10:30:00");
  const lab = entry("2026-12-10T10:00:00", "2026-12-10T12:00:00");
  const lunchTalk = entry("2026-12-10T13:00:00", "2026-12-10T13:45:00");
  const seminar = entry("2026-12-10T13:00:00", "2026-12-10T16:00:00");
  const evening = entry("2026-12-10T18:00:00", "2026-12-10T19:00:00");
  const holiday = entry("2026-12-10T00:00:00", "2026-12-11T00:00:00", true);
  const all = [evening, seminar, lab, lecture, lunchTalk, holiday];

  it("shows what runs, the sooner ending first, and every entry of the next start", () => {
    expect(runningAndNext(all, "2026-12-10", at("2026-12-10T10:15:00"))).toEqual({ running: [lecture, lab], next: [seminar, lunchTalk] });
  });

  it("lets an entry run up to, not including, its end, and leaves all-day entries out", () => {
    expect(runningAndNext(all, "2026-12-10", at("2026-12-10T10:30:00"))).toEqual({ running: [lab], next: [seminar, lunchTalk] });
    expect(runningAndNext(all, "2026-12-10", at("2026-12-10T09:00:00")).running).toEqual([lecture]);
    expect(runningAndNext(all, "2026-12-10", at("2026-12-10T12:30:00"))).toEqual({ running: [], next: [seminar, lunchTalk] });
  });

  it("has nothing next once the day's last entry has begun, even with entries on the next day", () => {
    const tomorrow = entry("2026-12-11T08:00:00", "2026-12-11T09:00:00");
    expect(runningAndNext([...all, tomorrow], "2026-12-10", at("2026-12-10T18:30:00"))).toEqual({ running: [evening], next: [] });
    expect(runningAndNext([...all, tomorrow], "2026-12-10", at("2026-12-10T20:00:00"))).toEqual({ running: [], next: [] });
  });

  it("counts entries running in from the night before, and moves an entry over to the second it starts and ends", () => {
    const overnight = entry("2026-12-09T22:00:00", "2026-12-10T02:00:00");
    const late = entry("2026-12-10T11:00:10", "2026-12-10T12:00:30");
    expect(runningAndNext([overnight, late], "2026-12-10", at("2026-12-10T01:00:00")).running).toEqual([overnight]);
    expect(runningAndNext([late], "2026-12-10", at("2026-12-10T11:00:09"))).toEqual({ running: [], next: [late] });
    expect(runningAndNext([late], "2026-12-10", at("2026-12-10T11:00:40"))).toEqual({ running: [late], next: [] });
    expect(runningAndNext([late], "2026-12-10", at("2026-12-10T12:00:29")).running).toEqual([late]);
    expect(runningAndNext([late], "2026-12-10", at("2026-12-10T12:00:30")).running).toEqual([]);
  });

  it("phrases the time left or ahead, rounded up to the minute", () => {
    const now = at("2026-12-10T10:15:00");
    expect(minutesFromNowPhrase(now, instant("2026-12-10T10:30:00"))).toBe("15 Min.");
    expect(minutesFromNowPhrase(now + 30_000, instant("2026-12-10T10:30:00"))).toBe("15 Min.");
    expect(minutesFromNowPhrase(now, instant("2026-12-10T11:15:00"))).toBe("1 Std.");
    expect(minutesFromNowPhrase(now, instant("2026-12-10T13:00:00"))).toBe("2 Std. 45 Min.");
    expect(minutesFromNowPhrase(at("2026-12-10T09:00:00"), instant("2026-12-10T09:00:30"))).toBe("1 Min.");
    expect(minutesFromNowPhrase(at("2026-12-10T23:30:00"), instant("2026-12-11T00:10:00"))).toBe("40 Min.");
  });
});

describe("the hour the clocks go back", () => {
  // On 25 October 2026 Berlin goes from 03:00 summer time back to 02:00 at 01:00 UTC, so 02:00–03:00 happens twice.
  const parse = (start: string, end: string) => parseCourseCalendar(calendar(
    ["BEGIN:VEVENT", "UID:night", "SUMMARY:Nacht", `DTSTART:${start}`, `DTEND:${end}`, "END:VEVENT"].join("\r\n")))[0];

  it("keeps the real moments of an entry whose wall time ends before it starts", () => {
    const event = parse("20261025T004500Z", "20261025T011500Z");
    expect(event).toMatchObject({ start: "2026-10-25T02:45:00.000Z", end: "2026-10-25T02:15:00.000Z",
      startsAt: "2026-10-25T00:45:00.000Z", endsAt: "2026-10-25T01:15:00.000Z" });
    const { running } = runningAndNext([event], "2026-10-25", Date.parse("2026-10-25T01:00:00Z"));
    expect(running).toEqual([event]);
    expect(minutesFromNowPhrase(Date.parse("2026-10-25T01:00:00Z"), event.endsAt)).toBe("15 Min.");
  });

  it("keeps entries in the order they really begin, which the list and the day grid are read and tabbed in", () => {
    // 02:45 summer time is 00:45 UTC, half an hour before 02:15 winter time at 01:15 UTC.
    const events = parseCourseCalendar(calendar([
      "BEGIN:VEVENT", "UID:winter", "SUMMARY:Winterzeit", "DTSTART:20261025T011500Z", "DTEND:20261025T014500Z", "END:VEVENT",
      "BEGIN:VEVENT", "UID:summer", "SUMMARY:Sommerzeit", "DTSTART:20261025T004500Z", "DTEND:20261025T010000Z", "END:VEVENT",
    ].join("\r\n")));
    expect(events.map((event) => event.uid)).toEqual(["summer", "winter"]);
    expect(dayGridRow(events.toReversed(), "2026-10-25").entries.map(({ event }) => event.uid)).toEqual(["summer", "winter"]);
  });

  it("reads a time without zone as Berlin wall time, the earlier of the two in the repeated hour", () => {
    expect(parse("20260706T090000", "20260706T100000")).toMatchObject({ startsAt: "2026-07-06T07:00:00.000Z", endsAt: "2026-07-06T08:00:00.000Z" });
    expect(parse("20261025T023000", "20261025T040000")).toMatchObject({ startsAt: "2026-10-25T00:30:00.000Z", endsAt: "2026-10-25T03:00:00.000Z" });
    expect(parse("20261210T090000", "20261210T100000")).toMatchObject({ startsAt: "2026-12-10T08:00:00.000Z" });
  });
});

describe("the hour the clocks skip", () => {
  // On 29 March 2026 Berlin goes from 02:00 straight to 03:00 summer time at 01:00 UTC, so 02:00–03:00 never happens.
  const parse = (start: string, end: string) => parseCourseCalendar(calendar(
    ["BEGIN:VEVENT", "UID:gap", "SUMMARY:Lücke", `DTSTART:${start}`, `DTEND:${end}`, "END:VEVENT"].join("\r\n")))[0];

  it("shows a skipped wall time as the moment it names, as the countdown reckons it", () => {
    const event = parse("20260329T023000", "20260329T040000");
    expect(event).toMatchObject({ start: "2026-03-29T03:30:00.000Z", startsAt: "2026-03-29T01:30:00.000Z",
      end: "2026-03-29T04:00:00.000Z", endsAt: "2026-03-29T02:00:00.000Z" });
    expect(calendarEventTimeOnDay(event, "2026-03-29")).toBe("03:30–04:00");
    expect(calendarEventDateTimeOnDay(event, "2026-03-29")).toBe("2026-03-29T03:30");
  });
});
