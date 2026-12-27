// A match in a bottle must rest on the characters that are really on the label's medicine. The shared engine lets
// look-alike characters stand in for each other (B for 8, L for 1), and it leaves out the point in 2.5. Real pills of
// other medicines differ from the label's in just that way: "850" is metformin and "B50" is bicalutamide. So here such a
// print is "can't tell". This can only ever take a match away.
import type { CheckResult } from "@/lib/check-service";
import { compareImprint, displayImprint, inRecordSpelling, tokenizeImprint } from "@/lib/match/imprint";

const CONFIRMED: ReadonlySet<string> = new Set(["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"]);
const DECIMAL = /\d+\.\d+/g;
const decimalsIn = (text: string): string[] => text.match(DECIMAL) ?? [];
const withoutPoint = (decimal: string): string => decimal.replace(".", "");

/** "2.5" is in the record as it is, or as the two pieces the FDA often writes it in ("LUPIN;2;5"). */
function listsDecimal(raw: string, decimal: string): boolean {
  const tokens = tokenizeImprint(raw), [whole, part] = decimal.split(".");
  return decimalsIn(raw).includes(decimal) || tokens.some((token, i) => token === whole && tokens[i + 1] === part);
}

/** "12;5" and "2;5" are how the FDA often writes 12.5 and 2.5. */
const splitDecimals = (raw: string): string[] => tokenizeImprint(raw).flatMap((token, i, tokens) => (/^\d{1,2}$/.test(token) && /^\d{1,2}$/.test(tokens[i + 1] ?? "") ? [`${token}.${tokens[i + 1]}`] : []));

/** Anything but a letter, a digit or a plain space between two digits. A plain 2.5 has its own rule below. */
const MARKED_NUMBER = /\d+(?:(?:[^\p{L}\p{N}]|\band\b)+\d+)+/giu;
const markedNumbers = (side: string): string[] => (side.match(MARKED_NUMBER) ?? []).filter((d) => !/^[\d\s]+$/.test(d) && !/^\d+\.\d+$/.test(d));
/** "1,2" or "1/2" read where the record has 12, or ".12": the pieces mean something else than the number they'd join to. */
function markInNumber(raw: string, sides: readonly string[]): boolean {
  const listed = tokenizeImprint(raw), joins = (text: string): boolean => listed.some((token) => token.endsWith(text.replace(/\D/g, "")));
  return sides.some((side) => (side.match(/(?<!\d)\.\d+/g) ?? []).some((d) => !raw.includes(d) && joins(d))
    || markedNumbers(side).some((d) => joins(d) && !d.split(/\D+/).every((piece) => listed.includes(piece))));
}

/** A trade mark sign, a degree sign, and a line drawn for the score. */
const NO_MARK = /[®©™°\u2500-\u257f\ufe0f]/g;
/** A half ("12½"), a letter of another alphabet, or a symbol ("★", "*") that the record doesn't have: more was stamped than the record says. */
export const hasStrangeMark = (raw: string, sides: readonly string[]): boolean =>
  inRecordSpelling(raw, sides).some((side) => (side.replace(NO_MARK, "").match(/[^\p{ASCII}\P{L}]|\p{No}|\p{So}|[^\p{ASCII}\P{Sm}]|[*+#^~=<>$%@&]/gu) ?? []).some((mark) => !raw.includes(mark)));

const withPointsClosed = (sides: readonly string[]): string[] => sides.map((side) => side.replace(/(\d)\s*\.\s*(?=\d)/g, "$1."));
const listedWithoutPoints = (raw: string): string[] => tokenizeImprint(raw.replace(DECIMAL, " "));
/** "2.5" was read where the record says 25. */
const pointOnlyOnPill = (raw: string, title: string, read: string): boolean =>
  decimalsIn(read).some((d) => !listsDecimal(raw, d) && !decimalsIn(title).includes(d) && listedWithoutPoints(raw).some((token) => token.endsWith(withoutPoint(d))));

/** The pill was seen with a point or another mark that the record doesn't have. A far look can miss a mark, so one that is missing doesn't count here. */
export function hasOtherMark(raw: string, title: string, asRead: readonly string[]): boolean {
  const sides = withPointsClosed(inRecordSpelling(raw, asRead));
  return pointOnlyOnPill(raw, title, sides.join(" ; ")) || markInNumber(raw, sides) || hasStrangeMark(raw, sides);
}

/** One of the two says 2.5 where the other says 25: ten times the strength. */
export function pointDiffers(raw: string, title: string, asRead: readonly string[]): boolean {
  const sides = withPointsClosed(inRecordSpelling(raw, asRead)), read = sides.join(" ; "), listed = listedWithoutPoints(raw), seen = tokenizeImprint(sides), strengths = decimalsIn(title);
  const pointOnlyInRecord = [...new Set([...decimalsIn(raw), ...splitDecimals(raw), ...strengths])].some((d) =>
    listsDecimal(raw, d) && !listsDecimal(read, d) && !listed.includes(withoutPoint(d)) && seen.some((token) => token.endsWith(withoutPoint(d))));
  return pointOnlyOnPill(raw, title, read) || pointOnlyInRecord || markInNumber(raw, sides);
}

/** The print fits the record only when look-alike characters may stand in for each other. */
export const alikeOnly = (raw: string, sides: readonly string[]): boolean => compareImprint(raw, sides, false).result !== "exact";
export const nearlyReason = (raw: string, sides: readonly string[]): string =>
  `We read "${sides.join(" / ")}", and the FDA record says "${displayImprint(raw)}". Those look alike, but another medicine can have the other print. Ask your pharmacist.`;

/** The engine's answer, unless the print is only nearly the one in the FDA record. */
export function withoutNearlyMatches(result: CheckResult): CheckResult {
  const matched = result.matchedProduct, sides = result.pill.imprintSides;
  if (!CONFIRMED.has(result.verdict) || !matched?.imprintRaw) return result;
  if (!alikeOnly(matched.imprintRaw, sides) && !pointDiffers(matched.imprintRaw, matched.title ?? "", sides) && !hasStrangeMark(matched.imprintRaw, sides)) return result;
  return { ...result, verdict: "UNSURE", matchedProduct: null, highlight: undefined, reasons: [nearlyReason(matched.imprintRaw, sides)] };
}
