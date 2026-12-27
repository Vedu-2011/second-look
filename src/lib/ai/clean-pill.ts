import { isPlainColor, normalizeColor } from "../match/color";
import { IMPRINT_STOPWORDS, normalizeToken, WHERE } from "../match/imprint";
import { isPlainShape } from "../match/shape";
/** Words for "nothing written here", which some answers give in place of an empty print. */
export const isNoPrint = (side: string): boolean =>
  /^(blank|none|plain|no (visible )?(imprint|markings?|text)|unreadable|illegible|unknown|n\/?a)[.!]?$/i.test(side.trim());
/** "Something is there, but I can't read it" is not the same as nothing there. */
const isUnread = (side: string): boolean => /^(unreadable|illegible|unknown|n\/?a)[.!]?$/i.test(side.trim());
/** Little words we skip in a print, because a reader's note is full of them. By themselves they could be stamped on the pill ("ONE"). */
const LITTLE = new Set(["AND", "THE", "WITH", "ON", "OF", "ONE", "OTHER"]);
function hasLittleWords(side: string): boolean {
  const words = side.split(/[\s;,]+/).map(normalizeToken).filter(Boolean);
  return words.some((w) => LITTLE.has(w)) && !words.some((w) => IMPRINT_STOPWORDS.has(w) && !LITTLE.has(w)) && side.search(WHERE) < 0 && !/\([a-z ,-]*\)/.test(side);
}
/** A note in brackets with one of these in it says how badly the print was seen, or that it is something else. "(logo)" doesn't. */
const DOUBT_NOTE = /\([^)]*\b(?:not|no|maybe|perhaps|possibl[ey]|probabl[ey]|likely|unsure|uncertain|unclear|illegible|unreadable|invisible|hidden|covered|obscured|part|partly|partial|partially|cut|blurr?y|blurred|faint|fainter|worn|faded|glare|shadow|guess|white|yellow|orange|pink|red|green|blue|purple|brown|black|gr[ae]y|beige|tan|turquoise)\b/i;
/** "12?", "...12" and "12 (unclear)": the reader wasn't sure of it, or saw only a part. */
export const isDoubtful = (print: string): boolean => /\?|\.\.|\u2026/.test(plainText(print)) || DOUBT_NOTE.test(plainText(print));
/** Every field we ask for, or the app itself adds. Any other one can hold anything, also a warning. */
const ASKED: ReadonlySet<string> = new Set(["imprintSides", "imprintConfidence", "colors", "colorConfidence", "shape", "shapeConfidence", "form", "pillVisible", "multiplePills", "photoProblems", "scored", "guess",
  "center", "box", "partlyHidden", "unclear", "odd"]);
const isGuess = (guess: unknown): boolean => guess === null || guess === undefined || (typeof guess === "object" && Object.keys(guess).every((key) => key === "drugName" || key === "strength"));
const every = (list: unknown, ok: (text: string) => boolean): boolean => !Array.isArray(list) || list.every((t) => typeof t !== "string" || ok(plainText(t)));
/** "I couldn't tell the shape" is no answer, and says nothing odd. */
const NOT_SEEN = /^(unknown|unclear|unsure|uncertain|other|none|n\/?a|not (visible|clear|sure)|can('|no)?t tell)[.!]?$/i;
/** Every way to name something you swallow whole. A "suppository" or a "patch" is another thing than the pill on the record. */
const PILL_FORM: ReadonlySet<string> = new Set("oral film coated enteric chewable extended delayed release hard soft gelatin solid round oval tab tablet cap capsule caplet softgel gelcap geltab gel pill".split(" "));
const isPillForm = (form: string): boolean => form.toLowerCase().split(/[^a-z]+/).every((word) => !word || PILL_FORM.has(word.replace(/s$/, "")));
/** Fields that are never text. Text in one of them is a remark. */
const NOT_TEXT = ["center", "box", "partlyHidden", "unclear", "odd"];
const isText = (value: unknown, ok: (text: string) => boolean): boolean => typeof value !== "string" || !plainText(value) || NOT_SEEN.test(plainText(value)) || ok(plainText(value));
/** It says something about the pill that we can't take in as it stands: a "heart" shape, "not white", a warning in a field of its own. */
const saysOdd = (raw: Record<string, unknown>): boolean =>
  !Object.keys(raw).every((key) => ASKED.has(key)) || !isGuess(raw.guess) || !every(raw.imprintSides, (side) => !hasLittleWords(side))
  || !every(raw.colors, (color) => NOT_SEEN.test(color) || isPlainColor(color)) || !isText(raw.shape, isPlainShape) || !isText(raw.form, isPillForm) || NOT_TEXT.some((key) => typeof raw[key] === "string");
/** The reader itself wasn't sure: "12?", "unreadable", an unknown shape. A clear photo may answer that. */
const isUnsure = (raw: Record<string, unknown>): boolean =>
  !every(raw.imprintSides, (side) => !isUnread(side) && !isDoubtful(side)) || !every(raw.colors, isPlainColor) || (typeof raw.shape === "string" && !isPlainShape(plainText(raw.shape)));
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
    out: Record<string, unknown> = { ...raw, ...(isUnsure(raw) || saysOdd(raw) ? { unclear: true } : {}), ...(saysOdd(raw) ? { odd: true } : {}) };
  if (out.unclear !== true) delete out.unclear;
  if (out.odd !== true) delete out.odd;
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
