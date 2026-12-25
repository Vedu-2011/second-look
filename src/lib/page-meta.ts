import type { Metadata } from "next";

export const SITE = "https://getsecondlook.vercel.app";
const CARD = { url: "/social-card.png", width: 1200, height: 630, alt: "Is this the right pill? An FDA-record pill drawing beside Second Look’s amber bottle mark." };

/** One page's title, description, single canonical address (never with a query) and share card. */
export function pageMeta({ title, description, path, index = true }: { title?: string; description: string; path: `/${string}`; index?: boolean }): Metadata {
  const shared = title ? `${title} · Second Look` : "Second Look: is this the right pill?";
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: path },
    // A page's openGraph replaces the layout's whole object, so everything is repeated here.
    openGraph: { title: shared, description, type: "website", siteName: "Second Look", url: path, images: [CARD] },
    twitter: { card: "summary_large_image", title: shared, description, images: [CARD.url] },
    ...(index ? {} : { robots: { index: false, follow: false } }),
  };
}
