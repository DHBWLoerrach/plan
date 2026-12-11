import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { EventTimeText } from "@/components/event-time-text";

const markup = (text: string) => renderToStaticMarkup(createElement(EventTimeText, { text }));

it("sets the end on a later day apart as one block, and leaves other times as they are", () => {
  expect(markup("08:00 – 12.12., 18:00:15")).toBe("08:00 – <span class=\"event-time__end\">12.12., 18:00:15</span>");
  expect(markup("08:00–09:30")).toBe("08:00–09:30");
  expect(markup("bis 02:00")).toBe("bis 02:00");
});
