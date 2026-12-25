/* eslint-disable @next/next/no-img-element */
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { BottleResultView } from "@/components/bottle-result";
import { ButtonLink } from "@/components/button";
import { formatDate } from "@/lib/fda/fixtures";
import { pageMeta } from "@/lib/page-meta";
import { POUR_SAMPLE } from "@/lib/pour-sample";

export const metadata = pageMeta({ title: `Sample: ${POUR_SAMPLE.title}`, description: "A saved check of real pills poured out of one bottle: nine match the made-up label, and one doesn't.", path: POUR_SAMPLE.path });

export default function PourSamplePage() {
  const { title, photos, result, savedOn } = POUR_SAMPLE;
  return (
    <div className="mx-auto w-full max-w-[52rem] px-5 pt-8 sm:px-8 sm:pt-12">
      <Link href="/samples" className="inline-flex min-h-12 items-center gap-2 rounded-full text-base font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden />
        All sample bottles
      </Link>
      <h1 className="mt-2 text-4xl font-bold tracking-[-0.025em] text-ink">{title}</h1>
      <p className="mt-3 text-lg text-pretty text-ink-soft">
        Saved example from a real check on {formatDate(savedOn)}. The pills are real. The label is made up.
      </p>
      <div className="mt-8">
        <BottleResultView result={result} photo={photos.pills} />
      </div>
      <section aria-labelledby="pour-label" className="mt-12">
        <h2 id="pour-label" className="text-2xl font-bold">The label in this example</h2>
        <img src={photos.label} alt="Made-up pharmacy label for metformin HCl 1,000 mg tablets" className="mt-4 w-full rounded-[var(--radius-photo)] bg-foil" />
      </section>
      <div className="mt-8"><ButtonLink href="/check">Check your own pills</ButtonLink></div>
    </div>
  );
}
