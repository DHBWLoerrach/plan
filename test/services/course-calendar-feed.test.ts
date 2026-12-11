import { afterEach, describe, expect, it, vi } from "vitest";

import { createCourseCalendarReader } from "@/lib/services/course-calendar-feed";

const ics = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:one\r\nSUMMARY:Analysis\r\nDTSTART:20260513T070000Z\r\nDTEND:20260513T101500Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

function reader(fetcher: typeof fetch, now = () => 1_000, maxCachedCourses?: number) {
  return createCourseCalendarReader({
    fetcher,
    now,
    maxCachedCourses,
    urlForCourse: (courseCode) => `https://calendar.test/${courseCode}.ics`,
  });
}

describe("course calendar feed", () => {
  afterEach(() => vi.unstubAllEnvs());

  /* A configured address without its placeholder does not turn into a working one on the next attempt. It is refused
     where it is read, so that it cannot arrive as one more calendar that is „zurzeit nicht erreichbar“. */
  it("refuses a configured address that does not carry the placeholder exactly once", () => {
    vi.stubEnv("DHBW_CALENDAR_URL_TEMPLATE", "https://calendar.test/kalender.ics");
    expect(() => createCourseCalendarReader()).toThrow(/\{course\}/u);

    vi.stubEnv("DHBW_CALENDAR_URL_TEMPLATE", "https://calendar.test/{course}/{course}.ics");
    expect(() => createCourseCalendarReader()).toThrow(/\{course\}/u);
  });

  /* Next.js bundles pages and route handlers apart, each evaluating the module on its own; the day page and the marks
     of its day picker must still read through one cache. */
  it("shares one reader across separately loaded copies of the module", async () => {
    const shared = globalThis as { dhbwCourseCalendarReader?: unknown };
    delete shared.dhbwCourseCalendarReader;
    try {
      vi.resetModules();
      const first = (await import("@/lib/services/course-calendar-feed")).readCourseCalendar;
      vi.resetModules();
      const second = (await import("@/lib/services/course-calendar-feed")).readCourseCalendar;
      expect(second).toBe(first);
    } finally {
      delete shared.dhbwCourseCalendarReader;
    }
  });

  it("reads the course code into the configured address", async () => {
    vi.stubEnv("DHBW_CALENDAR_URL_TEMPLATE", "https://calendar.test/kal-{course}.ics");
    const fetcher = vi.fn<typeof fetch>(async () => new Response(ics, { headers: { "content-type": "text/calendar" } }));

    await createCourseCalendarReader({ fetcher })("TIF25A");

    expect(fetcher).toHaveBeenCalledWith("https://calendar.test/kal-tif25a.ics", expect.anything());
  });

  it("reads, validates and caches one DHBW feed per course for ten minutes", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher);

    const first = await read("TIF25A");
    const second = await read("tif25a");

    expect(first).toEqual({ kind: "available", events: [expect.objectContaining({ title: "Analysis" })] });
    expect(second).toEqual(first);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith("https://calendar.test/tif25a.ics", expect.objectContaining({ cache: "no-store" }));
  });

  it("deduplicates concurrent requests and keeps an unreachable calendar for one minute", async () => {
    let time = 1_000;
    let resolve!: (response: Response) => void;
    const firstResponse = new Promise<Response>((done) => { resolve = done; });
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => firstResponse)
      .mockResolvedValueOnce(new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher, () => time);

    const first = read("TIF25A");
    const concurrent = read("TIF25A");
    /* The minute runs from the answer: a request that took its whole timeout must not arrive already expired. */
    time += 20_000;
    resolve(new Response("nicht erreichbar", { status: 503 }));

    await expect(first).resolves.toEqual({ kind: "unavailable" });
    await expect(concurrent).resolves.toEqual({ kind: "unavailable" });
    time += 59_999;
    await expect(read("TIF25A")).resolves.toEqual({ kind: "unavailable" });
    expect(fetcher).toHaveBeenCalledOnce();

    time += 1;
    await expect(read("TIF25A")).resolves.toEqual({ kind: "available", events: expect.any(Array) });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("says how much longer it keeps the entry an answer came from", async () => {
    let time = 1_000;
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(ics, { headers: { "content-type": "text/calendar" } }))
      .mockResolvedValueOnce(new Response("nicht erreichbar", { status: 503 }))
      .mockResolvedValueOnce(new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher, () => time);

    const first = await read("TIF25A");
    time += 4 * 60 * 1_000;
    expect(read.keptFor(first)).toBe(6 * 60 * 1_000);
    expect(read.keptFor(await read("TIF25B"))).toBe(60 * 1_000);
    // Renewed while the first answer is still in use, the new entry's time is not the old answer's.
    time += 6 * 60 * 1_000;
    const renewed = await read("TIF25A");
    expect(read.keptFor(renewed)).toBe(10 * 60 * 1_000);
    expect(read.keptFor(first)).toBe(0);
    // An answer for a code no feed is asked for stays the same for as long as any answer is kept.
    expect(read.keptFor(await read("kein kurs"))).toBe(10 * 60 * 1_000);
  });

  // Four course codes, one more than the cache of these tests holds.
  const codes = ["abc01a", "abc02a", "abc03a", "abc04a"];

  it("keeps the time of answers pushed out of the full cache, so that reading more courses than it holds is no reason to read them again", async () => {
    let time = 1_000;
    const fetcher = vi.fn<typeof fetch>(async () => new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher, () => time, 3);
    const answers = [];
    for (const code of codes) {
      answers.push(await read(code));
      time += 1_000;
    }
    expect(answers.map((answer) => read.keptFor(answer))).toEqual([596_000, 597_000, 598_000, 599_000]);
  });

  it("does not keep an answer once a newer read of its course has replaced it, even after the newer one has left the cache", async () => {
    let fail!: () => void;
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise<Response>((_, reject) => { fail = () => reject(new Error("timeout")); }))
      .mockImplementation(async () => new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher, undefined, 3);
    const pending = read(codes[0]);
    for (const code of codes.slice(1)) await read(code);
    const renewed = await read(codes[0]);
    expect(read.keptFor(renewed)).toBe(10 * 60 * 1_000);
    // The newer read is pushed out in turn before the older one fails.
    for (const code of codes.slice(1)) await read(code);
    fail();
    expect(read.keptFor(await pending)).toBe(0);
    expect(read.keptFor(renewed)).toBe(10 * 60 * 1_000);
  });

  it("holds three hundred courses by default", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher);
    const many = Array.from({ length: 300 }, (_, index) => `abc${String(index % 100).padStart(2, "0")}${"abc"[Math.floor(index / 100)]}`);
    for (const code of many) await read(code);
    for (const code of many) await read(code);
    expect(fetcher).toHaveBeenCalledTimes(300);
    await read("abc00d");
    await read(many[0]);
    expect(fetcher).toHaveBeenCalledTimes(302);
  });

  it("keeps a missing calendar as long as a found one", async () => {
    let time = 1_000;
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response(ics, { headers: { "content-type": "text/calendar" } }));
    const read = reader(fetcher, () => time);

    await expect(read("TIF25A")).resolves.toEqual({ kind: "not-found" });
    time += 10 * 60 * 1_000 - 1;
    await expect(read("TIF25A")).resolves.toEqual({ kind: "not-found" });
    expect(fetcher).toHaveBeenCalledOnce();

    time += 1;
    await expect(read("TIF25A")).resolves.toEqual({ kind: "available", events: expect.any(Array) });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not request unsupported course codes or accept an HTML error page as a calendar", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response("<html>nicht gefunden</html>", { headers: { "content-type": "text/html" } }));
    const read = reader(fetcher);

    await expect(read("TIF 25 A")).resolves.toEqual({ kind: "not-found" });
    expect(fetcher).not.toHaveBeenCalled();
    await expect(read("TIF25A")).resolves.toEqual({ kind: "not-found" });
  });

  it("refuses calendar files larger than five megabytes", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response("x", {
      headers: { "content-type": "text/calendar", "content-length": String(5 * 1024 * 1024 + 1) },
    }));

    await expect(reader(fetcher)("TIF25A")).resolves.toEqual({ kind: "unavailable" });
  });
});
