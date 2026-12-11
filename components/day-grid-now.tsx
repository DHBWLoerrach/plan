"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useBerlinNow } from "@/components/use-berlin-now";

/* When the grids were last asked to be built anew. Shared, as every grid of the page draws a line of its own and one
   refresh serves them all. Asked again a minute later at the soonest where the hours still end before the present:
   the server's clock may lag the browser's, and then fit the hours to a moment before their end. The minute is
   counted by a timer, which runs on time elapsed: a system clock set back does not stretch it. */
let resting = false;
const refreshInterval = 60_000;

/**
 * The line marking the present moment across the grid of today, drawn by the browser's clock. The server fits the
 * hours of the grid to the entries and the hour it rendered in; once the clock runs past their end, it is asked for
 * them anew, so that the line moves on rather than disappear from a page left open.
 */
export function DayGridNow({ day, fromHour, toHour }: { day: string; fromHour: number; toHour: number }) {
  const now = useBerlinNow();
  const router = useRouter();
  const minutes = now ? Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16)) : 0;
  const pastEnd = now !== null && now.slice(0, 10) === day && minutes > toHour * 60;
  useEffect(() => {
    if (!pastEnd || resting) return;
    resting = true;
    setTimeout(() => { resting = false; }, refreshInterval);
    router.refresh();
  }, [pastEnd, now, router]);
  if (!now || now.slice(0, 10) !== day) return null;
  const share = (minutes - fromHour * 60) / ((toHour - fromHour) * 60);
  if (share < 0 || share > 1) return null;
  return <div className="day-grid__now" style={{ "--day-grid-now": share } as React.CSSProperties} aria-hidden="true">
    <span>jetzt</span>
  </div>;
}
