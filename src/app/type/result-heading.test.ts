import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ResultHeading } from "./type-form";

const heading = (sample: boolean) => renderToStaticMarkup(createElement(ResultHeading, { sample }));
it("the answer for a demo bottle says that it is a sample, and never calls it the person's result", () => {
  expect(heading(true)).toContain("This is a sample, not your pill"); expect(heading(true)).not.toContain("your result");
  expect(heading(false)).toContain("Here is your result"); expect(heading(false)).not.toContain("sample");
});
