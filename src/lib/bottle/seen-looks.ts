// Every look at a pill of this bottle, in every photo of it. Which record a pill has to fit is sometimes known only later: a
// label without an NDC allows every maker's version, until a photo shows which one is in the bottle. From then on every earlier
// look is judged by that one too, so a pink pill in the first photo isn't gone because the second photo shows white ones.
// This can only ever take a green answer away.
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import { foreignPrint } from "./ai-flag";
import { speaksAgainstAll } from "./green-gate";
import type { BottlePill, BottleResult, SeenLook } from "./types";

export const lookOf = ({ imprintSides, imprintConfidence, colors, shape, guess, odd }: PillReading): SeenLook =>
  ({ imprintSides, imprintConfidence, colors, shape, ...(guess ? { guess } : {}), ...(odd ? { odd: true as const } : {}) });
/** How sure the reader was plays no part in what speaks against a pill, so it isn't kept, except for the print. */
const asReading = (look: SeenLook): PillReading => ({ colorConfidence: 0, shapeConfidence: 0, ...look, pillVisible: true });

/** Both lists, each different look once. */
export function withLooks(...lists: readonly (readonly SeenLook[])[]): SeenLook[] {
  const words = (l: SeenLook): string => JSON.stringify([l.imprintSides, l.colors, l.shape, l.guess ?? null, Boolean(l.odd)]);
  return [...new Map(lists.flat().map((l) => [words(l), l])).values()];
}
/** What was seen up to and with this photo. A result from before looks were kept still has its pills' own readings. */
export const looksIn = (result: BottleResult): readonly SeenLook[] => result.looks ?? result.pills.map((p) => lookOf(p.result.pill));

export const matchedIn = (pills: readonly BottlePill[]): Product[] => pills.flatMap((p) => (p.result.matchedProduct ? [p.result.matchedProduct] : []));
/** One of these looks fits none of the records the pills were matched to, in color, shape, name or print. False when none was matched. */
export function againstMatched(looks: readonly SeenLook[], matched: readonly Product[], labelName: string | null | undefined): boolean {
  if (!matched.length) return false;
  const prints = matched.flatMap((p) => (p.imprintRaw ? [p.imprintRaw] : []));
  return looks.some((look) => speaksAgainstAll(asReading(look), matched, labelName) || (prints.length > 0 && foreignPrint(look.imprintSides, prints)));
}
