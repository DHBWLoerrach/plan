import { SegmentedLinks } from "@/components/segmented-links";

import styles from "./day-view-switch.module.css";

/** The two views of the day page, as links: each is an address of its own, like the views of a course. */
export function DayViewSwitch({ listHref, gridHref, current }: { listHref: string; gridHref: string; current: "list" | "grid" }) {
  return <nav className={styles.viewSwitch} aria-label="Ansicht des Tages">
    <p className={styles.viewSwitchLabel}>Ansicht:</p>
    <SegmentedLinks className={styles.options} options={[
      { href: listHref, label: "Liste", current: current === "list" },
      { href: gridHref, label: "Raster", current: current === "grid" },
    ]} />
  </nav>;
}
