// A saved or shared result page tells what one check showed on one day. The bottle may have changed since, so that page never
// says a pill is fine, whatever the answer was. And when another check of the same bottle came out red, or without a clear
// answer, the page says that instead. The notes of the bottle's other checks are asked for each time the page is opened.
import { wasFine } from "./bottle/display";
import type { BottleResult } from "./bottle/types";
import { isPositive } from "./no-match";
import { bottleNotes, type StoredBottleResult, type StoredResult } from "./result-store";

export type SavedNow = {
  /** "red": this check, or another one of the same bottle, found a wrong pill. "doubt": one of them couldn't tell. "new": only a new check can say. */
  now: "red" | "doubt" | "new";
  /** That comes from another check, not from the one on this page. */
  elsewhere: boolean;
  /** The other checks couldn't be looked up. */
  unknown?: true;
};
/** The servers' clocks don't have to agree to the second. No two answers about one bottle come this close together. */
const CLOCKS_MS = 5_000;

export async function savedNow(own: "red" | "doubt" | "fine", saved: { id: string; createdAt: string; names: readonly string[] }): Promise<SavedNow> {
  const asked = await Promise.all(saved.names.map(bottleNotes)), notes = asked.flatMap((one) => one.notes).filter((note) => note.id !== saved.id);
  const unknown = asked.some((one) => !one.complete) ? { unknown: true as const } : {};
  if (own === "red") return { now: "red", elsewhere: false };
  if (notes.some((note) => note.open?.red || note.said === "red")) return { now: "red", elsewhere: true };
  const later = Date.parse(saved.createdAt) - CLOCKS_MS;
  // A question or a look that didn't fit stays with the bottle. A plain "can't tell" only speaks about the answers before it. A check that never ended may have seen anything.
  const doubt = notes.some((note) => note.running || note.open?.held || note.open?.question || ((note.said || note.open?.unread) && (note.at ?? 0) > later));
  if (doubt) return { now: "doubt", elsewhere: own === "fine", ...unknown };
  return { now: own === "doubt" ? "doubt" : "new", elsewhere: false, ...unknown };
}

/** `earlier`: the other photos on the same page. */
export const pourNow = (id: string, stored: StoredBottleResult, earlier: readonly BottleResult[] = []): Promise<SavedNow> => {
  const all = [...earlier, stored.result], names = [stored.bottle?.shelf, stored.bottle?.first].flatMap((name) => (name ? [name] : []));
  return savedNow(all.some((one) => one.decision.verdict === "MISMATCH") ? "red" : all.every(wasFine) ? "fine" : "doubt", { id, createdAt: stored.createdAt, names });
};
export const pillNow = (id: string, stored: StoredResult): Promise<SavedNow> =>
  savedNow(stored.result.verdict === "MISMATCH" ? "red" : isPositive(stored.result) ? "fine" : "doubt", { id, createdAt: stored.createdAt, names: stored.shelf ? [stored.shelf] : [] });

/** The bottle's own number, for a new check that starts from the saved page. */
export const numberOf = (shelf: string | undefined): string | undefined => (shelf?.startsWith("bottle-") ? shelf.slice("bottle-".length) : undefined);
