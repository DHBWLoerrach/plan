import { describe, expect, it } from "vitest";

import { adjacentDay, dayPageHref, requestedDay, requestedView, signInHref } from "@/app/intern/heute/day-address";

describe("day page addresses", () => {
  it("leaves out today and the list, the page's defaults", () => {
    expect(dayPageHref({ day: "2026-12-10", view: "list" }, "2026-12-10")).toBe("/intern/heute");
    expect(dayPageHref({ day: "2026-12-11", view: "list" }, "2026-12-10")).toBe("/intern/heute?datum=2026-12-11");
    expect(dayPageHref({ day: "2026-12-10", view: "grid" }, "2026-12-10")).toBe("/intern/heute?ansicht=raster");
    expect(dayPageHref({ day: "2026-12-11", view: "grid" }, "2026-12-10")).toBe("/intern/heute?datum=2026-12-11&ansicht=raster");
  });

  it("accepts only a single valid day", () => {
    expect(requestedDay("2026-12-11")).toBe("2026-12-11");
    expect(requestedDay("2027-02-30")).toBeNull();
    expect(requestedDay("")).toBeNull();
    expect(requestedDay(["2026-12-11", "2026-12-12"])).toBeNull();
  });

  it("reads anything but the grid as the list", () => {
    expect(requestedView("raster")).toBe("grid");
    expect(requestedView("liste")).toBe("list");
    expect(requestedView(null)).toBe("list");
    expect(requestedView(["raster", "raster"])).toBe("list");
  });

  it("has no day beyond either end of the date format", () => {
    expect(adjacentDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(adjacentDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(adjacentDay("9999-12-31", 1)).toBeNull();
    expect(adjacentDay("0000-01-01", -1)).toBeNull();
  });

  it("carries a day and view through sign-in", () => {
    expect(signInHref("2026-10-01", "list")).toBe("/intern/anmelden?datum=2026-10-01");
    expect(signInHref("2026-10-01", "grid")).toBe("/intern/anmelden?datum=2026-10-01&ansicht=raster");
    expect(signInHref(null, "list")).toBe("/intern/anmelden");
  });
});
