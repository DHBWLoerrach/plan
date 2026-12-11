"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { CalendarLocation } from "@/components/calendar-location";
import { EventTimeText } from "@/components/event-time-text";
import { berlinCalendarDay } from "@/lib/domain/calendar-day";
import { minutesFromNowPhrase, runningAndNext } from "@/lib/domain/course-calendar";

export type NowBoardEntry = {
  key: string;
  courseCode: string;
  courseHref: string;
  title: string;
  location: string;
  /** Berlin wall time, for the day an entry starts on. */
  start: string;
  /** The real moments, which decide what runs. */
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  /** As the day page writes it: „bis 02:00“ for an entry running in from the night before. */
  time: string;
  dateTime: string;
};

function BoardEntry({ entry, when }: { entry: NowBoardEntry; when: string }) {
  return <li className="now-board__entry" data-entry={entry.key}>
    <time className="now-board__time" dateTime={entry.dateTime}><EventTimeText text={entry.time} /></time>
    <div>
      <p className="now-board__title">
        <Link className="now-board__course" href={entry.courseHref}>{entry.courseCode}</Link> {entry.title}
      </p>
      {entry.location ? <p className="now-board__detail"><CalendarLocation value={entry.location} linkClassName="text-link" /></p> : null}
      <p className="now-board__when">{when}</p>
    </div>
  </li>;
}

/**
 * The clock of the board: the time it was served at while the page hydrates, then the browser's. It moves on at every
 * full minute, which is also when a Berlin day begins, and at every moment a phrase of time left or ahead changes,
 * which for an entry starting at 11:00:10 is 10:59:10, 10:58:10 and so on, down to the start itself. Each step reads
 * the clock afresh and waits a minute at most, so a clock set back or forward is followed within that minute.
 */
function createBoardClock(entries: NowBoardEntry[]) {
  const moments = entries.flatMap((entry) => [Date.parse(entry.startsAt), Date.parse(entry.endsAt)]);
  let now: number | null = null;
  return {
    getSnapshot: () => now ??= Date.now(),
    subscribe(onChange: () => void) {
      let timer: ReturnType<typeof setTimeout>;
      const schedule = () => {
        const current = Date.now();
        const nextMinute = (Math.floor(current / 60_000) + 1) * 60_000;
        const changes = moments.filter((moment) => moment > current).map((moment) => current + ((moment - current) % 60_000 || 60_000));
        timer = setTimeout(() => {
          now = Date.now();
          onChange();
          schedule();
        }, Math.min(nextMinute, ...changes) - current);
      };
      schedule();
      return () => clearTimeout(timer);
    },
  };
}

function useBoardClock(serverNow: number, entries: NowBoardEntry[]): number {
  const clock = useMemo(() => createBoardClock(entries), [entries]);
  return useSyncExternalStore(clock.subscribe, clock.getSnapshot, () => serverNow);
}

/**
 * Where focus was within the board, so that it follows an entry from „Als Nächstes“ to „Läuft gerade“: React renders
 * the entry anew in the other list and the focused link would go with the old one. An entry that has left the board
 * hands focus to the heading of the list it was in. Where that is gone too, as when the day ends or a clock set back
 * brings the lists back in place of the note that it had ended, focus goes to the one element the board marks as
 * fallback in each of its states.
 */
function useFocusFollowsEntry(board: React.RefObject<HTMLDivElement | null>) {
  const focused = useRef<{ element: HTMLElement; entry: string | null; link: number; list: string | null } | null>(null);
  useLayoutEffect(() => {
    const last = focused.current;
    const root = board.current;
    if (!last || !root || last.element.isConnected) return;
    focused.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const entry = last.entry === null ? undefined
      : [...root.querySelectorAll<HTMLElement>("[data-entry]")].find((element) => element.dataset.entry === last.entry);
    const target = entry?.querySelectorAll<HTMLElement>("a")[last.link] ?? entry?.querySelector<HTMLElement>("a")
      ?? (last.list === null ? null : root.querySelector<HTMLElement>(`#${CSS.escape(last.list)}`))
      ?? root.querySelector<HTMLElement>("[data-focus-fallback]");
    target?.focus();
  });
  const onBlur = (event: React.FocusEvent) => {
    const element = event.target as HTMLElement;
    /* Focus moved elsewhere by the user, not lost with a removed link: forgotten, so that the board does not take it
       back later. A removal is over by the time this runs. */
    queueMicrotask(() => {
      if (focused.current?.element === element && element.isConnected && !board.current?.contains(document.activeElement)) focused.current = null;
    });
  };
  // Anything focused in the board is remembered, a list heading that focus fell back to as well: it goes at midnight too.
  const onFocus = (event: React.FocusEvent) => {
    const element = event.target as HTMLElement;
    const entry = element.closest<HTMLElement>("[data-entry]");
    focused.current = {
      element, entry: entry?.dataset.entry ?? null, link: entry ? [...entry.querySelectorAll("a")].indexOf(element as HTMLAnchorElement) : -1,
      list: element.closest("section")?.getAttribute("aria-labelledby") ?? null,
    };
  };
  return { onFocus, onBlur };
}

/**
 * What runs now and what begins next across the courses of today, like a departure board. The page renders it at the
 * time it was served; in the browser it follows the clock. It changes every minute and so is deliberately no live
 * region: an announcement each minute would only interrupt, and whoever looks finds the current state.
 */
export function NowBoard({ day, serverNow, entries, emptyNote }:
  { day: string; serverNow: number; entries: NowBoardEntry[]; emptyNote: string }) {
  const now = useBoardClock(serverNow, entries);
  const board = useRef<HTMLDivElement>(null);
  const focusHandlers = useFocusFollowsEntry(board);
  return <div ref={board} {...focusHandlers}>
    {/* Past midnight the page shows a day that is over; the board would only claim the day's entries had all ended. A
        clock set back to the day before shows the day still to come. */}
    {berlinCalendarDay(new Date(now)) > day
      ? <p className="now-board__empty" tabIndex={-1} data-focus-fallback>Dieser Tag ist vorbei.</p>
      : entries.length ? <BoardLists day={day} now={now} entries={entries} />
        : <p className="now-board__empty" tabIndex={-1} data-focus-fallback>{emptyNote}</p>}
  </div>;
}

function BoardLists({ day, now, entries }: { day: string; now: number; entries: NowBoardEntry[] }) {
  const { running, next } = runningAndNext(entries, day, now);
  return <div className="now-board__columns">
    <section aria-labelledby="now-board-running">
      <h3 id="now-board-running" className="now-board__heading" tabIndex={-1} data-focus-fallback>Läuft gerade</h3>
      {running.length
        ? <ul className="now-board__entries">{running.map((entry) =>
          <BoardEntry key={entry.key} entry={entry} when={`noch ${minutesFromNowPhrase(now, entry.endsAt)}`} />)}</ul>
        : <p className="now-board__empty">Gerade läuft kein Termin.</p>}
    </section>
    <section aria-labelledby="now-board-next">
      <h3 id="now-board-next" className="now-board__heading" tabIndex={-1}>Als Nächstes</h3>
      {next.length
        ? <ul className="now-board__entries">{next.map((entry) =>
          <BoardEntry key={entry.key} entry={entry} when={`in ${minutesFromNowPhrase(now, entry.startsAt)}`} />)}</ul>
        : <p className="now-board__empty">Heute keine weiteren Termine.</p>}
    </section>
  </div>;
}
