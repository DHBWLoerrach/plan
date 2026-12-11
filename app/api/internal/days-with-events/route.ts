import { dayPickerSpan } from "@/app/intern/heute/day-address";
import { managedCourseAreaCounts, studyPeriodsBetween } from "@/app/intern/kurse/data";
import { sqlite } from "@/lib/db";
import { daysWithCourseEvents } from "@/lib/domain/course-calendar";
import { getActiveAccount, managesAnyArea } from "@/lib/internal-auth";
import { readCourseCalendar } from "@/lib/services/course-calendar-feed";

const privateHeaders = { "cache-control": "private, no-store" };
/* Marks without any course to read stay as they are until the courses change, which this cannot tell; they are asked
   for again after as long as the feeds are kept. */
const maxFreshFor = 10 * 60 * 1_000;

/**
 * The days around one month (`?monat=JJJJ-MM`) on which the day page would show calendar entries, for the marks of
 * the day picker: in the area the day page is narrowed to (`bereich`), or in all of the account's. The area is passed
 * rather than read from its cookie, which belongs to the pages under /intern and does not reach here. The feeds come
 * from the same cache as the day page's, so the marks add no upstream reads while it holds. `incomplete` says that a
 * feed could not be read, so that days may lack their mark. `freshFor` says in milliseconds how much longer the feeds
 * the marks were built from stay in that cache: the picker keeps the marks just as long, so that they never lag behind
 * the day page by more than the cache does.
 */
export async function GET(request: Request): Promise<Response> {
  const account = await getActiveAccount();
  if (!account) return Response.json({ error: "unauthorized" }, { status: 401, headers: privateHeaders });
  if (!managesAnyArea(account)) return Response.json({ error: "forbidden" }, { status: 403, headers: privateHeaders });
  const searchParams = new URL(request.url).searchParams;
  const span = dayPickerSpan(searchParams.get("monat"));
  if (!span) return Response.json({ error: "invalid_month" }, { status: 400, headers: privateHeaders });
  const areaId = searchParams.get("bereich") || undefined;
  if (areaId && !managedCourseAreaCounts(sqlite, account).some((area) => area.id === areaId)) {
    return Response.json({ error: "invalid_area" }, { status: 400, headers: privateHeaders });
  }

  const periods = studyPeriodsBetween(sqlite, account, span.from, span.to, areaId);
  const results = await Promise.all(periods.map(async (period) => ({ period, result: await readCourseCalendar(period.code) })));
  const courses = results.flatMap(({ period, result }) => result.kind === "available" ? [{ ...period, events: result.events }] : []);
  return Response.json({
    days: daysWithCourseEvents(courses, span.from, span.to),
    incomplete: results.some(({ result }) => result.kind === "unavailable"),
    // Of the answers used here, not of what the cache holds now: a feed may have been renewed while another was read.
    freshFor: Math.min(maxFreshFor, ...results.map(({ result }) => readCourseCalendar.keptFor(result))),
  }, { headers: privateHeaders });
}
