import { describe, expect, it } from "vitest";

import { adjacentDay, dayPageHref, requestedDay, signInHref } from "@/app/intern/heute/day-address";

describe("day page addresses", () => {
  it("gives today the address without a date", () => {
    expect(dayPageHref("2026-12-10", "2026-12-10")).toBe("/intern/heute");
    expect(dayPageHref("2026-12-11", "2026-12-10")).toBe("/intern/heute?datum=2026-12-11");
  });

  it("accepts only a single valid day", () => {
    expect(requestedDay("2026-12-11")).toBe("2026-12-11");
    expect(requestedDay("2027-02-30")).toBeNull();
    expect(requestedDay("")).toBeNull();
    expect(requestedDay(["2026-12-11", "2026-12-12"])).toBeNull();
  });

  it("has no day beyond either end of the date format", () => {
    expect(adjacentDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(adjacentDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(adjacentDay("9999-12-31", 1)).toBeNull();
    expect(adjacentDay("0000-01-01", -1)).toBeNull();
  });

  it("carries a day through sign-in", () => {
    expect(signInHref("2026-10-01")).toBe("/intern/anmelden?datum=2026-10-01");
    expect(signInHref(null)).toBe("/intern/anmelden");
  });
});
