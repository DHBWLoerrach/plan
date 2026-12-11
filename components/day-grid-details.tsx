"use client";

import { createPopoverController, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type FocusEvent, type ReactNode, type RefObject } from "react";

import { CalendarLocation } from "@/components/calendar-location";

/**
 * What the details of one calendar entry show: everything the list shows of it, and its course where the grid holds
 * several (the day grid) rather than one (a course's week calendar).
 */
export type DayGridEntryDetails = {
  /** The entry's key, the same while the feed changes around it. */
  id: string;
  courseCode?: string;
  time: string;
  dateTime: string;
  title: string;
  location: string;
  description: string;
};

type DetailsController = ReturnType<typeof createPopoverController<DayGridEntryDetails>>;

/**
 * The latest details of every entry, by its id. The panel is handed an entry's details as it opens, and keeps them;
 * when the feed is read again while it is open, the entry hands on its new ones here, and the panel shows those.
 */
function createDetailsStore() {
  const latest = new Map<string, DayGridEntryDetails>();
  const listeners = new Set<() => void>();
  return {
    get: (id: string) => latest.get(id),
    put(details: DayGridEntryDetails) {
      const known = latest.get(details.id);
      if (known && (Object.keys(details) as Array<keyof DayGridEntryDetails>).every((field) => known[field] === details[field])) return;
      latest.set(details.id, details);
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

type DetailsStore = ReturnType<typeof createDetailsStore>;

type DetailsContextValue = { controller: DetailsController; store: DetailsStore; returnFocusTo?: RefObject<HTMLElement | null> };

const DetailsContext = createContext<DetailsContextValue | null>(null);

function useDetailsTrigger(details: DayGridEntryDetails, user: string): DetailsController {
  const context = useContext(DetailsContext);
  if (!context) throw new Error(`${user} needs a DayGridDetails around it.`);
  const { controller, store, returnFocusTo } = context;
  const { id } = details;
  useEffect(() => store.put(details), [store, details]);
  /* An entry gone from the grid takes its open details with it, rather than leaving them to show what it was. A focus
     in them would fall back to the page, as their entry is gone too: it goes where the grid says. */
  useEffect(() => () => {
    if (!controller.isOpen() || controller.getPayload()?.id !== id) return;
    const focused = document.activeElement?.closest(".day-grid-details") != null;
    controller.close();
    if (focused) window.requestAnimationFrame(() => returnFocusTo?.current?.focus());
  }, [controller, id, returnFocusTo]);
  return controller;
}

function CurrentDetails({ store, opened }: { store: DetailsStore; opened: DayGridEntryDetails }) {
  const payload = useSyncExternalStore(store.subscribe, () => store.get(opened.id) ?? opened, () => opened);
  return <>
    <PopoverTitle className="day-grid-details__title">{payload.title}</PopoverTitle>
    <p className="day-grid-details__when">
      {payload.courseCode ? <><span className="day-grid-details__course">{payload.courseCode}</span> · </> : null}<time dateTime={payload.dateTime}>{payload.time}</time>
    </p>
    {payload.location ? <p className="day-grid-details__location"><CalendarLocation value={payload.location} linkClassName="text-link" /></p> : null}
    {payload.description ? <p className="day-grid-details__description">{payload.description}</p> : null}
  </>;
}

/**
 * One details panel for every entry of the day grid, rather than one per entry: the rows stream in on their own, and
 * each entry hands the panel its details as it opens it. Resting the pointer opens it, after a pause long enough that
 * moving across a dense grid does not set off one panel after the other; a press, Enter or a tap opens it too.
 */
export function DayGridDetails({ children, returnFocusTo }: { children: ReactNode; returnFocusTo?: RefObject<HTMLElement | null> }) {
  const [context] = useState<DetailsContextValue>(() => ({ controller: createPopoverController<DayGridEntryDetails>(), store: createDetailsStore(), returnFocusTo }));
  const { controller, store } = context;
  return <DetailsContext value={context}>
    {children}
    <Popover controller={controller} openOnHover delay={400} closeDelay={200}>
      <PopoverContent<DayGridEntryDetails> className="day-grid-details" side="bottom" align="start" sideOffset={6} collisionPadding={12}>
        {({ payload }) => payload ? <CurrentDetails store={store} opened={payload} /> : null}
      </PopoverContent>
    </Popover>
  </DetailsContext>;
}

type DayGridEntryProps = {
  details: DayGridEntryDetails;
  lane: number;
  start: number;
  end: number;
  startsEarlier: boolean;
  endsLater: boolean;
};

/** Room kept between a revealed entry and the edges beside it, enough for its focus outline. */
const revealGap = 8;

/**
 * Scrolls an entry focused from the keyboard clear of the sticky course column. Scroll padding alone does not do it:
 * Chrome counts an entry still a few pixels clear of the column as visible and leaves it mostly covered.
 */
function revealBesideLabel(event: FocusEvent<HTMLElement>) {
  const trigger = event.currentTarget;
  if (!trigger.matches(":focus-visible")) return;
  const region = trigger.closest<HTMLElement>(".day-grid");
  const label = trigger.closest(".day-grid__course")?.querySelector(".day-grid__label");
  if (!region || !label) return;
  const entry = trigger.getBoundingClientRect();
  const visibleFrom = label.getBoundingClientRect().right + revealGap;
  const visibleTo = region.getBoundingClientRect().left + region.clientLeft + region.clientWidth - revealGap;
  if (entry.left < visibleFrom) region.scrollLeft -= visibleFrom - entry.left;
  else if (entry.right > visibleTo) region.scrollLeft += Math.min(entry.right - visibleTo, entry.left - visibleFrom);
}

/** Opens the details of one entry of any grid inside DayGridDetails; the grid places and draws it. */
export function EntryDetailsTrigger({ details, className, children }: { details: DayGridEntryDetails; className?: string; children: ReactNode }) {
  const controller = useDetailsTrigger(details, "EntryDetailsTrigger");
  return <PopoverTrigger controller={controller} payload={details} className={className}>{children}</PopoverTrigger>;
}

/** One entry of a course's row, placed on the hours of the grid, that opens its details. */
export function DayGridEntry({ details, lane, start, end, startsEarlier, endsLater }: DayGridEntryProps) {
  const controller = useDetailsTrigger(details, "DayGridEntry");
  return <li className="day-grid__entry" data-starts-earlier={startsEarlier || undefined} data-ends-later={endsLater || undefined}
    style={{ "--day-grid-lane": lane, "--day-grid-start": start, "--day-grid-end": end } as React.CSSProperties}>
    <PopoverTrigger controller={controller} payload={details} className="day-grid__trigger" onFocus={revealBesideLabel}>
      {/* The space keeps time and title apart in the entry's name; on screen each has a line of its own anyway. */}
      <time dateTime={details.dateTime}>{details.time}</time>{" "}
      <span className="day-grid__title">{details.title}</span>
    </PopoverTrigger>
  </li>;
}
