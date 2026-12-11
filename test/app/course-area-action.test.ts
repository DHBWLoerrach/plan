import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getActiveAccount: vi.fn(),
  managesAnyArea: vi.fn(),
  managedCourseAreaCounts: vi.fn(),
  cookieSet: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((target: string) => { throw new Error(`redirect:${target}`); }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ set: mocks.cookieSet })) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/db", () => ({ sqlite: {} }));
vi.mock("@/lib/internal-auth", () => ({ getActiveAccount: mocks.getActiveAccount, managesAnyArea: mocks.managesAnyArea }));
vi.mock("@/app/intern/kurse/data", () => ({ managedCourseAreaCounts: mocks.managedCourseAreaCounts }));

import { selectCourseAreaAction } from "@/app/intern/course-area";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActiveAccount.mockResolvedValue(null);
  mocks.managesAnyArea.mockReturnValue(true);
  mocks.managedCourseAreaCounts.mockReturnValue([]);
});

describe("selectCourseAreaAction without a session", () => {
  it("returns to the day and view the page showed once signed in again", async () => {
    await expect(selectCourseAreaAction("today", form({ areaId: "area-own", datum: "2026-10-01" })))
      .rejects.toThrow(/^redirect:\/intern\/anmelden\?datum=2026-10-01$/u);
    await expect(selectCourseAreaAction("today", form({ areaId: "area-own", datum: "2026-10-01", ansicht: "raster" })))
      .rejects.toThrow(/^redirect:\/intern\/anmelden\?datum=2026-10-01&ansicht=raster$/u);
  });

  it("carries no date that is none, and none from the overview", async () => {
    await expect(selectCourseAreaAction("today", form({ areaId: "area-own", datum: "2026-10-32" })))
      .rejects.toThrow(/^redirect:\/intern\/anmelden$/u);
    await expect(selectCourseAreaAction("overview", form({ areaId: "area-own", datum: "2026-10-01" })))
      .rejects.toThrow(/^redirect:\/intern\/anmelden$/u);
  });
});

describe("selectCourseAreaAction with an active session", () => {
  const account = { id: "area-editor", email: "editor@test.invalid", role: "AREA_EDITOR", systemAdmin: false, areaIds: ["area-own"] };

  beforeEach(() => {
    mocks.getActiveAccount.mockResolvedValue(account);
    mocks.managedCourseAreaCounts.mockReturnValue([{ id: "area-own", name: "Eigener Bereich", courseCount: 12 }]);
  });

  it("revalidates the route and returns an error when a scripted selection picks a revoked area", async () => {
    const overviewResult = await selectCourseAreaAction("overview", form({ areaId: "area-revoked", stay: "1" }));
    expect(overviewResult).toEqual({ error: "Dieser Bereich steht Ihnen nicht mehr zur Verfügung." });
    expect(mocks.cookieSet).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/intern");
    expect(mocks.redirect).not.toHaveBeenCalled();

    const todayResult = await selectCourseAreaAction("today", form({ areaId: "area-revoked", stay: "1" }));
    expect(todayResult).toEqual({ error: "Dieser Bereich steht Ihnen nicht mehr zur Verfügung." });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/intern/heute");
  });

  it("saves an allowed scripted selection in place without redirecting or revalidating", async () => {
    const result = await selectCourseAreaAction("overview", form({ areaId: "area-own", stay: "1" }));
    expect(result).toBeUndefined();
    expect(mocks.cookieSet).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("still redirects a plain form POST without scripting when an area was revoked", async () => {
    await expect(selectCourseAreaAction("overview", form({ areaId: "area-revoked" })))
      .rejects.toThrow(/^redirect:\/intern$/u);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });
});
