import type { CourseAreaCount } from "./kurse/data";

const areaSelectionCourseThreshold = 12;

/**
 * The areas a page offers to choose from and the one it shows. The choice is offered once more than one area is shown
 * and the courses are many enough to want narrowing. The day page keeps a saved area of the account even on a day too
 * quiet for that, offering it next to the day's areas, so that paging through the days does not drop the filter.
 */
export function courseAreaChoice(shown: CourseAreaCount[], managed: CourseAreaCount[], savedAreaId: string | undefined, keepSaved: boolean) {
  const courseCount = shown.reduce((total, area) => total + area.courseCount, 0);
  const areas = shown.length > 1 && courseCount >= areaSelectionCourseThreshold ? shown : [];
  const selectedArea = areas.find((area) => area.id === savedAreaId);
  if (selectedArea || !keepSaved || !savedAreaId) return { areas, selectedArea };
  const saved = managed.find((area) => area.id === savedAreaId);
  if (!saved) return { areas, selectedArea: undefined };
  const savedOnDay = shown.find((area) => area.id === saved.id) ?? { ...saved, courseCount: 0 };
  return {
    areas: managed.flatMap((area) => area.id === saved.id ? [savedOnDay] : shown.filter((day) => day.id === area.id)),
    selectedArea: savedOnDay,
  };
}
