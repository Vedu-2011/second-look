import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it } from "vitest";
import { SiteFooter } from "@/components/site-chrome";
import { REMEMBER_MS } from "./bottle-address";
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
it("says no cookies and a small note for each bottle number in the browser for a day, and the code has just that", () => {
  expect(words).toMatch(/no cookies/); expect(words).toMatch(/storage keeps a small note for each bottle number, for a day/); expect(words).toMatch(/which other numbers count as the same bottle/); expect(REMEMBER_MS).toBe(24 * 60 * 60 * 1000);
  for (const { f, text } of code) {
    expect(text, f).not.toMatch(/document\.cookie|indexedDB|Set-Cookie|next\/headers/i);
    if (!f.endsWith("bottle-address.ts")) expect(text, f).not.toMatch(/localStorage|sessionStorage|window\.name/i);
  }
  const keeper = readFileSync("src/lib/bottle-address.ts", "utf8");
  expect(keeper.match(/setItem\(/g)).toHaveLength(2); expect(keeper).toContain("localStorage.setItem(PLACE, JSON.stringify(all))"); expect(keeper).toContain("sessionStorage.setItem(TAB, value)");
  // The tab's own note: the numbers, the red link, whether a saved page brought one, and the time. Nothing else.
  expect(keeper).toContain("type Kept = { bottles: string[]; red?: string; saved?: boolean };"); expect(keeper).toContain("JSON.stringify({ ...kept, at: Date.now() })");
  expect(words).toMatch(/Each tab also keeps the numbers of the bottle it is on/); expect(words).toMatch(/keeps them in its own name instead/);
});
it("the times on the page are the times in the code", () => {
  const store = readFileSync("src/lib/result-store.ts", "utf8");
  expect(store).toContain("RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000"); expect(words).toContain("7 days");
  expect(store).toContain("LABEL_TTL_SECONDS = 60 * 60"); expect(words).toContain("label reading for 1 hour");
  expect(readFileSync("src/lib/flip-store.ts", "utf8")).toContain("ttl = 600"); expect(words).toContain("for 10 minutes");
  expect(READ_CACHE_SECONDS).toBe(15 * 60); expect(words).toContain("readings for 15 minutes");
  // 24 hours in the database, then up to 24 more in one server's memory: the memory copy starts its own clock.
  expect(FDA_TTL_SECONDS).toBe(24 * 60 * 60); expect(words).toContain("up to 2 days");
  expect(readFileSync("src/lib/rate-limit.ts", "utf8")).toContain("PAID_SECONDS = 15 * 60"); expect(words).toContain("made from your photos is kept for 15 minutes");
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
