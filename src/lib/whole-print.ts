// "Check one pill" and the typed form look at one pill, with nothing beside it to back it up. Half of a print fits many
// medicines ("93" is a whole maker), so there a match needs every piece the FDA record lists. In a whole bottle the other
// pills and the bottle's own rules decide that instead. This can only ever take a match away.
import { alikeOnly, hasStrangeMark, nearlyReason, pointDiffers } from "./bottle/print-proof";
import type { CheckResult } from "./check-service";
import { compareImprint, normalizeToken } from "./match/imprint";
import { isPositive, withoutMatch } from "./no-match";

const HALF_SEEN = "One side fits the FDA record, but the record lists more print and we haven't seen it.";
const POINT_DIFFERS = "The point in the number isn't where the FDA record has it, and that can be another strength or another medicine.";
const BOTH_SIDES = 2;

/** The FDA's sides with a repeated one counted once: "L484;L484" is one print once both sides of the pill were seen. */
const distinctSides = (raw: string): string[] => raw.split(";").filter((side, i, all) => all.findIndex((s) => normalizeToken(s) === normalizeToken(side)) === i);

/** What is wrong with the print this match rests on, or null when it is the FDA record's own print, all of it. */
function doubtAbout(raw: string, { matchedProduct, pill }: CheckResult): string | null {
  const needed = pill.viewCount === BOTH_SIDES ? distinctSides(raw) : raw;
  if (pointDiffers(raw, matchedProduct?.title ?? "", pill.imprintSides)) return POINT_DIFFERS;
  if (alikeOnly(raw, pill.imprintSides) || hasStrangeMark(raw, pill.imprintSides)) return nearlyReason(raw, pill.imprintSides);
  return compareImprint(needed, pill.imprintSides).partial ? HALF_SEEN : null;
}

export function requireWholePrint(result: CheckResult): CheckResult {
  const raw = result.matchedProduct?.imprintRaw, doubt = raw && isPositive(result) ? doubtAbout(raw, result) : null;
  return doubt ? withoutMatch(result, doubt, true) : result;
}
