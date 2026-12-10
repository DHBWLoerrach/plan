import Link from "next/link";

import styles from "./course-view-switch.module.css";

/** The two views of the day page, as links: each is an address of its own, like the views of a course. */
export function DayViewSwitch({ listHref, gridHref, current }: { listHref: string; gridHref: string; current: "list" | "grid" }) {
  return <nav className={styles.viewSwitch} aria-label="Ansicht des Tages">
    <p className={styles.viewSwitchLabel}>Ansicht:</p>
    <ul className={styles.viewOptions}>
      <li><Link href={listHref} aria-current={current === "list" ? "page" : undefined}>Liste</Link></li>
      <li><Link href={gridHref} aria-current={current === "grid" ? "page" : undefined}>Raster</Link></li>
    </ul>
  </nav>;
}
