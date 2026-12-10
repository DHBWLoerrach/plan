import { describe, expect, it } from "vitest";

import { courseAreaChoice } from "@/app/intern/course-area-choice";

const own = { id: "area-own", name: "Eigener Bereich", courseCount: 8 };
const other = { id: "area-other", name: "Anderer Bereich", courseCount: 14 };
const managed = [{ ...other, courseCount: 30 }, { ...own, courseCount: 20 }];

describe("courseAreaChoice", () => {
  it("offers the areas once the courses are many enough, with the saved one selected", () => {
    expect(courseAreaChoice([other, own], managed, "area-own", true)).toEqual({ areas: [other, own], selectedArea: own });
  });

  it("offers nothing for few courses and no saved area", () => {
    expect(courseAreaChoice([{ ...other, courseCount: 5 }, { ...own, courseCount: 2 }], managed, undefined, true))
      .toEqual({ areas: [], selectedArea: undefined });
  });

  it("keeps a saved area on a quiet day of the day page, even one without its courses", () => {
    const quiet = [{ ...other, courseCount: 14 }];
    expect(courseAreaChoice(quiet, managed, "area-own", true)).toEqual({
      areas: [quiet[0], { ...own, courseCount: 0 }],
      selectedArea: { ...own, courseCount: 0 },
    });
  });

  it("lets the overview drop a saved area it does not offer", () => {
    const few = [{ ...other, courseCount: 5 }, { ...own, courseCount: 2 }];
    expect(courseAreaChoice(few, few, "area-own", false)).toEqual({ areas: [], selectedArea: undefined });
  });

  it("ignores a saved area the account does not manage", () => {
    expect(courseAreaChoice([other], managed, "area-foreign", true)).toEqual({ areas: [], selectedArea: undefined });
  });
});
