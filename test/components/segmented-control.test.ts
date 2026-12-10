// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { createElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { CourseViewSwitch } from "@/components/course-view-switch";
import { DayViewSwitch } from "@/components/day-view-switch";
import { SegmentedControl, SegmentedControlItem } from "@/components/segmented-control";
import { SegmentedLinks } from "@/components/segmented-links";

beforeAll(() => {
  vi.stubGlobal("__UI_SDK_STRICT__", true);
  Element.prototype.getAnimations = () => [];
  Element.prototype.checkVisibility = () => true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(cleanup);

function ControlledDemo({ onChange }: { onChange?: (next: string) => void }) {
  const [value, setValue] = useState("week");
  return createElement(
    SegmentedControl,
    {
      "aria-label": "Ansicht",
      tone: "neutral",
      size: "compact",
      className: "extra-class",
      value,
      onValueChange: (next) => {
        if (!next) return;
        setValue(next);
        onChange?.(next);
      },
    },
    createElement(SegmentedControlItem, { value: "week" }, "Woche"),
    createElement(SegmentedControlItem, { value: "month" }, "Monat"),
    createElement(SegmentedControlItem, { value: "list" }, "Liste"),
  );
}

describe("SegmentedControl", () => {
  it("renders server markup with an unmeasured indicator and checked item", () => {
    const markup = renderToStaticMarkup(createElement(ControlledDemo));

    expect(markup).toContain('data-tone="neutral"');
    expect(markup).toContain('data-size="compact"');
    expect(markup).toContain("extra-class");
    expect(markup).toContain('data-slot="segmented-control-indicator"');
    expect(markup).not.toContain("data-visible");
    expect(markup).toContain('aria-checked="true"');
  });

  it("wires value changes for pointers and agents", async () => {
    const changes: string[] = [];
    const agent = createAgent();
    render(createElement(ControlledDemo, { onChange: (next) => changes.push(next) }));

    const group = screen.getByRole("radiogroup", { name: "Ansicht" });
    expect(group.getAttribute("data-tone")).toBe("neutral");
    expect(group.getAttribute("data-size")).toBe("compact");

    fireEvent.click(screen.getByRole("radio", { name: "Liste" }));
    expect(changes).toEqual(["list"]);
    expect(screen.getByRole("radio", { name: "Liste" }).getAttribute("aria-checked")).toBe("true");

    const result = await agent.act({ steps: [{ ref: "Ansicht", action: "setValue", args: ["Monat"] }] });
    expect(result.ok, result.error?.message).toBe(true);
    expect(changes).toEqual(["list", "month"]);
    expect(screen.getByRole("radio", { name: "Monat" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("SegmentedLinks", () => {
  it("marks only the current link with aria-current and applies tone and size", () => {
    const markup = renderToStaticMarkup(createElement(SegmentedLinks, {
      tone: "neutral",
      size: "compact",
      "aria-labelledby": "scope-label",
      options: [
        { href: "/a", label: "Studiengang", current: true },
        { href: "/b", label: "Bereich", current: false },
      ],
    }));

    expect(markup).toContain('data-tone="neutral"');
    expect(markup).toContain('data-size="compact"');
    expect(markup).toContain('aria-labelledby="scope-label"');
    expect(markup).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/a">Studiengang<\/a>/);
    expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("powers DayViewSwitch with accessible navigation links", () => {
    render(createElement(DayViewSwitch, { listHref: "/intern/heute", gridHref: "/intern/heute?ansicht=raster", current: "grid" }));

    const nav = screen.getByRole("navigation", { name: "Ansicht des Tages" });
    expect(nav.querySelector('a[href="/intern/heute"]')?.getAttribute("aria-current")).toBeNull();
    expect(nav.querySelector('a[href="/intern/heute?ansicht=raster"]')?.getAttribute("aria-current")).toBe("page");
  });

  it("keeps CourseViewSwitch as course-level link navigation", () => {
    render(createElement(CourseViewSwitch, { courseId: "c1", current: "calendar" }));

    const nav = screen.getByRole("navigation", { name: "Kursansicht" });
    expect(nav.querySelector('a[aria-current="page"]')?.textContent).toBe("Vorlesungskalender");
    expect(nav.querySelectorAll('a[aria-current="page"]')).toHaveLength(1);
  });
});
