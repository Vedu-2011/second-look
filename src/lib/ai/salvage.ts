// Reads a whole-photo answer entry by entry. One badly formed entry used to throw the whole answer away, and with it what
// the answer said about every other pill. Now what can be read is kept, however it was written, and `lost` says that some of
// it couldn't be: then nothing in that photo may be called fine. An answer that is no list at all is still a failed one.
import { normalizeColor } from "../match/color";
import { cleanPillReading, isDoubtful, isNoPrint, plainText, SIDE_MAX, SIDES_MAX } from "./clean-pill";
import { flagsSchema, MAX_ON_PHOTO, photoReadingSchema, pillGroupReadingSchema, pillReadingSchema, type AiFlags, type AiPhotoReading, type AiPillGroupReading, type AiPillReading } from "./schemas";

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
/** The fields we compare. An unreadable one becomes "we don't know": no print, no color, and no sureness for a sureness we couldn't read. */
function readFields(entry: Entry): { fields: Entry; lost: boolean } {
  const sides = textIn(entry.imprintSides), colors = textIn(entry.colors), shape = line(entry.shape);
  const [print, color, form] = [entry.imprintConfidence, entry.colorConfidence, entry.shapeConfidence].map(sureness);
  const tooLong = sides.texts.length > SIDES_MAX || sides.texts.some((side) => side.length > SIDE_MAX);
  const lost = sides.lost || colors.lost || typeof entry.shape !== "string" || colors.texts.some((c) => !normalizeColor(c)) || [print, color, form].includes(null) || tooLong;
  return { lost, fields: cleanPillReading({ imprintSides: sides.texts.slice(0, SIDES_MAX).map((side) => side.slice(0, SIDE_MAX)), colors: colors.texts, shape,
    imprintConfidence: print ?? 0, colorConfidence: color ?? 0, shapeConfidence: form ?? 0 }) as Entry };
}
const cleanEntry = (entry: Entry): { pill: Entry; lost: boolean } => {
  const { fields, lost } = readFields(entry);
  return { lost: lost || !hasOnly(entry, PILL_KEYS), pill: { ...fields, ...pointOf(entry) } };
};

const NAME_MAX = 120, STRENGTH_MAX = 40;
/** What a field is worth that the answer left out. */
const LEFT_OUT = { imprintSides: [], imprintConfidence: 0, colors: [], colorConfidence: 0, shape: "", shapeConfidence: 0, form: "", pillVisible: true, multiplePills: false, photoProblems: [], scored: null, guess: null };
const isSaid = (value: unknown): boolean => value !== null && value !== undefined;
/**
 * One close-up. A badly formed answer used to be thrown away and asked again, and with it whatever it said against the pill.
 * Now what can be read of it is kept and still counts against the pill, `unclear` keeps it from ever being proof, and `odd` makes the bottle remember it.
 * With a field only left out, nothing was said that we can't take in: then it is no proof, and no more than that.
 */
export function parsePill(input: unknown): AiPillReading {
  const whole = pillReadingSchema.safeParse(cleanPillReading(input));
  if (whole.success) return whole.data;
  if (!isEntry(input) || !Object.keys(input).some((key) => PILL_KEYS.includes(key) || key === "guess")) throw whole.error;
  const short = pillReadingSchema.safeParse(cleanPillReading({ ...LEFT_OUT, ...Object.fromEntries(Object.entries(input).filter(([, value]) => isSaid(value))) }));
  if (short.success) return { ...short.data, unclear: true };
  const { fields } = readFields(input), guess = isEntry(input.guess) ? input.guess : { drugName: input.guess };
  const name = textIn(guess.drugName).texts.join(" ").slice(0, NAME_MAX), strength = textIn(guess.strength).texts.join(" ").slice(0, STRENGTH_MAX);
  return pillReadingSchema.parse({ ...fields, shape: String(fields.shape).slice(0, 30), form: line(input.form).slice(0, 20), pillVisible: input.pillVisible !== false, multiplePills: input.multiplePills === true, photoProblems: [], scored: null,
    guess: name ? { drugName: name, strength: strength || null } : null, unclear: true, odd: true });
}

/** An answer about one pill that we couldn't take in, or only the second time. It is kept like an odd one. */
export const unreadPill = (value: AiPillReading = LEFT_OUT as unknown as AiPillReading): AiPillReading => ({ ...value, unclear: true, odd: true });
/** The same for a list of pills: part of what was said about them is lost. */
export const unreadList = <P>(value: { pills: P[]; lost?: true } = { pills: [] }): { pills: P[]; lost: true } => ({ ...value, lost: true });
export const unreadPillGroup = (value: AiPillGroupReading = { pills: [], pileCount: 0, countConfidence: 0, somePillsMayBeHidden: true }): AiPillGroupReading => ({ ...value, lost: true });

const MIDDLE = { x: 0.5, y: 0.5 }, EVERYWHERE = { x: 0, y: 0, width: 1, height: 1 }, GROUP_MAX = 20;
const GROUP_KEYS = ["pills", "pileCount", "countConfidence", "somePillsMayBeHidden"];
/** The pills in a pile, the same way. An entry without a usable place is put in the middle; a pile is never called fine, so all that matters is what was read. */
export function parsePillGroup(input: unknown): AiPillGroupReading {
  const raw = isEntry(input) ? input : {}, whole = pillGroupReadingSchema.safeParse({ ...raw, pills: Array.isArray(raw.pills) ? raw.pills.map((p) => cleanPillReading(p)) : raw.pills });
  const extra = !hasOnly(input, GROUP_KEYS);
  if (whole.success) return extra ? unreadPillGroup(whole.data) : whole.data;
  const shape = pillGroupReadingSchema.shape.pills.element.shape, pills = listOf(input).filter(isEntry).map((entry) => {
    const { fields } = readFields(entry), center = shape.center.safeParse(entry.center), box = shape.box.safeParse(entry.box);
    return { ...fields, shape: String(fields.shape).slice(0, 30), form: line(entry.form).slice(0, 20), center: center.success ? center.data : MIDDLE, box: box.success ? box.data : EVERYWHERE, partlyHidden: true, photoProblems: [], unclear: true, odd: true };
  });
  const printed = (e: Entry): boolean => (e.imprintSides as string[]).length > 0;
  return pillGroupReadingSchema.parse({ pills: [...pills.filter(printed), ...pills.filter((p) => !printed(p))].slice(0, GROUP_MAX), pileCount: Math.min(40, pills.length), countConfidence: 0, somePillsMayBeHidden: true, ...(extra || pills.length < listOf(input).length ? { lost: true } : {}) });
}

export function parsePhotoReading(input: unknown): AiPhotoReading {
  const raw = listOf(input), read = raw.filter(isEntry).map(cleanEntry);
  const lost = !hasOnly(input, ["pills"]) || read.length < raw.length || read.length > MAX_ON_PHOTO || read.some((r) => r.lost);
  return photoReadingSchema.parse({ pills: cut(read.map((r) => r.pill), (e) => (e.imprintSides as string[]).some((side) => !isNoPrint(side))), ...(lost ? { lost } : {}) });
}
