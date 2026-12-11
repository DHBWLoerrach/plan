// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { createAgent } from "@ui-sdk/react/agent";
import { createElement, useState, type ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

const routerPush = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));

import type { CourseAreaCount } from "@/app/intern/kurse/data";
import { CourseAreaContent, CourseAreaScope, CourseAreaSelector } from "@/components/course-area-selector";
import { DayNavigation } from "@/components/day-navigation";

const areas: CourseAreaCount[] = [
  { id: "area-tech", name: "Technik", courseCount: 1 },
  { id: "area-biz", name: "Wirtschaft", courseCount: 14 },
];

beforeAll(() => {
  vi.stubGlobal("__UI_SDK_STRICT__", true);
  HTMLElement.prototype.showPopover = () => {};
  HTMLElement.prototype.hidePopover = () => {};
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const style = document.createElement("style");
  style.textContent = "[popover] { display: block !important }";
  document.head.append(style);
});

afterEach(() => {
  cleanup();
  routerPush.mockReset();
});

function describedBy(element: HTMLElement): string[] {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "");
}

function Harness({
  allowAll = false,
  initialAreaId,
  onSubmit,
  children,
}: {
  allowAll?: boolean;
  initialAreaId?: string;
  onSubmit: (submitted: Record<string, string>) => void;
  children?: ReactNode;
}) {
  const [selectedId, setSelectedId] = useState(initialAreaId ?? "");
  const selectedArea = areas.find((area) => area.id === selectedId);
  return createElement(
    CourseAreaSelector,
    {
      areas,
      selectedArea,
      allowAll,
      action: async (formData: FormData) => {
        const entries = Object.fromEntries(
          [...formData.entries()].map(([key, value]) => [key, String(value)]),
        );
        onSubmit(entries);
        setSelectedId(entries.areaId ?? "");
      },
    },
    children,
  );
}

it("names and describes the overview selector, hides the submit button with script, and renders a direct native form on the server", () => {
  const submit = vi.fn();
  render(createElement(Harness, { onSubmit: submit }));

  const trigger = screen.getByRole("combobox", { name: "Bereich" });
  expect(trigger.textContent).toContain("Bereich auswählen");
  expect(trigger.getAttribute("aria-required")).toBe("true");
  expect(trigger.hasAttribute("aria-disabled")).toBe(false);
  expect(describedBy(trigger)).toEqual(["Die Kurskacheln erscheinen nach der Bereichsauswahl."]);
  expect(screen.queryByRole("button", { name: "Anzeigen" })).toBeNull();

  // Direct native form in SSR HTML (not hidden behind <noscript>) so failed JS loads still submit.
  const ssr = renderToStaticMarkup(
    createElement(CourseAreaSelector, {
      areas,
      action: async () => {},
    }),
  );
  expect(ssr).not.toContain("<noscript");
  expect(ssr).toContain("<select");
  expect(ssr).toContain('name="areaId"');
  expect(ssr).toContain(">Anzeigen</button>");
});

it("does not submit while arrowing or cancelling with Escape, activates on Enter, and keeps focus on the trigger", async () => {
  const submit = vi.fn();
  render(
    createElement(
      Harness,
      { allowAll: true, onSubmit: submit },
      createElement("input", { type: "hidden", name: "datum", value: "2026-10-01" }),
      createElement("input", { type: "hidden", name: "ansicht", value: "raster" }),
    ),
  );

  const trigger = screen.getByRole("combobox", { name: "Bereich" });
  expect(trigger.textContent).toContain("Alle Bereiche");
  expect(screen.getByRole("status").textContent).toBe("Alle Bereiche werden angezeigt.");

  trigger.focus();
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  await act(() => settle());

  const listbox = screen.getByRole("listbox", { name: "Bereich" });
  expect(listbox).toBeTruthy();

  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  await act(() => settle());
  expect(submit).not.toHaveBeenCalled();

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await act(() => settle());
  expect(submit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger);

  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  await act(() => settle());
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  await act(() => settle());
  expect(submit).not.toHaveBeenCalled();

  fireEvent.keyDown(document.activeElement!, { key: "Enter" });
  await act(() => settle());

  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith({
    areaId: "area-biz",
    datum: "2026-10-01",
    ansicht: "raster",
    stay: "1",
  });
  expect(screen.getByRole("combobox", { name: "Bereich" })).toBe(trigger);
  expect(trigger.textContent).toContain("Wirtschaft (14 Kurse)");
  expect(screen.getByRole("status").textContent).toBe("Wirtschaft. 14 Kurse in der Ansicht.");
  expect(document.activeElement).toBe(trigger);

  // Returning to all areas submits an empty areaId.
  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Alle Bereiche" }));
  await act(() => settle());
  expect(submit).toHaveBeenLastCalledWith({
    areaId: "",
    datum: "2026-10-01",
    ansicht: "raster",
    stay: "1",
  });
  expect(trigger.textContent).toContain("Alle Bereiche");
});

it("marks stale area content inert while the area switch is pending", async () => {
  let resolveAction!: () => void;
  function ScopedHarness() {
    const [selectedId, setSelectedId] = useState("area-tech");
    const selectedArea = areas.find((area) => area.id === selectedId);
    return createElement(
      CourseAreaScope,
      null,
      createElement(CourseAreaSelector, {
        areas,
        selectedArea,
        action: async (formData: FormData) => {
          await new Promise<void>((resolve) => {
            resolveAction = resolve;
          });
          setSelectedId(String(formData.get("areaId") ?? ""));
        },
      }),
      createElement(
        CourseAreaContent,
        null,
        createElement("a", { href: "/intern/kurse/old" }, selectedId === "area-tech" ? "TIF26A" : "WWI26A"),
      ),
    );
  }

  const { container } = render(createElement(ScopedHarness));
  const content = container.querySelector(".course-area-content")!;
  expect(content.hasAttribute("inert")).toBe(false);

  const trigger = screen.getByRole("combobox", { name: "Bereich" });
  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Wirtschaft (14 Kurse)" }));
  await act(() => settle());

  expect(trigger.textContent).toContain("Wirtschaft (14 Kurse)");
  expect(content.hasAttribute("inert")).toBe(true);
  expect(content.getAttribute("aria-busy")).toBe("true");

  await act(async () => {
    resolveAction();
    await settle();
  });

  expect(content.hasAttribute("inert")).toBe(false);
  expect(content.hasAttribute("aria-busy")).toBe(false);
  expect(screen.getByRole("link", { name: "WWI26A" })).toBeTruthy();
});

it("serializes a rapid switch back to the previous server value so the last choice wins", async () => {
  const resolvers: (() => void)[] = [];
  const submitted: string[] = [];

  function RapidHarness() {
    const [selectedId, setSelectedId] = useState("");
    const selectedArea = areas.find((area) => area.id === selectedId);
    return createElement(
      CourseAreaScope,
      null,
      createElement(CourseAreaSelector, {
        areas,
        selectedArea,
        allowAll: true,
        action: async (formData: FormData) => {
          const areaId = String(formData.get("areaId") ?? "");
          submitted.push(areaId);
          await new Promise<void>((resolve) => {
            resolvers.push(resolve);
          });
          setSelectedId(areaId);
        },
      }),
      createElement(CourseAreaContent, null, createElement("span", null, selectedId || "all")),
    );
  }

  const { container } = render(createElement(RapidHarness));
  const content = container.querySelector(".course-area-content")!;
  const trigger = screen.getByRole("combobox", { name: "Bereich" });

  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Wirtschaft (14 Kurse)" }));
  await act(() => settle());

  expect(submitted).toEqual(["area-biz"]);
  expect(trigger.textContent).toContain("Wirtschaft (14 Kurse)");
  expect(content.hasAttribute("inert")).toBe(true);

  // Switch back to "Alle Bereiche" before the first server response returns.
  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Alle Bereiche" }));
  await act(() => settle());

  expect(trigger.textContent).toContain("Alle Bereiche");
  expect(submitted).toEqual(["area-biz"]);

  // Completing the first request immediately dispatches the queued return to all areas.
  await act(async () => {
    resolvers.shift()!();
    await settle();
  });
  expect(submitted).toEqual(["area-biz", ""]);
  expect(trigger.textContent).toContain("Alle Bereiche");
  expect(content.hasAttribute("inert")).toBe(true);

  await act(async () => {
    resolvers.shift()!();
    await settle();
  });
  expect(content.hasAttribute("inert")).toBe(false);
  expect(trigger.textContent).toContain("Alle Bereiche");
  expect(content.textContent).toBe("all");
});

it("still sends a queued selection when the in-flight switch fails", async () => {
  const requests: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const submitted: string[] = [];

  function FailingFirstHarness() {
    const [selectedId, setSelectedId] = useState("");
    const selectedArea = areas.find((area) => area.id === selectedId);
    return createElement(
      CourseAreaScope,
      null,
      createElement(CourseAreaSelector, {
        areas,
        selectedArea,
        allowAll: true,
        action: async (formData: FormData) => {
          const areaId = String(formData.get("areaId") ?? "");
          submitted.push(areaId);
          await new Promise<void>((resolve, reject) => {
            requests.push({ resolve, reject });
          });
          setSelectedId(areaId);
        },
      }),
      createElement(CourseAreaContent, null, createElement("span", null, selectedId || "all")),
    );
  }

  const { container } = render(createElement(FailingFirstHarness));
  const content = container.querySelector(".course-area-content")!;
  const trigger = screen.getByRole("combobox", { name: "Bereich" });

  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Wirtschaft (14 Kurse)" }));
  await act(() => settle());

  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Technik (1 Kurs)" }));
  await act(() => settle());

  expect(submitted).toEqual(["area-biz"]);

  // First request fails; the queued selection must still run.
  await act(async () => {
    requests.shift()!.reject(new Error("network failed"));
    await settle();
  });
  expect(submitted).toEqual(["area-biz", "area-tech"]);
  expect(trigger.textContent).toContain("Technik (1 Kurs)");

  await act(async () => {
    requests.shift()!.resolve();
    await settle();
  });
  expect(content.hasAttribute("inert")).toBe(false);
  expect(trigger.textContent).toContain("Technik (1 Kurs)");
  expect(content.textContent).toBe("area-tech");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows an accessible error when the final area switch fails and clears it on retry", async () => {
  let shouldFail = true;
  function RetryHarness() {
    const [selectedId, setSelectedId] = useState("");
    const selectedArea = areas.find((area) => area.id === selectedId);
    return createElement(CourseAreaSelector, {
      areas,
      selectedArea,
      allowAll: true,
      action: async (formData: FormData) => {
        if (shouldFail) throw new Error("network failed");
        setSelectedId(String(formData.get("areaId") ?? ""));
      },
    });
  }

  render(createElement(RetryHarness));
  const trigger = screen.getByRole("combobox", { name: "Bereich" });

  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Wirtschaft (14 Kurse)" }));
  await act(() => settle());

  expect(trigger.textContent).toContain("Alle Bereiche");
  expect(screen.getByRole("alert").textContent).toBe(
    "Der Bereich konnte nicht gewechselt werden. Bitte versuchen Sie es erneut.",
  );
  expect(screen.getByRole("status").textContent).toBe("");

  shouldFail = false;
  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Wirtschaft (14 Kurse)" }));
  await act(() => settle());

  expect(screen.queryByRole("alert")).toBeNull();
  expect(trigger.textContent).toContain("Wirtschaft (14 Kurse)");
  expect(screen.getByRole("status").textContent).toBe("Wirtschaft. 14 Kurse in der Ansicht.");
});

it("shows the server rejection error and removes a revoked area from the options", async () => {
  function RevokedAreaHarness() {
    const [offeredAreas, setOfferedAreas] = useState(areas);
    const [selectedId, setSelectedId] = useState("");
    const selectedArea = offeredAreas.find((area) => area.id === selectedId);
    return createElement(CourseAreaSelector, {
      areas: offeredAreas,
      selectedArea,
      allowAll: true,
      action: async (formData: FormData) => {
        const areaId = String(formData.get("areaId") ?? "");
        if (areaId === "area-biz") {
          setOfferedAreas(areas.filter((area) => area.id !== "area-biz"));
          return { error: "Dieser Bereich steht Ihnen nicht mehr zur Verfügung." };
        }
        setSelectedId(areaId);
      },
    });
  }

  render(createElement(RevokedAreaHarness));
  const trigger = screen.getByRole("combobox", { name: "Bereich" });

  fireEvent.click(trigger);
  await act(() => settle());
  fireEvent.click(screen.getByRole("option", { name: "Wirtschaft (14 Kurse)" }));
  await act(() => settle());

  expect(trigger.textContent).toContain("Alle Bereiche");
  expect(screen.getByRole("alert").textContent).toBe("Dieser Bereich steht Ihnen nicht mehr zur Verfügung.");
  expect(screen.getByRole("status").textContent).toBe("");

  fireEvent.click(trigger);
  await act(() => settle());
  expect(screen.queryByRole("option", { name: "Wirtschaft (14 Kurse)" })).toBeNull();
  expect(screen.getByRole("option", { name: "Technik (1 Kurs)" })).toBeTruthy();
});

it("does not trigger DayNavigation arrow shortcuts while the area combobox or listbox has focus", async () => {
  render(
    createElement(
      "div",
      null,
      createElement(DayNavigation, {
        previousHref: "/intern/heute?datum=2026-09-30",
        todayHref: "/intern/heute",
        nextHref: "/intern/heute?datum=2026-10-02",
      }),
      createElement(Harness, { allowAll: true, onSubmit: vi.fn() }),
    ),
  );

  const trigger = screen.getByRole("combobox", { name: "Bereich" });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "ArrowRight" });
  fireEvent.keyDown(trigger, { key: "ArrowLeft" });
  expect(routerPush).not.toHaveBeenCalled();

  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  await act(() => settle());
  fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await act(() => settle());
  expect(document.activeElement).toBe(trigger);

  fireEvent.keyDown(trigger, { key: "ArrowRight" });
  expect(routerPush).not.toHaveBeenCalled();

  trigger.blur();
  fireEvent.keyDown(document.body, { key: "ArrowRight" });
  expect(routerPush).toHaveBeenCalledWith("/intern/heute?datum=2026-10-02");
});

it("preserves a pre-hydration selection and focus on Anzeigen until confirmed", async () => {
  const submit = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(createElement(Harness, { onSubmit: submit }));

  const nativeSelect = container.querySelector<HTMLSelectElement>('select[name="areaId"]')!;
  const submitButton = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  nativeSelect.value = "area-biz";
  submitButton.focus();
  expect(document.activeElement).toBe(submitButton);

  let root: ReturnType<typeof hydrateRoot> | null = null;
  try {
    await act(async () => {
      root = hydrateRoot(container, createElement(Harness, { onSubmit: submit }));
      await settle();
    });

    const trigger = screen.getByRole("combobox", { name: "Bereich" });
    const confirm = screen.getByRole("button", { name: "Anzeigen" });
    expect(trigger.textContent).toContain("Wirtschaft (14 Kurse)");
    expect(document.activeElement).toBe(confirm);
    expect(submit).not.toHaveBeenCalled();

    fireEvent.click(confirm);
    await act(() => settle());

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith({ areaId: "area-biz", stay: "1" });
    expect(screen.queryByRole("button", { name: "Anzeigen" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole("status").textContent).toBe("Wirtschaft. 14 Kurse in der Ansicht.");
  } finally {
    await act(async () => {
      root?.unmount();
    });
    container.remove();
  }
});

it("does not save an unconfirmed pre-hydration reset to all areas or steal focus from another control", async () => {
  const submit = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const view = createElement(
    "div",
    null,
    createElement(Harness, { allowAll: true, initialAreaId: "area-biz", onSubmit: submit }),
    createElement("a", { href: "/intern/heute?ansicht=raster" }, "Raster"),
  );
  container.innerHTML = renderToString(view);

  const nativeSelect = container.querySelector<HTMLSelectElement>('select[name="areaId"]')!;
  const gridLink = container.querySelector<HTMLAnchorElement>('a[href="/intern/heute?ansicht=raster"]')!;
  nativeSelect.value = "";
  gridLink.focus();

  let root: ReturnType<typeof hydrateRoot> | null = null;
  try {
    await act(async () => {
      root = hydrateRoot(container, view);
      await settle();
    });

    expect(submit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(gridLink);
    expect(screen.getByRole("combobox", { name: "Bereich" }).textContent).toContain("Alle Bereiche");
    expect(screen.getByRole("button", { name: "Anzeigen" })).toBeTruthy();

    // Choosing a different area in the combobox directly confirms it and removes the draft button.
    fireEvent.click(screen.getByRole("combobox", { name: "Bereich" }));
    await act(() => settle());
    fireEvent.click(screen.getByRole("option", { name: "Technik (1 Kurs)" }));
    await act(() => settle());

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith({ areaId: "area-tech", stay: "1" });
    expect(screen.queryByRole("button", { name: "Anzeigen" })).toBeNull();
  } finally {
    await act(async () => {
      root?.unmount();
    });
    container.remove();
  }
});

it("lets a ui-sdk agent find and change the selected area", async () => {
  const submit = vi.fn();
  const agent = createAgent();
  render(createElement(Harness, { allowAll: true, onSubmit: submit }));

  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more");
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
  }
  expect(components.map((entry) => entry.label)).toContain("Bereich");

  const tech = components
    .find((entry) => entry.label === "Bereich")
    ?.items?.find((item) => item.label === "Technik (1 Kurs)");
  if (!tech) throw new Error("The agent cannot find Technik (1 Kurs)");

  const result = await agent.act({
    steps: [{ ref: "Bereich", action: "setValue", args: [tech.value] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(submit).toHaveBeenCalledWith({ areaId: "area-tech", stay: "1" });
  expect(screen.getByRole("combobox", { name: "Bereich" }).textContent).toContain("Technik (1 Kurs)");
});
