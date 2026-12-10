"use client";

import { useBerlinNow } from "@/components/use-berlin-now";

/** The line marking the present moment across the grid of today, drawn by the browser's clock. */
export function DayGridNow({ day, fromHour, toHour }: { day: string; fromHour: number; toHour: number }) {
  const now = useBerlinNow();
  if (!now || now.slice(0, 10) !== day) return null;
  const minutes = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  const share = (minutes - fromHour * 60) / ((toHour - fromHour) * 60);
  if (share < 0 || share > 1) return null;
  return <div className="day-grid__now" style={{ "--day-grid-now": share } as React.CSSProperties} aria-hidden="true">
    <span>jetzt</span>
  </div>;
}
