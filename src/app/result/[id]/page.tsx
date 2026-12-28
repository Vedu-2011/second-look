import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { KeepSavedRed } from "@/components/keep-saved-red";
import { ResultView } from "@/components/result-view";
import { BottleResults } from "@/components/bottle-results";
import { pageMeta } from "@/lib/page-meta";
import { getBottleResult, getResult } from "@/lib/result-store";

export async function generateMetadata({ params }: PageProps<"/result/[id]">): Promise<Metadata> {
  const { id } = await params;
  return pageMeta({ title: "Shared check result", description: "One saved Second Look check. It deletes itself after seven days.", path: `/result/${encodeURIComponent(id)}`, index: false });
}
export const instant = false;

export default async function ResultPage({ params }: PageProps<"/result/[id]">) {
  await connection();
  const { id } = await params;
  const bottle = await getBottleResult(id);
  if (bottle) {
    // Earlier photos of other pills from the same bottle, by the ids this server stored with the result.
    const earlier = await Promise.all((bottle.result.photos ?? []).map(async (photoId) => ({ id: photoId, result: (await getBottleResult(photoId))?.result ?? null })));
    const red = [bottle.result, ...earlier.map((e) => e.result)].some((r) => r?.decision.verdict === "MISMATCH");
    return <div className="mx-auto w-full max-w-[52rem] px-5 pt-8 sm:px-8 sm:pt-12">{red && <KeepSavedRed id={id} />}<h1 className="mb-6 text-3xl font-bold">Shared whole-bottle photo check</h1><BottleResults entries={[...earlier, { id, result: bottle.result }]} /></div>;
  }
  const stored = await getResult(id);
  if (!stored) notFound();
  return <div className="mx-auto w-full max-w-[52rem] px-5 pt-8 sm:px-8 sm:pt-12">{stored.result.verdict === "MISMATCH" && <KeepSavedRed id={id} />}<p className="text-sm font-semibold text-ink-soft">Shared Second Look result</p><h1 className="mt-2 text-4xl font-bold tracking-[-0.025em] text-ink">A saved check</h1><p className="mt-3 text-lg text-ink-soft">Photos are not stored. This page keeps the FDA-backed reading and verdict for seven days.</p><div className="mt-8"><ResultView result={stored.result} explanation={stored.explanation} /></div></div>;
}
