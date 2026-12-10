import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { sqlite } from "@/lib/db";
import { berlinCalendarDay } from "@/lib/domain/calendar-day";
import { getActiveAccount, managesAnyArea, type ActiveAccount } from "@/lib/internal-auth";

import { courseAreaChoice } from "./course-area-choice";
import { dayPageHref, requestedDay, signInHref } from "./heute/day-address";
import { managedCourseAreaCounts } from "./kurse/data";

type CourseAreaView = "overview" | "today";

function courseAreaCookieName(view: CourseAreaView, accountId: string): string {
  return `${view}-area-${Buffer.from(accountId).toString("base64url")}`;
}

export async function readCourseAreaSelection(account: ActiveAccount, view: CourseAreaView, day: string) {
  const savedAreaId = (await cookies()).get(courseAreaCookieName(view, account.id))?.value;
  const managed = managedCourseAreaCounts(sqlite, account);
  const shown = view === "today" ? managedCourseAreaCounts(sqlite, account, day) : managed;
  return courseAreaChoice(shown, managed, savedAreaId, view === "today");
}

export async function selectCourseAreaAction(view: CourseAreaView, formData: FormData) {
  "use server";

  const askedDay = view === "today" ? requestedDay(formData.get("datum")) : null;
  const account = await getActiveAccount();
  // A session that ran out while the page stood open still returns to the day the page showed.
  if (!account) redirect(signInHref(askedDay));
  if (view !== "overview" && view !== "today") redirect("/intern");

  const areaId = formData.get("areaId");
  const today = berlinCalendarDay();
  // The day page offers the areas of the day it shows, and the selection returns to that day.
  const day = askedDay ?? today;
  // Any area of the account may be chosen: the day page offers a saved one even on a day too quiet for the selection.
  if (managesAnyArea(account) && typeof areaId === "string" &&
    ((view === "today" && areaId === "") || managedCourseAreaCounts(sqlite, account).some((area) => area.id === areaId))) {
    (await cookies()).set(courseAreaCookieName(view, account.id), areaId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/intern",
      maxAge: areaId ? 365 * 24 * 60 * 60 : 0,
    });
  }

  redirect(view === "today" ? dayPageHref(day, today) : "/intern");
}
