"use client";

import { useSyncExternalStore } from "react";

import { berlinWallMinute } from "@/lib/domain/calendar-day";

function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, 20_000);
  return () => clearInterval(timer);
}

const readClock = () => berlinWallMinute();

/**
 * The Berlin wall time to the minute (`YYYY-MM-DD HH:MM`), read by the browser and moving on by itself. On the server
 * and during hydration it is `serverNow`: the time the page was rendered at, or `null` where a stale moment would
 * mislead. Right after hydration the browser's clock takes over.
 */
export function useBerlinNow(serverNow: string | null = null): string | null {
  return useSyncExternalStore(subscribe, readClock, () => serverNow);
}
