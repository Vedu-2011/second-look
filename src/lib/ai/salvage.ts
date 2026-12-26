// Reads a whole-photo answer entry by entry. One badly formed entry used to throw the whole answer away, and with it what
// the answer said about every other pill. Now the bad part is dropped and `lost` says so: then nothing in that photo may be
// called "the same as the rest". An answer that is no list at all is still a failed one.
import { cleanPillReading, isNoPrint } from "./clean-pill";
import { flagsSchema, MAX_ON_PHOTO, photoReadingSchema, type AiFlags, type AiPhotoReading } from "./schemas";

type Entry = Record<string, unknown>;
const isEntry = (value: unknown): value is Entry => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const listOf = (input: unknown): unknown[] => {
  const pills = isEntry(input) ? input.pills : null;
  if (!Array.isArray(pills)) throw new Error("The answer has no list of pills");
  return pills;
};
const line = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
/** Off the photo, so an entry without a usable point belongs to no numbered pill instead of to nothing. */
const NOWHERE = { x: 2, y: 2 };
const isShare = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= NOWHERE.x;
const pointOf = ({ x, y }: Entry): { x: number; y: number } => (isShare(x) && isShare(y) ? { x, y } : NOWHERE);
/** Too long a list is cut, and what speaks against a pill is kept first. */
const cut = <T>(entries: readonly T[], against: (entry: T) => boolean): T[] =>
  entries.length <= MAX_ON_PHOTO ? [...entries] : [...entries.filter(against), ...entries.filter((e) => !against(e))].slice(0, MAX_ON_PHOTO);

const ANSWERS = ["does_not_match", "matches", "cant_tell"] as const, PRINT_MAX = 80;
const answerOf = (value: unknown): (typeof ANSWERS)[number] | undefined => {
  const word = line(value).toLowerCase().replace(/['’]/g, "").replace(/[^a-z]+/g, "_").replace(/^doesnt_match$/, "does_not_match");
  return ANSWERS.find((known) => known === word);
};

export function parseFlags(input: unknown): AiFlags {
  const raw = listOf(input), entries = raw.filter(isEntry);
  const pills = entries.map((entry) => ({ ...pointOf(entry), print: line(entry.print).slice(0, PRINT_MAX), answer: answerOf(entry.answer) ?? ("cant_tell" as const) }));
  const lost = entries.length < raw.length || pills.length > MAX_ON_PHOTO || entries.some((entry) => !answerOf(entry.answer));
  return flagsSchema.parse({ pills: cut(pills, (p) => p.answer === "does_not_match" || Boolean(p.print)), ...(lost ? { lost } : {}) });
}

const sureness = (value: unknown): number => (typeof value === "number" && value >= 0 && value <= 1 ? value : 0);
const sidesOf = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).map(line).filter(Boolean);
/** An unreadable field becomes "we don't know": no print, no color, and no sureness for a sureness we couldn't read. */
function cleanEntry(entry: Entry): Entry {
  const { colorConfidence, imprintConfidence, shapeConfidence } = entry;
  return { ...cleanPillReading({ imprintSides: sidesOf(entry.imprintSides), colors: Array.isArray(entry.colors) ? entry.colors : [], shape: line(entry.shape),
    imprintConfidence: sureness(imprintConfidence), colorConfidence: sureness(colorConfidence), shapeConfidence: sureness(shapeConfidence) }) as Entry, ...pointOf(entry) };
}

export function parsePhotoReading(input: unknown): AiPhotoReading {
  const raw = listOf(input), entries = raw.filter(isEntry).map(cleanEntry);
  const lost = entries.length < raw.length || entries.length > MAX_ON_PHOTO || raw.some((entry) => isEntry(entry) && !Array.isArray(entry.imprintSides));
  return photoReadingSchema.parse({ pills: cut(entries, (e) => sidesOf(e.imprintSides).some((side) => !isNoPrint(side))), ...(lost ? { lost } : {}) });
}
