// Pills that look the same and read the same can back each other's reading. A pill is still read by its OWN print: this
// only makes us surer of a print we already saw on it, and only when that print is on a listed version of the medicine.
import { IMPRINT_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import { differencesFrom, referenceOf, toleranceOf } from "./lookalike";
import { hasPrint, printKey, sameReading, standing } from "./two-readings";
import type { BottlePill, PillFeatures } from "./types";

type Read = { reading: PillReading; evidence?: BottlePill["doubleRead"]; note?: string; features?: PillFeatures; photo: PillReading | null };
/** Its own print must have been at least this legible. */
const OWN_PRINT = 0.5;
/** Below this the whole-photo look is only a guess at the print. */
const PHOTO_PRINT = 0.35;
/** One neighbour could share the same mistake. */
const MIN_NEIGHBOURS = 2;

export function neighbourSupport(pills: readonly Read[], versions: readonly string[]): Read[] {
  const sure = pills.filter((p) => p.features && p.evidence?.agreed && !p.evidence.partial && p.reading.imprintConfidence >= IMPRINT_MIN_CONFIDENCE);
  const looks = pills.flatMap((p) => (p.features ? [p.features] : []));
  return pills.map((p) => {
    const own = p.reading;
    if (!p.features || !hasPrint(own) || own.imprintConfidence < OWN_PRINT || own.imprintConfidence >= IMPRINT_MIN_CONFIDENCE) return p;
    // A reading of this pill that said something else, or a second look that failed, keeps it uncertain.
    if (p.evidence && (!p.evidence.agreed || p.evidence.failed)) return p;
    // Neighbours never stand in for a second look: the whole-photo look must have read the same print on THIS pill.
    if (!hasPrint(p.photo) || p.photo.imprintConfidence < PHOTO_PRINT || !sameReading(own, p.photo)) return p;
    // A listed print, and one with a number in it: a maker's name alone is on many medicines.
    if (!["whole", "side"].includes(standing(own, versions)) || !/\d/.test(printKey(own))) return p;
    const twins = sure.filter((q) => q !== p && printKey(q.reading) === printKey(own));
    if (twins.length < MIN_NEIGHBOURS) return p;
    const reference = referenceOf(twins.map((q) => q.features!));
    if (differencesFrom(p.features, reference, toleranceOf(looks, reference)).length) return p;
    return { ...p, reading: { ...own, imprintConfidence: IMPRINT_MIN_CONFIDENCE }, note: `Its own print was read once, and ${twins.length} pills that look the same read the same.` };
  });
}
