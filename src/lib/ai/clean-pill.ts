import { normalizeColor } from "../match/color";
/** Words for "nothing written here", which some answers give in place of an empty print. */
export const isNoPrint = (side: string): boolean =>
  /^(blank|none|plain|no (visible )?(imprint|markings?|text)|unreadable|illegible|unknown|n\/?a)[.!]?$/i.test(side.trim());
/** Longer than any real print. A long answer is kept whole up to here, because its end can be the part that speaks against the pill. */
export const SIDE_MAX = 1000, SIDES_MAX = 50;
/** Past these a print was read badly, so it is kept but no longer counted as a sure one. */
const LONG_SIDE = 40, MANY_SIDES = 4;
/** Full-width letters and signs ("ＴＥＶＡ") as plain ones, and control characters as spaces. Nothing else is changed: "½" stays. */
export const plainText = (text: string): string => text.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\u0000-\u001f\u007f\u3000]/g, " ").trim();
/** Preserve readable evidence. Never promote confidence after lossy cleanup. */
export function cleanPillReading(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const raw = input as Record<string, unknown>,
    out = { ...raw };
  let trimmedImprint = false;
  const text = (value: unknown, max: number, onTrim: () => void) => {
    if (typeof value !== "string") return value;
    const clean = plainText(value);
    if (clean.length > max) onTrim();
    return clean.slice(0, max);
  };
  const lower = (key: string, cap: number) => {
    if (typeof out[key] === "number")
      out[key] = Math.min(out[key] as number, cap);
  };
  if (Array.isArray(raw.imprintSides)) {
    if (raw.imprintSides.length > MANY_SIDES || raw.imprintSides.some((s) => typeof s === "string" && plainText(s).length > LONG_SIDE)) trimmedImprint = true;
    out.imprintSides = raw.imprintSides
      .map((s) => (typeof s === "string" ? plainText(s) : s))
      .filter(
        (s) =>
          typeof s !== "string" || !isNoPrint(s),
      );
    if (
      (out.imprintSides as unknown[]).some(
        (s) => typeof s === "string" && s.includes("?"),
      )
    )
      trimmedImprint = true;
  }
  if (trimmedImprint) lower("imprintConfidence", 0.69);
  out.shape = text(raw.shape, 30, () => {
    lower("shapeConfidence", 0.49);
    lower("imprintConfidence", 0.69);
  });
  out.form = text(raw.form, 20, () => {
    lower("shapeConfidence", 0.49);
    lower("imprintConfidence", 0.69);
  });
  if (Array.isArray(raw.colors)) {
    const normalized = raw.colors.map((c) =>
      typeof c === "string" ? normalizeColor(c) : null,
    );
    if (normalized.some((c) => !c) || normalized.length > 3) {
      lower("colorConfidence", 0.49);
      lower("imprintConfidence", 0.69);
    }
    out.colors = [...new Set(normalized.filter(Boolean))].slice(0, 3);
  }
  if (raw.guess && typeof raw.guess === "object") {
    const guess = raw.guess as Record<string, unknown>;
    out.guess = {
      ...guess,
      drugName: text(guess.drugName, 120, () => {}),
      strength: text(guess.strength, 40, () => {}),
    };
  }
  return out;
}
