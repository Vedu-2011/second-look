// A pill can carry a print that reads like the label's and still be another pill. When the look at the whole photo saw a
// color or a shape that the FDA record doesn't have, that is kept as a doubt. It can only ever take a green answer away.
import { compareFdaColors, normalizeColor, type ColorWord } from "@/lib/match/color";
import { compareShapes, normalizeShape, shapeFromCode } from "@/lib/match/shape";
import type { Product } from "@/lib/fda/types";
import { COLOR_MIN_CONFIDENCE, SHAPE_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import { hasOtherMark } from "./print-proof";
import type { BottlePill } from "./types";

export type AppearanceDifference = { color: boolean; shape: boolean };
/** What a fairly sure reading saw that this FDA record doesn't have. */
export function appearanceDifference(reading: PillReading, product: Product): AppearanceDifference {
  const colors = reading.colors.map(normalizeColor).filter((c): c is ColorWord => Boolean(c));
  return {
    color: reading.colorConfidence >= COLOR_MIN_CONFIDENCE && compareFdaColors(product, colors) === "different",
    shape: reading.shapeConfidence >= SHAPE_MIN_CONFIDENCE && compareShapes(shapeFromCode(product.shapeCode), normalizeShape(reading.shape)) === "different",
  };
}
/** The reading looks like none of these records. False when there is no record to compare with. */
export const looksUnlike = (reading: PillReading, products: readonly Product[]): boolean =>
  products.length > 0 && products.every((p) => { const { color, shape } = appearanceDifference(reading, p); return color || shape; });

/** The records the pills in this photo were matched to, or the label's own when none was. */
export function productsIn(pills: readonly BottlePill[]): Product[] {
  const matched = pills.flatMap((p) => (p.result.matchedProduct ? [p.result.matchedProduct] : []));
  return matched.length ? matched : pills.flatMap((p) => (p.result.labelProduct ? [p.result.labelProduct] : [])).slice(0, 1);
}

const PEER_DOUBT = "This pill looked like another color or shape than the pills that match your label, so we can't be sure of it.";
const DOUBT = "In the whole photo this pill looked like another color or shape than the FDA record says, so we can't be sure of it.";
/**
 * A label without an NDC has no single record to compare a pill with, so the records of the pills that did match stand in.
 * `looks` are the whole-photo readings, in the order of the pills. Never touches a match or a red.
 */
export function withPeerDoubt(pills: readonly BottlePill[], looks: readonly (PillReading | null | undefined)[]): BottlePill[] {
  const matched = pills.flatMap((p) => (p.result.matchedProduct ? [p.result.matchedProduct] : []));
  return pills.map((p, i) => {
    if (p.result.labelProduct || p.result.verdict !== "UNSURE" || ![p.result.pill, looks[i]].some((r) => r && looksUnlike(r, matched))) return p;
    return { ...p, openPrint: true, result: { ...p.result, reasons: [PEER_DOUBT, ...p.result.reasons] } };
  });
}
const MARK_DOUBT = "In the whole photo the number on this pill had another mark in it than the FDA record says, so we can't be sure of it.";
/** A look below this is a guess, and a guess can't argue. */
const CAN_ARGUE = 0.4;
/** Why the look at the whole photo speaks against this record, or null. */
function doubtFrom(look: PillReading, product: Product): string | null {
  if (looksUnlike(look, [product])) return DOUBT;
  return look.imprintConfidence >= CAN_ARGUE && hasOtherMark(product.imprintRaw ?? "", product.title ?? "", look.imprintSides) ? MARK_DOUBT : null;
}
/** A pill that the whole-photo look saw in another color or shape, or with another number, is "can't tell", never a match and never "looks the same". */
export function withLookDoubt(pill: BottlePill, look: PillReading | null | undefined): BottlePill {
  const { result } = pill, product = result.matchedProduct ?? result.labelProduct;
  const doubt = look && product && result.verdict !== "MISMATCH" ? doubtFrom(look, product) : null;
  if (!doubt) return pill;
  return { ...pill, openPrint: true, result: { ...result, verdict: "UNSURE", matchedProduct: null, matchingListings: null, identifiedAs: null, reasons: [doubt, ...result.reasons] } };
}
