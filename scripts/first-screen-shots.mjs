// Pictures of the first screen and samples at phone and laptop size. No AI calls. Usage: node scripts/first-screen-shots.mjs <base> <out dir> [path=name ...]
import { chromium } from "playwright-core";
const [base, out, ...pages] = process.argv.slice(2);
const list = pages.map((p) => p.split("="));
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ["--mute-audio"] });
try {
  await Promise.all([[375, 812], [1280, 760]].map(async ([width, height]) => {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    // A picture never starts a paid check.
    await page.route("**/api/**", (route) => route.abort());
    for (const [path, name] of list) {
      await page.goto(base + path, { waitUntil: "load", timeout: 90_000 });
      await page.waitForTimeout(1200);
      await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
      await page.screenshot({ path: `${out}/${name}-${width}.png` });
      if (name.includes("samples") || name.includes("pour")) await page.screenshot({ path: `${out}/${name}-${width}-full.png`, fullPage: true });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      console.log(name, width, wide > 0 ? `SCROLLS SIDEWAYS ${wide}px` : "ok");
    }
    // The menu over a heading, part-way down the home page.
    await page.goto(base + "/", { waitUntil: "load" });
    await page.evaluate(() => { const h = document.querySelector(".stat-band h2"); scrollTo(0, h.getBoundingClientRect().top + scrollY - 20); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/menu-over-heading-${width}.png` });
  }));
} finally { await browser.close(); }
