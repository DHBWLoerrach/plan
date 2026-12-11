"use client";

import { useEffect, useEffectEvent, useRef } from "react";

import { dayViewStartId, requestedView, type DayView } from "@/app/intern/heute/day-address";

/* Ended once nothing is loading any more, by the reader's own scrolling, pointing or keys other than those moving
   focus, or after this long at the latest: past the twenty seconds a feed is given to answer, and the rendering after
   it. */
const releaseEvents = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
const focusKeys = new Set(["Tab", "Shift"]);
const longestHold = 30_000;
const stillLoading = () => document.querySelector("[data-pending]") !== null;

/* The page an address leads to: its day and view, read as the page reads them. Other parameters, their order and the
   fragment, which the app writes only after a click on the switch has been taken, change nothing of it. */
const pageOf = (address: URL | Location) => {
  const parameters = new URLSearchParams(address.search);
  return JSON.stringify([address.pathname, parameters.get("datum"), requestedView(parameters.get("ansicht"))]);
};

/**
 * The start of the chosen view, below the board of what runs now. The view switch links here, so that a switch on a
 * narrow screen does not leave the courses far below the fold. Focus follows too, which the browser does not do for a
 * navigation within the app: the next tab then reaches the first course rather than the entries of the board between
 * switch and courses. Hidden from sight, it names the view it starts.
 *
 * The board may still be loading when the view is reached, and push the view down once it is there. So whatever has
 * focus, the start or a course tabbed to from it, is held where it stands on the screen until everything marked as
 * loading has arrived, or the reader scrolls or points themself.
 */
export function DayViewStart({ view }: { view: DayView }) {
  const start = useRef<HTMLParagraphElement>(null);
  const release = useRef<(() => void) | null>(null);

  const arrive = useEffectEvent(() => {
    const target = start.current;
    if (!target) return;
    release.current?.();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
    const page = pageOf(window.location);
    let anchor: Element = target;
    let anchorTop = target.getBoundingClientRect().top;
    const follow = (event: FocusEvent) => {
      if (!(event.target instanceof Element)) return;
      anchor = event.target;
      anchorTop = anchor.getBoundingClientRect().top;
    };
    const hold = () => {
      // On to another day or view: the hold stays with the page it was taken on.
      if (pageOf(window.location) !== page) return stop();
      if (!anchor.isConnected) [anchor, anchorTop] = [target, target.getBoundingClientRect().top];
      const moved = anchor.getBoundingClientRect().top - anchorTop;
      if (moved) window.scrollBy(0, moved);
      if (!stillLoading()) stop();
    };
    const letGo = (event: Event) => {
      if (event instanceof KeyboardEvent && focusKeys.has(event.key)) return;
      stop();
    };
    const observer = new ResizeObserver(hold);
    observer.observe(document.body);
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
      document.removeEventListener("focusin", follow);
      window.removeEventListener("popstate", stop);
      for (const type of releaseEvents) window.removeEventListener(type, letGo, true);
      release.current = null;
    };
    const timer = setTimeout(stop, longestHold);
    document.addEventListener("focusin", follow);
    // Going back or forward in the history leaves the place reached, even to the same page.
    window.addEventListener("popstate", stop);
    for (const type of releaseEvents) window.addEventListener(type, letGo, { capture: true, passive: true });
    release.current = stop;
    hold();
  });

  // Reached by the switch to another view, or by opening an address that names the start.
  useEffect(() => {
    if (window.location.hash === `#${dayViewStartId}`) arrive();
    // A view left, by the switch or by going back, takes its hold along.
    return () => release.current?.();
  }, [view]);

  /* The view already shown changes nothing the effect above could follow, though the switch leads here all the same:
     its link is followed once the click has been taken. */
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      /* A link opened elsewhere, in a new tab or window, leaves this page where it is. Whether the default was
         prevented says nothing here: the app's own links prevent it to navigate within the app. */
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest(`a[href$="#${dayViewStartId}"]`) : null;
      if (!(link instanceof HTMLAnchorElement)) return;
      if (pageOf(new URL(link.href)) === pageOf(window.location)) requestAnimationFrame(() => arrive());
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      release.current?.();
    };
  }, []);

  return <p id={dayViewStartId} ref={start} tabIndex={-1} className="sr-only day-view-start">
    {view === "grid" ? "Kurse des Tages als Raster" : "Kurse des Tages als Liste"}
  </p>;
}
