// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { createElement } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { DayPicker } from "@/components/day-picker";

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

const fetchMock = vi.fn();

beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset().mockResolvedValue(Response.json({ days: ["2026-12-03", "2026-12-11"], incomplete: false, freshFor: 10 * 60_000 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(cleanup);

function picker(area: { id: string; name: string } | null = { id: "area-technik", name: "Technik" }) {
  return render(createElement(DayPicker, { day: "2026-12-11", today: "2026-12-10", view: "grid", area }));
}

it("names its field and shows the day in German", () => {
  picker();
  expect((screen.getByLabelText("Datum") as HTMLInputElement).value).toBe("11.12.2026");
  expect(screen.getByRole("button", { name: "Kalender" })).toBeTruthy();
});

it("marks the days with calendar entries of the area when the month is shown", async () => {
  picker();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kalender" })));

  const dialog = await screen.findByRole("dialog", { name: "Tag wählen" });
  expect(fetchMock).toHaveBeenCalledWith("/api/internal/days-with-events?monat=2026-12&bereich=area-technik");
  const marked = await vi.waitFor(() => {
    const day = screen.getByRole("gridcell", { name: "Donnerstag, 3. Dezember 2026" });
    expect(day.hasAttribute("data-marked")).toBe(true);
    return day;
  });
  expect(document.getElementById(marked.getAttribute("aria-describedby")!)?.textContent).toBe("mit Kalenderterminen");
  expect(screen.getByRole("gridcell", { name: "Freitag, 4. Dezember 2026" }).hasAttribute("aria-describedby")).toBe(false);
  expect(dialog.textContent).toContain("Tage mit Kalenderterminen im Bereich Technik");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Nächster Monat" })));
  expect(fetchMock).toHaveBeenLastCalledWith("/api/internal/days-with-events?monat=2027-01&bereich=area-technik");
});

it("reads all own areas without one, and says when the marks could not be read", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }));
  picker(null);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kalender" })));

  expect(fetchMock).toHaveBeenCalledWith("/api/internal/days-with-events?monat=2026-12");
  expect((await within(await screen.findByRole("dialog")).findByRole("status")).textContent).toBe("Kalendertermine konnten nicht geladen werden.");
  expect(screen.getByRole("dialog").textContent).toContain("Tage mit Kalenderterminen in Ihren Bereichen");
});

it("goes to a day chosen in the calendar or typed, keeping the view", async () => {
  picker();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kalender" })));
  await act(async () => fireEvent.click(await screen.findByRole("gridcell", { name: "Donnerstag, 3. Dezember 2026" })));
  expect(push).toHaveBeenLastCalledWith("/intern/heute?datum=2026-12-03&ansicht=raster");

  const field = screen.getByLabelText("Datum");
  await act(async () => fireEvent.change(field, { target: { value: "10.12.2026" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  // Today by its date: the page names its day, and may be left open past midnight, when 10.12. is no longer today.
  expect(push).toHaveBeenLastCalledWith("/intern/heute?datum=2026-12-10&ansicht=raster");
});

it("goes from today's page, whose address has no date, to today without one", async () => {
  render(createElement(DayPicker, { day: "2026-12-10", today: "2026-12-10", view: "list", area: null }));
  const field = screen.getByLabelText("Datum");
  await act(async () => fireEvent.change(field, { target: { value: "11.12.2026" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(push).toHaveBeenLastCalledWith("/intern/heute?datum=2026-12-11");
});

/* A day typed into the field may lie in any month; reading that month's marks would ask every feed of its courses for
   a calendar nobody opened. */
it("reads no marks for a day typed while the calendar is closed", async () => {
  picker();
  const field = screen.getByLabelText("Datum");
  await act(async () => fireEvent.change(field, { target: { value: "03.02.2027" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(push).toHaveBeenLastCalledWith("/intern/heute?datum=2027-02-03&ansicht=raster");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("goes back to the shown day when it is picked again while another is on its way", async () => {
  picker();
  const field = screen.getByLabelText("Datum");
  await act(async () => fireEvent.change(field, { target: { value: "17.12.2026" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  await act(async () => fireEvent.change(field, { target: { value: "11.12.2026" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(push.mock.calls).toEqual([["/intern/heute?datum=2026-12-17&ansicht=raster"], ["/intern/heute?datum=2026-12-11&ansicht=raster"]]);
});

it("keeps marks only as long as the server still keeps the feeds they came from", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-10T12:00:00Z"));
  fetchMock.mockImplementation(async () => Response.json({ days: [], incomplete: true, freshFor: 60_000 }));
  picker();
  const trigger = screen.getByRole("button", { name: "Kalender" });
  const reopenAfter = async (milliseconds: number) => {
    await act(async () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    now.mockReturnValue(Date.parse("2026-12-10T12:00:00Z") + milliseconds);
    await act(async () => fireEvent.click(trigger));
  };
  await act(async () => fireEvent.click(trigger));
  expect((await within(await screen.findByRole("dialog")).findByRole("status")).textContent).toBe("Nicht alle Kalender sind erreichbar, Markierungen können fehlen.");
  await reopenAfter(30_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // Asked shortly before the server's cache runs out, the marks are kept only for what is left of it.
  fetchMock.mockImplementation(async () => Response.json({ days: [], incomplete: false, freshFor: 20_000 }));
  await reopenAfter(90_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("status").textContent).toBe(""));
  await reopenAfter(105_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await reopenAfter(110_000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  now.mockRestore();
});

it("reads marks again that run out while the calendar is open, and keeps them in view meanwhile", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: Date.parse("2026-12-10T12:00:00Z") });
  try {
    let answer!: (response: Response) => void;
    fetchMock
      .mockResolvedValueOnce(Response.json({ days: ["2026-12-03"], incomplete: false, freshFor: 0 }))
      .mockImplementationOnce(() => new Promise<Response>((done) => { answer = done; }));
    picker();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kalender" })));
    const cell = (name: string) => screen.getByRole("gridcell", { name });
    await vi.waitFor(() => expect(cell("Donnerstag, 3. Dezember 2026").hasAttribute("data-marked")).toBe(true));

    // Without time left, it asks again shortly, not only when the calendar is opened anew.
    await act(async () => { vi.advanceTimersByTime(9_900); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cell("Donnerstag, 3. Dezember 2026").hasAttribute("data-marked")).toBe(true);
    expect(within(screen.getByRole("dialog")).getByRole("status").textContent).toBe("");

    await act(async () => answer(Response.json({ days: ["2026-12-04"], incomplete: false, freshFor: 5 * 60_000 })));
    await vi.waitFor(() => expect(cell("Freitag, 4. Dezember 2026").hasAttribute("data-marked")).toBe(true));
    expect(cell("Donnerstag, 3. Dezember 2026").hasAttribute("data-marked")).toBe(false);

    // And so again once the new marks run out, after as long as the server still keeps their feeds.
    fetchMock.mockResolvedValueOnce(Response.json({ days: [], incomplete: false, freshFor: 0 }));
    await act(async () => { vi.advanceTimersByTime(5 * 60_000 - 100); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(cell("Freitag, 4. Dezember 2026").hasAttribute("data-marked")).toBe(false));

    // Read again by itself and still without time left, they wait for the calendar to be opened anew.
    await act(async () => { vi.advanceTimersByTime(60 * 60_000); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await act(async () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kalender" })));
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } finally {
    vi.useRealTimers();
  }
});

it("says which days it takes when a typed one is refused", async () => {
  picker();
  const field = screen.getByLabelText("Datum");
  const message = "Bitte ein Datum im Format TT.MM.JJJJ zwischen dem 01.01.1900 und dem 31.12.2199 eingeben.";
  for (const typed of ["01.01.2200", "kein Datum"]) {
    await act(async () => fireEvent.change(field, { target: { value: typed } }));
    await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
    expect(push).not.toHaveBeenCalled();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe(message);
    expect(screen.getByRole("status").textContent).toBe(message);
  }

  await act(async () => fireEvent.change(field, { target: { value: "15.12.2026" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(push).toHaveBeenLastCalledWith("/intern/heute?datum=2026-12-15&ansicht=raster");
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe("TT.MM.JJJJ");
  expect(screen.getByRole("status").textContent).toBe("");
});

it("clears a refused entry when the shown day is picked in the calendar", async () => {
  picker();
  const field = screen.getByLabelText("Datum") as HTMLInputElement;
  await act(async () => fireEvent.change(field, { target: { value: "01.01.2200" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(field.getAttribute("aria-invalid")).toBe("true");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kalender" })));
  await act(async () => fireEvent.click(await screen.findByRole("gridcell", { name: "Freitag, 11. Dezember 2026" })));
  const restored = screen.getByLabelText("Datum") as HTMLInputElement;
  expect(restored.value).toBe("11.12.2026");
  expect(restored.hasAttribute("aria-invalid")).toBe(false);
  expect(document.getElementById(restored.getAttribute("aria-describedby")!)?.textContent).toBe("TT.MM.JJJJ");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Kalender" }));
});

it("stays on the day when the field is emptied", async () => {
  picker();
  const field = screen.getByLabelText("Datum");
  await act(async () => fireEvent.change(field, { target: { value: "" } }));
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(push).not.toHaveBeenCalled();
});

it("lets an agent go to a day", async () => {
  const agent = createAgent();
  picker();
  const [field] = agent.snapshot().filter((entry) => entry.component === "date-picker");
  expect(field).toMatchObject({ label: "Datum", value: "2026-12-11" });

  const result = await agent.act({ steps: [{ ref: field.ref, action: "setValue", args: ["2027-02-03"] }] });
  expect(result.ok, result.error?.message).toBe(true);
  expect(push).toHaveBeenLastCalledWith("/intern/heute?datum=2027-02-03&ansicht=raster");
});
