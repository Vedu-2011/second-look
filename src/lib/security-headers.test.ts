import { expect, it } from "vitest";
import config from "../../next.config";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { pageMeta, SITE } from "./page-meta";
import { securityHeaders } from "./security-headers";

it("every address gets the protective headers and none names the server software", async () => {
  expect(config.poweredByHeader).toBe(false);
  const rules = await config.headers!();
  expect(rules.map((r) => r.source)).toEqual(["/:path*"]);
  const sent = Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]));
  for (const part of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'", "connect-src 'self'"]) expect(sent["Content-Security-Policy"].split("; ")).toContain(part);
  expect(sent["X-Content-Type-Options"]).toBe("nosniff");
  expect(sent["X-Frame-Options"]).toBe("DENY");
  expect(sent["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  expect(sent["Permissions-Policy"]).toContain("camera=()");
});
it("the live site's script rule names no outside host and no eval", () => {
  const script = securityHeaders(false)[0].value.split("; ").find((d) => d.startsWith("script-src"));
  expect(script).toBe("script-src 'self' 'unsafe-inline'");
});
it("the sitemap lists public pages only, and robots.txt points to it without naming private paths", () => {
  const urls = sitemap().map((p) => p.url);
  expect(urls).toContain(`${SITE}/privacy`);
  expect(new Set(urls).size).toBe(urls.length);
  expect(urls.join(" ")).not.toMatch(/result|labels|style|one-pager|api|dev/);
  expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE}/sitemap.xml` });
});
it("a page's canonical address has no query and its share card keeps the picture", () => {
  const meta = pageMeta({ title: "T", description: "D", path: "/type" });
  expect(meta.alternates).toEqual({ canonical: "/type" });
  expect(meta.openGraph).toMatchObject({ title: "T · Second Look", images: [{ url: "/social-card.png" }] });
  expect(meta.robots).toBeUndefined();
  expect(pageMeta({ title: "T", description: "D", path: "/labels", index: false }).robots).toEqual({ index: false, follow: false });
});
