import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it } from "vitest";
import { SiteFooter } from "@/components/site-chrome";
import { FDA_TTL_SECONDS } from "./fda/cache";
import { READ_CACHE_SECONDS } from "./ai/read-cache";
import { PRIVACY_CONTACT, PRIVACY_LEAD, PRIVACY_REMOVE, PRIVACY_SECTIONS } from "./privacy-words";

const words = [PRIVACY_LEAD, ...PRIVACY_SECTIONS.flatMap((s) => [s.title, ...s.points]), ...PRIVACY_REMOVE].join("\n");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [join(dir, f.name)] : []);
const code = files("src").filter((f) => !f.endsWith("privacy-words.ts")).map((f) => ({ f, text: readFileSync(f, "utf8") }));

it("every page's footer links to the privacy page", () => {
  expect(renderToStaticMarkup(createElement(SiteFooter))).toContain('href="/privacy"');
});
it("names every company that gets something", () => {
  for (const name of ["Anthropic", "Vercel", "Upstash", "RxNav", "DailyMed"]) expect(words).toContain(name);
});
it("says no cookies and no browser storage, and the code has none", () => {
  expect(words).toMatch(/no cookies/);
  for (const { f, text } of code) expect(text, f).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB|Set-Cookie|next\/headers/i);
});
it("the times on the page are the times in the code", () => {
  const store = readFileSync("src/lib/result-store.ts", "utf8");
  expect(store).toContain("RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000"); expect(words).toContain("7 days");
  expect(store).toContain("LABEL_TTL_SECONDS = 60 * 60"); expect(words).toContain("label reading for 1 hour");
  expect(readFileSync("src/lib/flip-store.ts", "utf8")).toContain("ttl = 600"); expect(words).toContain("for 10 minutes");
  expect(READ_CACHE_SECONDS).toBe(15 * 60); expect(words).toContain("readings for 15 minutes");
  expect(FDA_TTL_SECONDS).toBe(24 * 60 * 60); expect(words).toContain("up to 24 hours");
});
it("the browser and server only talk to the places the page names", () => {
  const outside = code.flatMap(({ text }) => [...text.matchAll(/fetch\(\s*["'`](https?:[^"'`]+)/g)].map((m) => m[1]));
  expect(outside).toEqual([]);
});
it("speaks as one person, promises nothing it can't, and gives no private contact", () => {
  expect(words).not.toMatch(/\bwe\b|\bour\b|\bus\b/i);
  expect(words).not.toMatch(/unhackable|100% secure|bank-grade|HIPAA|COPPA|GDPR|CCPA|@|we collect nothing/i);
  expect(PRIVACY_CONTACT).toBe("https://github.com/Vedu-2011/second-look/issues");
});
