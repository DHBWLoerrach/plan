import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getActiveAccount: vi.fn(),
  redirect: vi.fn((target: string) => { throw new Error(`redirect:${target}`); }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/db", () => ({ sqlite: {} }));
vi.mock("@/lib/internal-auth", () => ({ getActiveAccount: mocks.getActiveAccount, managesAnyArea: vi.fn() }));

import { selectCourseAreaAction } from "@/app/intern/course-area";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActiveAccount.mockResolvedValue(null);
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
