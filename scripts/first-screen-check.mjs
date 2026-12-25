// Runs the try-the-sample flow and axe on the changed pages, at 375x812 and 1280x760. Any /api call is blocked and counts as a fail.
// CHROME_PATH=<playwright browser> node scripts/first-screen-check.mjs <base url>
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
const base = process.argv[2];
const axe = readFileSync(new URL("../node_modules/axe-core/axe.min.js", import.meta.url), "utf8");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ["--mute-audio"] });
let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", text); };
try {
  for (const [width, height] of [[375, 812], [1280, 760]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", bypassCSP: true });
    const page = await context.newPage(), api = [], errors = [];
    await page.route("**/api/**", (route) => { api.push(route.request().url()); return route.abort(); });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const runAxe = async (name) => {
      await page.evaluate(axe);
      const found = await page.evaluate(async () => (await window.axe.run()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`));
      say(!found.length, `${width} axe ${name} ${found.join(" | ")}`);
    };
    await page.goto(base, { waitUntil: "load" });
    const words = await page.locator(".home-hero").innerText();
    say(words.includes("Snap your label, pour out your pills, take one photo."), `${width} hero words`);
    say(words.includes("Saved example"), `${width} hero says it is a saved example`);
    const ring = await page.locator('[data-pour-ring="wrong"]').first().boundingBox();
    say(ring && ring.y + ring.height < height, `${width} red ring is on the first screen (bottom at ${Math.round(ring.y + ring.height)} of ${height})`);
    const looks = await page.locator(".home-hero .home-actions a").evaluateAll((all) => all.map((a) => { const s = getComputedStyle(a); return [s.backgroundColor, s.color, s.fontSize, s.fontWeight, a.offsetHeight].join(); }));
    say(looks.length === 2 && looks[0] === looks[1], `${width} both buttons look the same`);
    say(await page.locator(".site-header").evaluate((h) => { const s = getComputedStyle(h); return s.backgroundColor === "rgb(255, 255, 255)" && s.backdropFilter === "none"; }), `${width} menu is solid`);
    await runAxe("/");
    await page.locator(".home-hero").getByRole("link", { name: "Try a sample" }).click();
    await page.waitForURL("**/samples/pour");
    const main = page.locator("main");
    await main.getByText("Pill 5 doesn't match your label.").first().waitFor();
    const verdict = await main.getByText("Pill 5 doesn't match your label.").first().boundingBox();
    say(verdict.y + verdict.height < height, `${width} the answer shows without scrolling`);
    say((await main.innerText()).includes("This doesn't replace your pharmacist."), `${width} safety line is there`);
    const pill = main.getByRole("button", { name: /pill 5/i }).first();
    await pill.click();
    const row = await page.evaluate(() => document.activeElement?.innerText ?? "");
    say(row.startsWith("Pill 5") && row.includes("Doesn't match"), `${width} tapping pill 5 opens its Doesn't match reading`);
    await main.getByText("FDA evidence and comparison").first().click();
    await runAxe("/samples/pour");
    for (const path of ["/samples", "/samples/mismatch"]) { await page.goto(base + path, { waitUntil: "load" }); await page.locator("main h1").first().waitFor(); await runAxe(path); }
    say((await page.locator("main").innerText()).includes("We can't tell"), `${width} the unclear photo still says We can't tell`);
    say(!api.length, `${width} no /api call ${api.join(" ")}`);
    say(!errors.length, `${width} no page errors ${errors.join(" | ")}`);
    await context.close();
  }
} finally { await browser.close(); }
console.log(bad ? `${bad} FAILED` : "ALL PASS");
process.exitCode = bad ? 1 : 0;
