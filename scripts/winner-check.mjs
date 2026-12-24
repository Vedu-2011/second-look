// Checks the first screen: one tap gives the wrong-pill result, no paid API call, no sideways scroll, axe clean.
// CHROME_PATH=<playwright browser> node scripts/winner-check.mjs <base url> <out dir>
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const [, , base, out] = process.argv;
const axe = readFileSync(new URL("../node_modules/axe-core/axe.min.js", import.meta.url), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", text); };
await Promise.all([[1440, 900], [375, 812]].map(async ([w, h]) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const api = [], errors = [];
  page.on("request", (r) => r.url().includes("/api/") && api.push(r.url()));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const runAxe = async (name) => {
    await page.waitForTimeout(400);
    await page.evaluate(axe);
    const found = await page.evaluate(async () => (await window.axe.run()).violations.map((v) => `${v.id} ${v.nodes[0].target} ${v.nodes[0].failureSummary}`));
    say(!found.length, `${w} axe ${name} ${found.join(" | ")}`);
  };
  await page.goto(base, { waitUntil: "networkidle" });
  const result = page.locator("#home-result");
  say((await result.innerText()).includes("Matches"), `${w} opens on Matches`);
  await runAxe("home");
  const start = Date.now();
  await page.getByRole("button", { name: "Try the wrong pill" }).click();
  await result.getByText("Doesn't match").waitFor();
  const took = Date.now() - start;
  say(await result.locator("img").count() === 0, `${w} wrong pill in ${took} ms, no photo beside it`);
  const spoken = await page.locator(".home-hero > p[role=status]").innerText();
  say(spoken.startsWith("Doesn't match") && !(await result.locator("[role=status]").count()), `${w} screen readers hear it once: ${spoken}`);
  say(await result.locator('a[href*="dailymed"]').count() === 2, `${w} both pills link to their FDA label`);
  const note = await result.locator(".home-note").boundingBox();
  say(note.y + note.height < h, `${w} the "not a photo" note is on screen`);
  const top = await result.locator(".verdict-title").boundingBox();
  say(top.y + top.height < h, `${w} the answer is on screen without scrolling`);
  await runAxe("home after tap");
  await page.screenshot({ path: `${out}/new-wrong-${w}.jpg`, type: "jpeg", quality: 75 });
  await page.getByRole("button", { name: "Put the right pill back" }).click();
  await result.getByText("Matches", { exact: true }).waitFor();
  await page.getByRole("link", { name: "See the full check" }).click();
  await page.waitForURL("**/samples/match");
  say((await page.locator(".result-view").innerText()).includes("Matches"), `${w} full check opens`);
  await runAxe("sample page");
  for (const path of ["/samples", "/check", "/type", "/research", "/sources"]) {
    await page.goto(base + path, { waitUntil: "networkidle" });
    say(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} ${path} no sideways scroll`);
    await runAxe(path);
  }
  say(!api.length, `${w} no API calls ${api}`);
  say(!errors.length, `${w} no console errors ${errors.join(" | ").slice(0, 300)}`);
}));
await browser.close();
console.log(bad ? `${bad} FAILED` : "ALL PASS");
process.exit(bad ? 1 : 0);
