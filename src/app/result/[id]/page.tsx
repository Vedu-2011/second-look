import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BottleResults, SavedReading } from "@/components/bottle-results";
import { TookOut } from "@/components/took-out";
import { ResultView } from "@/components/result-view";
import { SavedNotice } from "@/components/saved-notice";
import { isPositive } from "@/lib/no-match";
import { pageMeta } from "@/lib/page-meta";
import { getBottleResult, getResult } from "@/lib/result-store";
import { wasFine } from "@/lib/bottle/display";
import { numberOf, pillNow, pourNow } from "@/lib/saved-check";

export async function generateMetadata({ params }: PageProps<"/result/[id]">): Promise<Metadata> {
  const { id } = await params;
  return pageMeta({ title: "Shared check result", description: "One saved Second Look check. It deletes itself after seven days.", path: `/result/${encodeURIComponent(id)}`, index: false });
}
export const instant = false;

export default async function ResultPage({ params }: PageProps<"/result/[id]">) {
  await connection();
  const { id } = await params, servedAt = new Date().toISOString(), box = "mx-auto w-full max-w-[52rem] px-5 pt-8 sm:px-8 sm:pt-12";
  const bottle = await getBottleResult(id);
  if (bottle) {
    // Earlier photos of other pills from the same bottle, by the ids this server stored with the result.
    const earlier = await Promise.all((bottle.result.photos ?? []).map(async (photoId) => ({ id: photoId, result: (await getBottleResult(photoId))?.result ?? null })));
    const entries = [...earlier, { id, result: bottle.result }], known = entries.flatMap((e) => (e.result ? [e.result] : []));
    const state = await pourNow(id, bottle, known.slice(0, -1)), page = { id, bottle: numberOf(bottle.bottle?.shelf), now: state.now };
    return <div className={box}><h1 className="mb-6 text-3xl font-bold">A saved whole-bottle check</h1><SavedNotice page={page} state={state} checkedAt={bottle.createdAt} servedAt={servedAt} />
      <div className="mt-8 space-y-4">{known.every(wasFine) ? known.map((result, i) => <SavedReading key={i} result={result} />) : <BottleResults saved entries={entries} />}</div></div>;
  }
  const stored = await getResult(id);
  if (!stored) notFound();
  const state = await pillNow(id, stored), { label } = stored.result;
  return <div className={box}><h1 className="mb-6 text-3xl font-bold">A saved check of one pill</h1><SavedNotice page={{ id, bottle: numberOf(stored.shelf), now: state.now }} state={state} checkedAt={stored.createdAt} servedAt={servedAt} />
    <div className="mt-8">{isPositive(stored.result)
      ? <div className="rounded-[var(--radius-card)] bg-foil p-5 text-lg sm:p-6"><p className="font-semibold">What was checked</p><p className="mt-2">One pill, against a label for {[label.drugName, label.strength].filter(Boolean).join(" ") || "one medicine"}. The photos themselves weren&apos;t kept.</p>{stored.result.tookOut && <TookOut plain />}</div>
      : <ResultView result={stored.result} explanation={stored.explanation} />}</div></div>;
}
