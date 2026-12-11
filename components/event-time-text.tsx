import { laterEndSeparator } from "@/lib/domain/course-calendar";

/**
 * The time of a calendar entry as `calendarEventTimeOnDay` writes it. One ending on a later day wraps, where it must,
 * after its dash, and its end day and time move to the next line together as a block; only where even they do not fit
 * on one line do they wrap between day and time.
 */
export function EventTimeText({ text }: { text: string }) {
  const at = text.indexOf(laterEndSeparator);
  if (at < 0) return text;
  const end = at + laterEndSeparator.length;
  return <>{text.slice(0, end)}<span className="event-time__end">{text.slice(end)}</span></>;
}
