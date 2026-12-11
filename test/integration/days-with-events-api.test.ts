import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getActiveAccount: vi.fn(),
  managesAnyArea: vi.fn(),
  readCourseCalendar: Object.assign(vi.fn(), { keptFor: vi.fn() }),
  managedCourseAreaCounts: vi.fn(),
  studyPeriodsBetween: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ sqlite: {} }));
vi.mock("@/lib/internal-auth", () => ({
  getActiveAccount: mocks.getActiveAccount,
  managesAnyArea: mocks.managesAnyArea,
}));
vi.mock("@/lib/services/course-calendar-feed", () => ({ readCourseCalendar: mocks.readCourseCalendar }));
vi.mock("@/app/intern/kurse/data", () => ({
  managedCourseAreaCounts: mocks.managedCourseAreaCounts,
  studyPeriodsBetween: mocks.studyPeriodsBetween,
}));

import { GET } from "@/app/api/internal/days-with-events/route";

const request = (query: string) => new Request(`https://example.test/api/internal/days-with-events?${query}`);
const lecture = (day: string) =>
  ({ uid: day, title: "Analysis", start: `${day}T09:00:00.000Z`, end: `${day}T12:00:00.000Z`, location: "", description: "", allDay: false });

describe("days with events API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveAccount.mockResolvedValue({ id: "editor", systemAdmin: false });
    mocks.managesAnyArea.mockReturnValue(true);
    mocks.managedCourseAreaCounts.mockReturnValue([{ id: "area-technik", name: "Technik", courseCount: 2 }]);
    mocks.studyPeriodsBetween.mockReturnValue([
      { code: "TIF26A", studyStart: "2026-10-01", studyEnd: "2029-09-30" },
      { code: "TIF27A", studyStart: "2027-10-01", studyEnd: "2030-09-30" },
    ]);
    mocks.readCourseCalendar.mockImplementation(async (code: string) => code === "TIF26A"
      ? { kind: "available", events: [lecture("2026-11-30"), lecture("2026-12-03"), lecture("2027-01-07")] }
      : { kind: "not-found" });
    mocks.readCourseCalendar.keptFor.mockImplementation((answer: { kind: string }) => answer.kind === "available" ? 7 * 60 * 1_000 : 9 * 60 * 1_000);
  });

  it("returns the days of a month and the weeks around it on which an own course has entries", async () => {
    const response = await GET(request("monat=2026-12&bereich=area-technik"));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ days: ["2026-11-30", "2026-12-03"], incomplete: false,
      freshFor: 7 * 60 * 1_000 });
    expect(mocks.studyPeriodsBetween).toHaveBeenCalledWith({}, expect.objectContaining({ id: "editor" }), "2026-11-25", "2027-01-06", "area-technik");
  });

  it("reads all own areas without an area, and says when a feed could not be read", async () => {
    mocks.readCourseCalendar.mockResolvedValueOnce({ kind: "unavailable" });
    mocks.readCourseCalendar.keptFor.mockReturnValueOnce(60 * 1_000);
    const response = await GET(request("monat=2026-12"));

    await expect(response.json()).resolves.toEqual({ days: [], incomplete: true, freshFor: 60 * 1_000 });
    expect(mocks.studyPeriodsBetween).toHaveBeenCalledWith({}, expect.anything(), "2026-11-25", "2027-01-06", undefined);
  });

  it("keeps marks without any course to read as long as the feeds are kept", async () => {
    mocks.studyPeriodsBetween.mockReturnValueOnce([]);
    await expect((await GET(request("monat=2026-12"))).json()).resolves.toEqual({ days: [], incomplete: false, freshFor: 10 * 60 * 1_000 });
  });

  it("refuses missing sessions, accounts without an area, months that are none and areas not the account's", async () => {
    mocks.getActiveAccount.mockResolvedValueOnce(null);
    expect((await GET(request("monat=2026-12"))).status).toBe(401);
    mocks.managesAnyArea.mockReturnValueOnce(false);
    expect((await GET(request("monat=2026-12"))).status).toBe(403);
    expect((await GET(request("monat=2026-13"))).status).toBe(400);
    expect((await GET(request("monat=2026-12&bereich=area-wirtschaft"))).status).toBe(400);
    expect(mocks.readCourseCalendar).not.toHaveBeenCalled();
  });
});
