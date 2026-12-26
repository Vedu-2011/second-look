// Shows that a red answer stays on /check when the second photo doesn't work. Runs against a LOCAL build, with made-up
// server answers: node scripts/second-photo-screens.mjs <base url> <saved red answer .json> <pills photo> <out folder>
import fs from "node:fs";
import { chromium } from "playwright-core";
const [base, red, pills, out] = process.argv.slice(2);
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(base)) throw new Error("Local builds only.");
const label = "public/samples/pour/label.jpg", saved = JSON.parse(fs.readFileSync(red, "utf8")), title = saved.result.decision.title;
if (saved.result.decision.verdict !== "MISMATCH") throw new Error("Needs a red answer.");
const browser = await chromium.launch({ headless: true, args: ["--mute-audio"], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
let bad = 0;
const check = (name, ok) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", name); };
await Promise.all([[375, 812], [1440, 1000]].map(async ([width, height]) => {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  let n = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/read-label") return route.fulfill({ status: 502, json: { error: "We'll read your label together with the pills.", retryable: true } });
    if (path !== "/api/check-bottle") return route.fulfill({ status: 204 });
    n++;
    if (n === 1) return route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify(saved) + "\n" });
    await new Promise((r) => setTimeout(r, 1200));
    return route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify({ type: "error", retryable: true, message: "That took too long on our side." }) + "\n" });
  });
  const pick = async (file) => { await page.locator("input[type=file]").last().setInputFiles(file); await page.locator("main img").first().waitFor(); };
  const shown = async () => (await page.locator("main").innerText()).includes(title);
  const shot = (name) => page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
  await page.goto(`${base}/check`, { waitUntil: "networkidle" });
  await pick(label); await page.getByRole("button", { name: "Next: photo of the pills" }).click();
  await pick(pills); await page.getByRole("button", { name: "Check my pills", exact: true }).last().click();
  await page.getByText(title).first().waitFor(); check(`${width}: red answer`, true);
  await page.getByRole("button", { name: "Flip and snap again" }).first().click();
  check(`${width}: red shows while taking the second photo`, await shown());
  await pick(pills); await shot("again"); await page.getByRole("button", { name: "Check again" }).click();
  await page.getByRole("heading", { name: "Checking the pills we find" }).waitFor(); check(`${width}: red shows while checking`, await shown());
  await page.getByRole("button", { name: "Try again" }).waitFor({ timeout: 20000 });
  check(`${width}: red shows after the second photo failed`, await shown()); await shot("failed");
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(`${width}: nothing sticks out sideways`, wide <= 0);
  await page.getByRole("button", { name: "Back to my result" }).click();
  await page.getByRole("heading", { name: "Your whole-bottle photo check" }).waitFor(); check(`${width}: back to the red result`, await shown());
}));
await browser.close();
if (bad) process.exit(1);
