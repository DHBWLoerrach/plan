"use client";

import { useShortcut } from "@ui-sdk/react/shortcuts";
import Link from "next/link";
import { useRouter } from "next/navigation";

// A step is missing only where the date format ends, at 0000-01-01 and 9999-12-31.
type DayNavigationProps = { previousHref: string | null; todayHref: string; nextHref: string | null };

// The arrows would otherwise also move through the options of a focused select, such as the area selector.
function inFormControl(): boolean {
  return !!document.activeElement?.closest("input, select, textarea, [contenteditable]");
}

/* Arrows rather than letters: single character keys acting on the whole page fail WCAG 2.1.4, and speech input can
   set them off. The hint shows the arrow itself, since the formatted hint would spell it out in English. */
function DayStep({ href, keys, label }: { href: string; keys: "ArrowLeft" | "ArrowRight"; label: string }) {
  const router = useRouter();
  useShortcut(keys, () => router.push(href), { description: label, when: () => !inFormControl() });
  const back = keys === "ArrowLeft";
  return <Link href={href} aria-keyshortcuts={keys}>
    {back ? <kbd aria-hidden="true">←</kbd> : null}
    {label}
    {back ? null : <kbd aria-hidden="true">→</kbd>}
  </Link>;
}

export function DayNavigation({ previousHref, todayHref, nextHref }: DayNavigationProps) {
  return <nav className="day-navigation" aria-label="Tage blättern">
    {previousHref ? <DayStep href={previousHref} keys="ArrowLeft" label="Vorheriger Tag" /> : null}
    <Link href={todayHref}>Heute</Link>
    {nextHref ? <DayStep href={nextHref} keys="ArrowRight" label="Nächster Tag" /> : null}
  </nav>;
}
