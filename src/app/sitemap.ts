import type { MetadataRoute } from "next";
import { SITE } from "@/lib/page-meta";
import { PUBLIC_PAGES } from "@/lib/public-pages";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((path) => ({ url: path === "/" ? SITE : `${SITE}${path}` }));
}
