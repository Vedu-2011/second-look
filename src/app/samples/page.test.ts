import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import SamplesPage from "./page";

it("prints the saved photo check date on all three sample cards", () => {
  const html = renderToStaticMarkup(createElement(SamplesPage));
  const dates = Array.from(
    html.matchAll(/Photo check saved ([^<]+)<\/p>/g),
    ([, date]) => date,
  );

  expect(dates).toEqual(["Nov 11, 2026", "Nov 11, 2026", "Nov 11, 2026"]);
});
