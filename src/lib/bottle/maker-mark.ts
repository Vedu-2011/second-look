// One side of many pills shows only the maker's name ("Pfizer", "TEVA"), and that name is on many medicines. It fits the
// FDA record, but it can't tell two pills of one maker apart. So on its own it is "can't tell", unless pills in the same
// photo that look the same were confirmed by a print with a number. This can only ever take a match away.
import { compareImprint, tokenizeImprint } from "@/lib/match/imprint";
import { isConfirmed } from "./decide-bottle";
import { differencesFrom, FLOORS, referenceOf, toleranceOf } from "./lookalike";
import type { BottlePill } from "./types";

/** One neighbour could be the same wrong medicine. */
const MIN_NEIGHBOURS = 2;
const REASON = "This side shows only letters that can be on more than one medicine, like a maker's name. The other side should say more.";

const lettersOf = (text: string): string => text.toUpperCase().replace(/[^A-Z]/g, "");
/** The medicine's own name printed on the pill does say what it is. */
function saysTheMedicine(pill: BottlePill): boolean {
  const { matchedProduct, label } = pill.result, print = lettersOf(pill.result.pill.imprintSides.join(""));
  const names = [matchedProduct?.brand, matchedProduct?.title, label.drugName].flatMap((name) => (name ?? "").split(/\s+/)).map(lettersOf);
  return names.some((name) => name.length >= 4 && print.includes(name));
}
function makerOnly(pill: BottlePill): boolean {
  const raw = pill.result.matchedProduct?.imprintRaw, sides = pill.result.pill.imprintSides;
  return Boolean(raw) && !tokenizeImprint(sides).some((token) => /\d/.test(token)) && compareImprint(raw, sides, false).partial && !saysTheMedicine(pill);
}

export function withoutMakerOnlyMatches(pills: readonly BottlePill[]): BottlePill[] {
  const numbered = pills.filter((p) => isConfirmed(p) && p.features && !makerOnly(p));
  const looks = pills.flatMap((p) => (p.features ? [p.features] : []));
  const backed = (p: BottlePill): boolean => {
    if (!p.features || numbered.length < MIN_NEIGHBOURS) return false;
    const reference = referenceOf(numbered.map((q) => q.features!));
    return !differencesFrom(p.features, reference, looks.length ? toleranceOf(looks, reference) : FLOORS).length;
  };
  return pills.map((p) => (isConfirmed(p) && makerOnly(p) && !backed(p)
    ? { ...p, result: { ...p.result, verdict: "UNSURE" as const, matchedProduct: null, reasons: [REASON, ...p.result.reasons] } }
    : p));
}
