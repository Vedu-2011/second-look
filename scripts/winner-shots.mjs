// Screenshots for the winner-pattern pass. Playwright's own headless browser only.
// node scripts/winner-shots.mjs <base url> <out dir> <prefix> [full] [path ...]
import { chromium } from "playwright-core";
const [, , base, out, prefix, mode, ...paths] = process.argv;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const [w, h] of [[1440, 900], [375, 812]]) {
  for (const path of paths.length ? paths : ["/"]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 60000 }).catch((e) => console.log("slow", path, e.message.slice(0, 80)));
    await page.waitForTimeout(1200);
    const name = `${prefix}${path === "/" ? "" : path.replace(/[^a-z0-9]+/gi, "-")}-${w}.jpg`;
    await page.screenshot({ path: `${out}/${name}`, type: "jpeg", quality: 75, fullPage: mode === "full" });
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(name, "sideways px", sideways);
    await page.close();
  }
}
await browser.close();
