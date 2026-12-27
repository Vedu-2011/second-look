// Reads a whole-photo answer entry by entry. One badly formed entry used to throw the whole answer away, and with it what
// the answer said about every other pill. Now what can be read is kept, however it was written, and `lost` says that some of
// it couldn't be: then nothing in that photo may be called fine. An answer that is no list at all is still a failed one.
import { normalizeColor } from "../match/color";
import { cleanPillReading, isDoubtful, isNoPrint, plainText, SIDE_MAX, SIDES_MAX } from "./clean-pill";
import { flagsSchema, MAX_ON_PHOTO, photoReadingSchema, type AiFlags, type AiPhotoReading } from "./schemas";

type Entry = Record<string, unknown>;
const isEntry = (value: unknown): value is Entry => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const listOf = (input: unknown): unknown[] => {
  const pills = isEntry(input) ? input.pills : null;
  if (!Array.isArray(pills)) throw new Error("The answer has no list of pills");
  return pills;
};
/** Keys we never asked for can hold anything, also a warning. */
const hasOnly = (value: unknown, keys: readonly string[]): boolean => isEntry(value) && Object.keys(value).every((key) => keys.includes(key));
const line = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? plainText(String(value)) : "");
/** How deep a list inside a list is still looked into. */
const DEEP = 5;
type Text = { texts: string[]; lost: boolean };
/** Every bit of text in the value, also inside another list or object. `lost`: something in it was no text. */
function textIn(value: unknown, depth = 0): Text {
  if (typeof value === "string" || typeof value === "number") return { texts: [line(value)].filter(Boolean), lost: false };
  if (value === null || typeof value !== "object" || depth >= DEEP) return { texts: [], lost: true };
  const parts = Object.values(value).map((part) => textIn(part, depth + 1));
  return { texts: parts.flatMap((p) => p.texts), lost: parts.some((p) => p.lost) };
}
/** Off the photo, so an entry without a usable point belongs to no numbered pill instead of to nothing. */
const NOWHERE = { x: 2, y: 2 };
const isShare = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= NOWHERE.x;
const pointOf = ({ x, y }: Entry): { x: number; y: number } => (isShare(x) && isShare(y) ? { x, y } : NOWHERE);
/** Too long a list is cut, and what speaks against a pill is kept first. */
const cut = <T>(entries: readonly T[], against: (entry: T) => boolean): T[] =>
  entries.length <= MAX_ON_PHOTO ? [...entries] : [...entries.filter(against), ...entries.filter((e) => !against(e))].slice(0, MAX_ON_PHOTO);

const ANSWERS = ["does_not_match", "matches", "cant_tell"] as const;
/** Other plain ways to say no. A "yes" in other words is not taken for one. */
const NO = new Set(["doesnt_match", "not_match", "not_a_match", "no_match", "mismatch", "mismatched"]);
const answerOf = (value: unknown): (typeof ANSWERS)[number] | undefined => {
  const word = line(value).toLowerCase().replace(/['’]/g, "").replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
  return NO.has(word) ? "does_not_match" : ANSWERS.find((known) => known === word);
};

export function parseFlags(input: unknown): AiFlags {
  const raw = listOf(input), entries = raw.filter(isEntry);
  const read = entries.map((entry) => {
    const answer = answerOf(entry.answer), print = textIn(entry.print ?? ""), text = print.texts.join(" ");
    return { lost: !answer || print.lost || isDoubtful(text) || text.length > SIDE_MAX || !hasOnly(entry, ["x", "y", "print", "answer"]),
      pill: { ...pointOf(entry), print: text.slice(0, SIDE_MAX), answer: answer ?? ("cant_tell" as const), ...(answer ? {} : { unclear: true as const }) } };
  });
  const lost = !hasOnly(input, ["pills"]) || entries.length < raw.length || read.length > MAX_ON_PHOTO || read.some((r) => r.lost);
  return flagsSchema.parse({ pills: cut(read.map((r) => r.pill), (p) => p.answer === "does_not_match" || Boolean(p.print) || "unclear" in p), ...(lost ? { lost } : {}) });
}

/** 0.95, "0.95", 95 or "95%". Null when it is no such number. */
function sureness(value: unknown): number | null {
  const text = line(value).replace(/\s*%$/, "");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text), share = n > 1 || /%$/.test(line(value)) ? n / 100 : n;
  return share <= 1 ? share : null;
}
const PILL_KEYS = ["x", "y", "imprintSides", "imprintConfidence", "colors", "colorConfidence", "shape", "shapeConfidence"];
/** An unreadable field becomes "we don't know": no print, no color, and no sureness for a sureness we couldn't read. */
function cleanEntry(entry: Entry): { pill: Entry; lost: boolean } {
  const sides = textIn(entry.imprintSides), colors = textIn(entry.colors), shape = line(entry.shape);
  const [print, color, form] = [entry.imprintConfidence, entry.colorConfidence, entry.shapeConfidence].map(sureness);
  const tooLong = sides.texts.length > SIDES_MAX || sides.texts.some((side) => side.length > SIDE_MAX);
  const lost = sides.lost || colors.lost || typeof entry.shape !== "string" || colors.texts.some((c) => !normalizeColor(c)) || [print, color, form].includes(null) || tooLong || !hasOnly(entry, PILL_KEYS);
  return { lost, pill: { ...cleanPillReading({ imprintSides: sides.texts.slice(0, SIDES_MAX).map((side) => side.slice(0, SIDE_MAX)), colors: colors.texts, shape,
    imprintConfidence: print ?? 0, colorConfidence: color ?? 0, shapeConfidence: form ?? 0 }) as Entry, ...pointOf(entry) } };
}

export function parsePhotoReading(input: unknown): AiPhotoReading {
  const raw = listOf(input), read = raw.filter(isEntry).map(cleanEntry);
  const lost = !hasOnly(input, ["pills"]) || read.length < raw.length || read.length > MAX_ON_PHOTO || read.some((r) => r.lost);
  return photoReadingSchema.parse({ pills: cut(read.map((r) => r.pill), (e) => (e.imprintSides as string[]).some((side) => !isNoPrint(side))), ...(lost ? { lost } : {}) });
}
