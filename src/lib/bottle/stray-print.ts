// The look at the whole photo can read a pill the box finder missed. Such a print belongs to no numbered pill, so no pill
// can go red for it, but the bottle must not be called fine either. This can only ever take a green answer away.
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import { looksUnlike } from "./look-differs";
import { hasOtherMark } from "./print-proof";
import { hasPrint, listed, listedWhole, MATCH_LOOK } from "./two-readings";
import type { BottleDecision } from "./types";

const GREEN: ReadonlySet<BottleDecision["verdict"]> = new Set(["MATCH", "LOOKS_RIGHT"]);

/** A fair look at a print that is on no version of the label's medicine. */
export const strayReading = (reading: PillReading, versions: readonly string[]): boolean =>
  hasPrint(reading) && reading.imprintConfidence >= MATCH_LOOK && !listed(reading, versions);

/** A fair look at a print that is on no numbered pill and on no version of the label's medicine. */
export function hasStrayPrint(look: AiPhotoReading | null, placed: ReadonlySet<number>, versions: readonly string[]): boolean {
  return (look?.pills ?? []).some(({ x: _x, y: _y, ...rest }, i) => {
    void _x; void _y;
    const reading: PillReading = { ...rest, pillVisible: true };
    return !placed.has(i) && strayReading(reading, versions);
  });
}

/** The whole print of a listed version, with no point or other mark in it that this version doesn't have. */
const listedAsIs = (reading: PillReading, versions: readonly string[]): boolean =>
  versions.some((raw) => listedWhole(reading, [raw]) && !hasOtherMark(raw, "", reading.imprintSides));
/** Seen where no pill has a number. Only a fair look at the label's own print, all of it and in its own color and shape, can be let go. */
export const missedPill = (reading: PillReading, versions: readonly string[], products: readonly Product[]): boolean =>
  !hasPrint(reading) || reading.imprintConfidence < MATCH_LOOK || !listedAsIs(reading, versions) || looksUnlike(reading, products);

export function withStrayPrint(decision: BottleDecision, stray: boolean): BottleDecision {
  if (!stray || !GREEN.has(decision.verdict)) return decision;
  return { ...decision, verdict: "UNSURE", title: "We may have missed a pill.",
    instruction: "We saw something in the photo that may not be your label's medicine, and we couldn't tie it to a numbered pill. Look for a pill without a number, spread them out, and snap again.", asks: [], next: "pour_again" };
}
