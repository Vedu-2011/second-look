import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { BottleResultView } from "@/components/bottle-result";
import { POUR_SAMPLE } from "@/lib/pour-sample";

// The page is sent before its script has measured the photo. A ring placed in pixels is then only right at one width:
// on a computer the red ring sat far from the wrong pill until the script ran.
test("every ring is on its pill at any photo width before the page's script runs", () => {
  const { result } = POUR_SAMPLE;
  const html = renderToStaticMarkup(createElement(BottleResultView, { result, photo: "/samples/pour/pills.jpg" }));
  const rings = [...html.matchAll(/data-pill-ring="(\d+)"[^>]*? style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/g)];
  expect(rings).toHaveLength(result.pills.length);
  for (const [, number, left, top] of rings) {
    const { box } = result.pills.find((pill) => pill.number === Number(number))!;
    expect(Math.abs(Number(left) / 100 - (box.x + box.width / 2))).toBeLessThan(0.03);
    expect(Math.abs(Number(top) / 100 - (box.y + box.height / 2))).toBeLessThan(0.03);
  }
  expect(html).toMatch(/data-pill-number="5"[^>]*style="left:[\d.]+%;top:[\d.]+%/);
});
