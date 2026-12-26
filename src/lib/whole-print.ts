// "Check one pill" and the typed form look at one pill, with nothing beside it to back it up. Half of a print fits many
// medicines ("93" is a whole maker), so there a match needs every piece the FDA record lists. In a whole bottle the other
// pills and the bottle's own rules decide that instead. This can only ever take a match away.
import { pointDiffers } from "./bottle/print-proof";
import type { CheckResult } from "./check-service";
import { compareImprint, normalizeToken } from "./match/imprint";

const POSITIVE: ReadonlySet<CheckResult["verdict"]> = new Set(["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"]);
const HALF_SEEN = "One side fits the FDA record, but the record lists more print and we haven't seen it.";
const POINT_DIFFERS = "The point in the number isn't where the FDA record has it, and that can be another strength or another medicine.";
const BOTH_SIDES = 2;

/** The FDA's sides with a repeated one counted once: "L484;L484" is one print once both sides of the pill were seen. */
const distinctSides = (raw: string): string[] => raw.split(";").filter((side, i, all) => all.findIndex((s) => normalizeToken(s) === normalizeToken(side)) === i);

export function requireWholePrint(result: CheckResult): CheckResult {
  const raw = result.matchedProduct?.imprintRaw;
  if (!POSITIVE.has(result.verdict) || !raw) return result;
  const needed = result.pill.viewCount === BOTH_SIDES ? distinctSides(raw) : raw;
  const point = pointDiffers(raw, result.matchedProduct?.title ?? "", result.pill.imprintSides);
  if (!point && !compareImprint(needed, result.pill.imprintSides).partial) return result;
  return {
    ...result,
    verdict: "UNSURE",
    matchedProduct: null,
    matchingListings: null,
    features: result.features.map((f) => (f.name === "Imprint" ? { ...f, result: "unsure" as const } : f)),
    evidence: result.evidence.filter((e) => e.role !== "matched"),
    reasons: [point ? POINT_DIFFERS : HALF_SEEN, ...result.reasons.filter((reason) => !/match/i.test(reason))],
  };
}
