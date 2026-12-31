// The page of a pill we can't tell. Nothing on it may look like an all-clear: no green, no check mark, no "matches".
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ON_HOLD } from "@/lib/bottle/unread";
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
  it("a pill read fully whose answer is on hold isn't called unchecked, and says that the print isn't enough", () => {
    const html = page(withoutMatch(right, ON_HOLD));
    expect(html).toContain("This pill&#x27;s print fits, but that isn&#x27;t enough"); expect(html).not.toContain("isn&#x27;t checked"); expect(html).toContain("another pill from this bottle that nobody could read");
    expect(html).not.toMatch(/bg-match|text-match|verdict-match|lucide-check|>Matches<|\bfine\b/);
  });
  it("a match keeps its marks", () => {
    expect(right.verdict).toBe("MATCH"); expect(page(right)).toMatch(/bg-match/); expect(page(right)).not.toContain("This pill isn&#x27;t checked");
  });
});
