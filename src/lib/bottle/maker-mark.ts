// One side of many pills shows only the maker's mark: a name ("Pfizer"), or a number ("93" is on hundreds of Teva pills).
// It fits the FDA record, but it can't tell two pills of one maker apart, and neither can a strength like "500". So on
// its own it is "can't tell". Pills around it that look the same don't change that: the wrong medicine can look the same
// too. The bottle can still say "these look like your medicine" (consensus.ts). This can only ever take a match away.
import { compareImprint, tokenizeImprint } from "@/lib/match/imprint";
import type { Product } from "@/lib/fda/types";
import { isConfirmed } from "./decide-bottle";
import type { BottlePill } from "./types";

/** One or two characters are on far too many pills to name one. */
const TOO_SHORT = 2;
/** The first four digits of a product code say who made it: 0093-2263 is Teva, and Teva stamps "93". */
const MAKER_DIGITS = 4;
const REASON = "This side shows only something that can be on more than one medicine, like a maker's name or number. The other side should say more.";

const lettersOf = (text: string): string => text.toUpperCase().replace(/[^A-Z]/g, "");
/** The medicine's own name printed on the pill does say what it is. */
function saysTheMedicine(pill: BottlePill): boolean {
  const { matchedProduct, label } = pill.result, print = lettersOf(pill.result.pill.imprintSides.join(""));
  const names = [matchedProduct?.brand, matchedProduct?.title, label.drugName].flatMap((name) => (name ?? "").split(/\s+/)).map(lettersOf);
  return names.some((name) => name.length >= 4 && print.includes(name));
}
const isMakerNumber = (token: string, { ndc9, productCode }: Product): boolean =>
  [ndc9.split("-")[0], productCode.slice(0, MAKER_DIGITS), productCode.slice(0, MAKER_DIGITS + 1)].some((code) => code.replace(/^0+/, "") === token);
const strengthsIn = (text: string): string[] => (text.replace(/,(?=\d)/g, "").match(/\d+(?:\.\d+)?/g) ?? []).map((n) => n.replace(".", ""));

/** "VGR 50" is one piece of the FDA print ("VGR50"), read with a space in it. */
const wholePieces = (raw: string, sides: readonly string[]): string[] => {
  const joined = sides.map((side) => tokenizeImprint([side]).join(""));
  return tokenizeImprint(raw).filter((token) => joined.includes(token));
};

const inOrder = (tokens: readonly string[]): string => [...tokens].sort().join("|");

/** Everything read on this pill could be on another medicine too. */
function saysTooLittle(pill: BottlePill): boolean {
  const product = pill.result.matchedProduct, sides = pill.result.pill.imprintSides, tokens = tokenizeImprint(sides);
  if (!product?.imprintRaw || saysTheMedicine(pill)) return false;
  const strengths = strengthsIn(`${product.title ?? ""} ${pill.result.label.strength ?? ""}`);
  if (tokens.every((token) => isMakerNumber(token, product)) || tokens.every((token) => strengths.includes(token))) return true;
  // With so few characters, how they are split is part of the print: "L1" and "L" + "1" are two medicines.
  if (tokens.join("").length <= TOO_SHORT && inOrder(tokens) !== inOrder(tokenizeImprint(product.imprintRaw))) return true;
  return compareImprint(product.imprintRaw, sides, false).partial &&
    [...tokens, ...wholePieces(product.imprintRaw, sides)].every((token) => !/\d/.test(token) || token.length <= TOO_SHORT || isMakerNumber(token, product) || strengths.includes(token));
}

export function withoutMakerOnlyMatches(pills: readonly BottlePill[]): BottlePill[] {
  return pills.map((p) => (isConfirmed(p) && saysTooLittle(p)
    ? { ...p, result: { ...p.result, verdict: "UNSURE" as const, matchedProduct: null, reasons: [REASON, ...p.result.reasons] } }
    : p));
}
