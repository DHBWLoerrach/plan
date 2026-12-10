"use client";

import { useSyncExternalStore } from "react";

const berlinClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** The current Berlin wall time as `YYYY-MM-DD HH:MM`: a string, so that the snapshot stays equal within a minute. */
function berlinNow(): string {
  const parts = Object.fromEntries(berlinClock.formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, 20_000);
  return () => clearInterval(timer);
}

/**
 * The line marking the present moment across the grid of today. It is drawn by the browser alone and moves on by
 * itself: a server render would be stale while the page stays open, and would not match the clock at hydration.
 */
export function DayGridNow({ day, fromHour, toHour }: { day: string; fromHour: number; toHour: number }) {
  const now = useSyncExternalStore(subscribe, berlinNow, () => null);
  if (!now || now.slice(0, 10) !== day) return null;
  const minutes = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  const share = (minutes - fromHour * 60) / ((toHour - fromHour) * 60);
  if (share < 0 || share > 1) return null;
  return <div className="day-grid__now" style={{ "--day-grid-now": share } as React.CSSProperties} aria-hidden="true">
    <span>jetzt</span>
  </div>;
}
