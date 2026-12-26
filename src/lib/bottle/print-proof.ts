// A match in a bottle must rest on the characters that are really on the label's medicine. The shared engine lets
// look-alike characters stand in for each other (B for 8, L for 1), and it leaves out the point in 2.5. Real pills of
// other medicines differ from the label's in just that way: "850" is metformin and "B50" is bicalutamide. So here such a
// print is "can't tell". This can only ever take a match away.
import type { CheckResult } from "@/lib/check-service";
import { compareImprint, displayImprint, tokenizeImprint } from "@/lib/match/imprint";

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

/** One of the two says 2.5 where the other says 25: ten times the strength. */
export function pointDiffers(raw: string, title: string, sides: readonly string[]): boolean {
  const read = sides.join(" ; "), listed = tokenizeImprint(raw.replace(DECIMAL, " ")), seen = tokenizeImprint(sides), strengths = decimalsIn(title);
  const pointOnlyOnPill = decimalsIn(read).some((d) => !listsDecimal(raw, d) && !strengths.includes(d) && listed.some((token) => token.endsWith(withoutPoint(d))));
  const pointOnlyInRecord = [...new Set([...decimalsIn(raw), ...splitDecimals(raw), ...strengths])].some((d) =>
    listsDecimal(raw, d) && !listsDecimal(read, d) && !listed.includes(withoutPoint(d)) && seen.some((token) => token.endsWith(withoutPoint(d))));
  return pointOnlyOnPill || pointOnlyInRecord;
}

/** The engine's answer, unless the print is only nearly the one in the FDA record. */
export function withoutNearlyMatches(result: CheckResult): CheckResult {
  const matched = result.matchedProduct, sides = result.pill.imprintSides;
  if (!CONFIRMED.has(result.verdict) || !matched?.imprintRaw) return result;
  const alikeOnly = compareImprint(matched.imprintRaw, sides, false).result !== "exact";
  if (!alikeOnly && !pointDiffers(matched.imprintRaw, matched.title ?? "", sides)) return result;
  return { ...result, verdict: "UNSURE", matchedProduct: null, highlight: undefined, reasons: [
    `We read "${sides.join(" / ")}", and the FDA record says "${displayImprint(matched.imprintRaw)}". Those look alike, but another medicine can have the other print. Ask your pharmacist.`,
  ] };
}
