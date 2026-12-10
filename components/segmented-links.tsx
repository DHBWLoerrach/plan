import Link from "next/link";

import type { SegmentedControlSize, SegmentedControlTone } from "./segmented-control";
import styles from "./segmented-control.module.css";

export type SegmentedLinkOption = {
  href: string;
  label: string;
  current: boolean;
};

export function SegmentedLinks({
  options,
  tone = "accent",
  size = "default",
  className,
  "aria-labelledby": ariaLabelledBy,
}: {
  options: readonly SegmentedLinkOption[];
  tone?: SegmentedControlTone;
  size?: SegmentedControlSize;
  className?: string;
  "aria-labelledby"?: string;
}) {
  return <ul className={className ? `${styles.root} ${className}` : styles.root}
    data-tone={tone} data-size={size} aria-labelledby={ariaLabelledBy}>
    {options.map((option) => <li key={option.href} className={styles.linkEntry}>
      <Link href={option.href} className={styles.item} aria-current={option.current ? "page" : undefined}>
        {option.label}
      </Link>
    </li>)}
  </ul>;
}
