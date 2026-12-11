import "server-only";

import { parseCourseCalendar, type CalendarEvent } from "@/lib/domain/course-calendar";

export type CourseCalendarReadResult =
  | { kind: "available"; events: CalendarEvent[] }
  | { kind: "not-found" }
  | { kind: "unavailable" };

type ReaderOptions = {
  fetcher?: typeof fetch;
  maxCachedCourses?: number;
  now?: () => number;
  urlForCourse?: (courseCode: string) => string;
};

const courseCodePattern = /^[a-z]{3,6}\d{2}[a-z]?(?:-[a-z]{1,20})?$/u;
/* How long an answer is kept. A missing calendar stays missing as long as a found one stays current, so it is kept
   just as long. An unreachable one is kept briefly: long enough that a page reading many courses at once does not
   send the calendar system a request per course and view while it is down, short enough to notice its return soon. */
const cacheTtl = 10 * 60 * 1_000;
const unavailableTtl = 60 * 1_000;
const maxCalendarBytes = 5 * 1024 * 1024;
/* Enough for every course studying in a month around the one shown, across all areas: a page reading more courses
   than the cache holds pushes out each feed before it is asked for again, and so reads every one anew each time. */
const defaultMaxCachedCourses = 300;
const defaultUrlTemplate = "https://webmail.dhbw-loerrach.de/owa/calendar/kal-{course}@dhbw-loerrach.de/Kalender/calendar.ics";

/**
 * The configured address, read and checked once. A template without its placeholder — or with more than one — is a
 * misconfiguration that no request will ever get past, so it is rejected where the reader is built rather than inside
 * the request: there its error would have been caught along with a refused connection and reached the reading account
 * as „zurzeit nicht erreichbar“, the one sentence that says it will pass by itself.
 */
function configuredUrlForCourse(): (courseCode: string) => string {
  const template = process.env.DHBW_CALENDAR_URL_TEMPLATE ?? defaultUrlTemplate;
  if (template.split("{course}").length !== 2) {
    throw new Error("DHBW_CALENDAR_URL_TEMPLATE muss den Platzhalter {course} genau einmal enthalten.");
  }
  return (courseCode) => template.replace("{course}", encodeURIComponent(courseCode));
}

async function limitedText(response: Response): Promise<string | null> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxCalendarBytes) return null;
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxCalendarBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * A bounded process-local cache mirrors the single-container deployment and deduplicates concurrent upstream reads.
 * Every answer is kept, not only a found calendar: a course without one or an unreachable system would otherwise be
 * asked again on every view of every page that reads it.
 */
export function createCourseCalendarReader(options: ReaderOptions = {}) {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const urlForCourse = options.urlForCourse ?? configuredUrlForCourse();
  const maxCachedCourses = options.maxCachedCourses ?? defaultMaxCachedCourses;
  type Entry = { code: string; read: number; expiresAt: number; promise: Promise<CourseCalendarReadResult> };
  const cache = new Map<string, Entry>();
  /* The newest read of each course, numbered, so that an answer replaced by a newer read stays replaced even once the
     newer one has left the cache. Kept apart from the cache and not pushed out with it; it holds one number per
     course read, and the courses read are those of the database. */
  let reads = 0;
  const newestRead = new Map<string, number>();
  // The entry each answer came from, which can be replaced in the cache while the answer is still being used.
  const entryOfAnswer = new WeakMap<CourseCalendarReadResult, Entry>();

  async function fetchCalendar(normalizedCode: string): Promise<CourseCalendarReadResult> {
    try {
      const response = await fetcher(urlForCourse(normalizedCode), {
        cache: "no-store",
        headers: { accept: "text/calendar" },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 404) return { kind: "not-found" };
      if (!response.ok) return { kind: "unavailable" };
      if (!response.headers.get("content-type")?.toLocaleLowerCase("en-US").includes("text/calendar")) {
        return { kind: "not-found" };
      }
      const text = await limitedText(response);
      return text === null ? { kind: "unavailable" } : { kind: "available", events: parseCourseCalendar(text) };
    } catch {
      return { kind: "unavailable" };
    }
  }

  function read(courseCode: string): Promise<CourseCalendarReadResult> {
    const normalizedCode = courseCode.trim().toLocaleLowerCase("de-DE");
    if (!courseCodePattern.test(normalizedCode)) return Promise.resolve({ kind: "not-found" });

    const cached = cache.get(normalizedCode);
    if (cached && cached.expiresAt > now()) return cached.promise;
    if (cached) cache.delete(normalizedCode);

    const entry: Entry = { code: normalizedCode, read: ++reads, expiresAt: now() + cacheTtl, promise: Promise.resolve({ kind: "unavailable" }) };
    newestRead.set(normalizedCode, entry.read);
    entry.promise = fetchCalendar(normalizedCode).then((result) => {
      // Counted from the answer rather than the request, so a read that ran into its timeout is not already expired.
      if (result.kind === "unavailable") entry.expiresAt = now() + unavailableTtl;
      entryOfAnswer.set(result, entry);
      return result;
    });
    cache.set(normalizedCode, entry);
    if (cache.size > maxCachedCourses) cache.delete(cache.keys().next().value!);
    return entry.promise;
  }

  /**
   * How many milliseconds longer an answer counts as current, so that what is built from it can be kept no longer:
   * until its entry expires, and not at all once a newer read of its course has replaced it. An entry merely pushed
   * out of the full cache keeps its time. Its answer is no older than one still held, and counting it out would make
   * every answer of a page reading more courses than the cache holds come with no time left, though nothing newer
   * exists. An answer the cache never held, for a code no feed is asked for, does not change.
   */
  function keptFor(answer: CourseCalendarReadResult): number {
    const entry = entryOfAnswer.get(answer);
    if (!entry) return cacheTtl;
    if (newestRead.get(entry.code) !== entry.read) return 0;
    return Math.max(entry.expiresAt - now(), 0);
  }

  return Object.assign(read, { keptFor });
}

/* One reader for the whole process. Next.js bundles the pages and the route handlers apart, and each bundle would
   otherwise evaluate this module, and so build a cache, of its own: the day page and the marks of its day picker would
   then read the same feed at different times, and what freshFor says of the one would not hold for the other. Unlike
   the database, the reader is shared in production too. */
const globalReader = globalThis as typeof globalThis & { dhbwCourseCalendarReader?: ReturnType<typeof createCourseCalendarReader> };
export const readCourseCalendar = globalReader.dhbwCourseCalendarReader ??= createCourseCalendarReader();
