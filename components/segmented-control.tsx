"use client";

import {
  SegmentedControl as Root,
  SegmentedControlIndicator,
  SegmentedControlItem as Item,
  type SegmentedControlItemState,
  type SegmentedControlState,
} from "@ui-sdk/react/segmented-control";
import type { ComponentProps, ReactNode } from "react";

import styles from "./segmented-control.module.css";

export type SegmentedControlTone = "accent" | "neutral";
export type SegmentedControlSize = "compact" | "default" | "tall";

function mergeClassName<S>(base: string, extra?: string | ((state: S) => string | undefined)) {
  if (!extra) return base;
  if (typeof extra === "function") {
    return (state: S) => {
      const resolved = extra(state);
      return resolved ? `${base} ${resolved}` : base;
    };
  }
  return `${base} ${extra}`;
}

export type SegmentedControlProps<T extends string = string> = Omit<ComponentProps<typeof Root<T>>, "children"> & {
  tone?: SegmentedControlTone;
  size?: SegmentedControlSize;
  children?: ReactNode;
};

export function SegmentedControl<T extends string = string>({
  tone = "accent",
  size = "default",
  className,
  children,
  ...props
}: SegmentedControlProps<T>) {
  return <Root<T>
    {...props}
    data-tone={tone}
    data-size={size}
    className={mergeClassName<SegmentedControlState>(styles.root, className)}
  >
    <SegmentedControlIndicator className={styles.indicator} />
    {children}
  </Root>;
}

export function SegmentedControlItem({ className, ...props }: ComponentProps<typeof Item>) {
  return <Item {...props} className={mergeClassName<SegmentedControlItemState>(styles.item, className)} />;
}
