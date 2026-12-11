import { describe, expect, it } from "vitest";

import { adjacentDay, courseWeekHref, dayPageHref, dayPickerSpan, requestedDay, requestedView, signInHref } from "@/app/intern/heute/day-address";

describe("day page addresses", () => {
  it("leaves out today and the list, the page's defaults", () => {
    expect(dayPageHref({ day: "2026-12-10", view: "list" }, "2026-12-10")).toBe("/intern/heute");
    expect(dayPageHref({ day: "2026-12-11", view: "list" }, "2026-12-10")).toBe("/intern/heute?datum=2026-12-11");
    expect(dayPageHref({ day: "2026-12-10", view: "grid" }, "2026-12-10")).toBe("/intern/heute?ansicht=raster");
    expect(dayPageHref({ day: "2026-12-11", view: "grid" }, "2026-12-10")).toBe("/intern/heute?datum=2026-12-11&ansicht=raster");
  });

  // A page that names its day may outlive it; its link to the day that was today still names that day after midnight.
  it("names every day, today too, for a page that names its own", () => {
    expect(dayPageHref({ day: "2026-12-10", view: "list" }, null)).toBe("/intern/heute?datum=2026-12-10");
    expect(dayPageHref({ day: "2026-12-10", view: "grid" }, null)).toBe("/intern/heute?datum=2026-12-10&ansicht=raster");
  });

  it("accepts only a single valid day", () => {
    expect(requestedDay("2026-12-11")).toBe("2026-12-11");
    expect(requestedDay("2027-02-30")).toBeNull();
    expect(requestedDay("")).toBeNull();
    expect(requestedDay(["2026-12-11", "2026-12-12"])).toBeNull();
  });

  it("accepts only days inside the range", () => {
    expect(requestedDay("1900-01-01")).toBe("1900-01-01");
    expect(requestedDay("2199-12-31")).toBe("2199-12-31");
    expect(requestedDay("1899-12-31")).toBeNull();
    expect(requestedDay("2200-01-01")).toBeNull();
    expect(requestedDay("9999-12-31")).toBeNull();
    expect(requestedDay("0000-01-01")).toBeNull();
  });

  it("reads anything but the grid as the list", () => {
    expect(requestedView("raster")).toBe("grid");
    expect(requestedView("liste")).toBe("list");
    expect(requestedView(null)).toBe("list");
    expect(requestedView(["raster", "raster"])).toBe("list");
  });

  it("has no day beyond either end of the range", () => {
    expect(adjacentDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(adjacentDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(adjacentDay("2199-12-31", 1)).toBeNull();
    expect(adjacentDay("1900-01-01", -1)).toBeNull();
  });

  it("carries a day and view through sign-in", () => {
    expect(signInHref("2026-10-01", "list")).toBe("/intern/anmelden?datum=2026-10-01");
    expect(signInHref("2026-10-01", "grid")).toBe("/intern/anmelden?datum=2026-10-01&ansicht=raster");
    expect(signInHref(null, "list")).toBe("/intern/anmelden");
  });
});

describe("dayPickerSpan", () => {
  // A month's weeks reach at most six days into the months around it.
  it("spans a month and the days its first and last week borrow", () => {
    expect(dayPickerSpan("2026-12")).toEqual({ from: "2026-11-25", to: "2027-01-06" });
    expect(dayPickerSpan("2028-02")).toEqual({ from: "2028-01-26", to: "2028-03-06" });
  });

  it("refuses what is no month, or a month outside the range", () => {
    for (const value of [null, "", "2026-13", "2026-00", "2026-1", "2026-12-01", 202612, "1899-12", "2200-01", "9999-12"]) {
      expect(dayPickerSpan(value)).toBeNull();
    }
  });

  it("ends at the ends of the range", () => {
    expect(dayPickerSpan("1900-01")).toEqual({ from: "1900-01-01", to: "1900-02-06" });
    expect(dayPickerSpan("2199-12")).toEqual({ from: "2199-11-25", to: "2199-12-31" });
  });
});

describe("courseWeekHref", () => {
  it("opens the week holding the day, the current one without a date", () => {
    expect(courseWeekHref("c1", "2026-12-10", "2026-12-10")).toBe("/intern/kurse/c1?kalender=woche");
    // An entry running from Sunday night into Monday is listed in the week it began.
    expect(courseWeekHref("c1", "2026-12-13", "2026-12-14")).toBe("/intern/kurse/c1?kalender=woche&datum=2026-12-13");
  });
});
