// The page of a pill we can't tell. Nothing on it may look like an all-clear: no green, no check mark, no "matches".
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { withoutMatch } from "@/lib/no-match";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { ResultView } from "./result-view";

const right = SAMPLE_RESULTS[0].result, page = (result: typeof right) => renderToStaticMarkup(createElement(ResultView, { result }));

describe("the result of one pill", () => {
  it("a can't-tell shows no green, no check mark and no match", () => {
    const html = page(withoutMatch(right, "One side fits the FDA record, but the record lists more print and we haven't seen it.", true));
    expect(html).toContain("We can&#x27;t tell"); expect(html).toContain("This pill isn&#x27;t checked");
    expect(html).not.toMatch(/bg-match|text-match|verdict-match|lucide-check|>Matches<|\bfine\b/);
    expect(html).toContain("Same as the record");
  });
  it("a match keeps its marks", () => {
    expect(right.verdict).toBe("MATCH"); expect(page(right)).toMatch(/bg-match/); expect(page(right)).not.toContain("This pill isn&#x27;t checked");
  });
});
