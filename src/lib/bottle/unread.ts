// A pill nobody could read stays with its bottle. The next pill may read fine, but that says nothing about this one, so no answer
// about the bottle is fine until the person says what became of it: they photographed it again, or they took it out of the bottle.
// "Again" can be the button under the answer, the other side of the same pill, or the very same photo sent once more.
// This only ever holds a green answer back. A red, a print that doesn't fit and an open question can't be cleared like this.
import * as z from "zod";
import { tokenizeImprint } from "@/lib/match/imprint";
import { IMPRINT_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import type { BottleNote } from "./earlier-photo";
import type { BottleDecision, EarlierPhoto } from "./types";

/** What the person said about unread pills, by the number of the note each was left in. Made-up numbers belong to no note. */
export const MAX_SAID = 20;
const ids = z.array(z.uuid()).max(MAX_SAID).optional();
/** `same`: the unread pill is the one in this photo. `each`: the same pills were in every one of those photos, so they are counted once. `out`: it was taken out of the bottle.
 * `none`: what the app itself saw no pill in was no pill. About anything else that word does nothing. */
export const saidSchema = z.object({ same: ids, each: z.literal(true).optional(), out: ids, none: ids }).optional();
export type Said = { same?: readonly string[]; each?: true; out?: readonly string[]; none?: readonly string[] };
/** What a check tells the page. `mine`: a pill in this very photo couldn't be read. `others`: other photos with such pills, still open, and `pills`: how many
 * pills that is. */
export type UnreadNow = { mine?: string; others: string[]; pills: number;
  /** Among them, `count` things the app itself saw no pill in, by the notes they are in: `mine`, or the others when there is no `mine`. `all`: there is nothing else. Only about these the page may ask whether they were pills. */
  noPill?: { ids: string[]; count: number; all?: true };
  /** This photo was fine by itself. With this number the page can ask again without a new reading. */
  again?: string };

// A pill of which only a part was read can't clear another one: it wasn't read fully either (earlier-photo.ts, shared-notes.ts).
/** One pill, seen but without a print anyone could read. A photo without exactly one pill is taken again before it is checked. */
export const cantRead = (pill: PillReading | null | undefined): boolean => Boolean(pill && pill.pillVisible !== false && !pill.multiplePills
  && (!tokenizeImprint(pill.imprintSides).length || pill.imprintConfidence < IMPRINT_MIN_CONFIDENCE));
export const UNREAD: EarlierPhoto = { red: false, question: false, unread: true, blank: 1, pills: 0 };

/** One closing word about an unread note. `by`: the check it was said in, which is about one pill. `all`: every pill of that note. `out`: taken out of the bottle, all of them. `none`: only that what the app saw no pill in was none. */
export type Settled = { id: string; by: string; all?: true; out?: true; none?: true };
/** Nothing else is wrong there. A pile that was fine as a whole left no such pill: those that lay face down looked like the ones we read. */
export const onlyUnread = (open: EarlierPhoto | null): open is EarlierPhoto => Boolean(open?.unread && open.blank && !open.red && !open.question && !open.held);

export type StillUnread = { id: string; left: number; /** How many pills its photo had, when it was a poured pile. */ pills: number; /** How many of those `left` the app saw no pill in, while nobody has said what they were. */ doubted: number; note: BottleNote };
/**
 * How many pills these checks were about. The same photo in two of them is the same pill, on whichever side and however often it was
 * sent. It is worked out from what every check left behind, so it doesn't matter which of them ended first or carried the photo.
 */
function pillsOf(checks: readonly string[], notes: readonly BottleNote[]): number {
  const photos = new Map<string, Set<string>>(); // the photos of each check
  for (const { check, photos: photo } of notes) if (check && photo) photos.set(check, (photos.get(check) ?? new Set()).add(photo));
  let pills: { checks: string[]; photos: Set<string> }[] = [];
  for (const [check, its] of new Map([...[...photos], ...checks.filter((one) => !photos.has(one)).map((one): [string, Set<string>] => [one, new Set()])])) {
    const shares = pills.filter((one) => [...its].some((photo) => one.photos.has(photo)));
    pills = [...pills.filter((one) => !shares.includes(one)), { checks: [check, ...shares.flatMap((one) => one.checks)], photos: new Set([...its, ...shares.flatMap((one) => [...one.photos])]) }];
  }
  return pills.filter((one) => one.checks.some((check) => checks.includes(check))).length;
}
/** The other notes this one took over whole: their unread pills are among its own pills. */
const tookOver = (note: BottleNote): string[] => (note.settles ?? []).flatMap((one) => (one.all && one.id !== note.id ? [one.id] : []));
/** Every note that a later one took over. Two tries of the same photo that end together each take over the other: then one of them stays, whichever it is, or the pill would be in neither. */
function takenOver(done: readonly BottleNote[]): Set<string> {
  const over = new Set<string>();
  for (const { id } of [...done].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (over.has(id)) continue;
    const reached = new Set([id]); // Goes on while it grows. The note it starts at is never taken over by this.
    for (const from of reached) for (const note of done) if (note.id === from) for (const one of tookOver(note)) reached.add(one);
    for (const one of reached) if (one !== id) over.add(one);
  }
  return over;
}
/** What is left of a note without the things no look saw a pill in. Not when it, or a photo it goes on from ("Snap again"), took over a pill that somebody saw: the thing may only stand where that pill was.
 * What the photo right before it left open is counted in its own note already (earlier-photo.ts). */
function withoutThings(note: BottleNote, notes: readonly BottleNote[]): EarlierPhoto["without"] {
  const before = new Set([note.id]), taken = new Set<string>(); // `before` goes on while it grows.
  for (const id of before) for (const one of notes) if (one.id === id) { for (const its of tookOver(one)) { before.add(its); taken.add(its); } for (const its of one.after) before.add(its); }
  const fair = [...taken].every((id) => id === note.id || notes.some((one) => one.id === id && one.open?.without?.blank === 0));
  return fair ? note.open?.without : undefined;
}
/** Every note with a pill that nobody read, and that nobody has spoken for since. */
export function stillUnread(notes: readonly BottleNote[]): { open: StillUnread[]; out: boolean } {
  const done = notes.filter((note) => !note.running), later = new Set(done.flatMap((note) => note.after)), settled = done.flatMap((note) => note.settles ?? []), over = takenOver(done);
  let out = false;
  const open = notes.flatMap((note): StillUnread[] => {
    if (note.running || !onlyUnread(note.open) || later.has(note.id)) return [];
    const about = settled.filter((one) => one.id === note.id), words = about.filter((one) => !one.none), own = note.open, without = withoutThings(note, notes);
    if (words.some((one) => one.out)) out = true;
    // "That was no pill" is no word about any other pill of that note, and none at all where the app saw nothing but pills.
    const told = without && about.length > words.length, { blank = 0, pills } = told ? without : own;
    const left = over.has(note.id) || words.some((one) => one.out) ? 0 : blank - pillsOf(words.flatMap((one) => (one.all ? [] : [one.by])), notes);
    return left > 0 ? [{ id: note.id, left, pills, doubted: without && !told ? Math.min(left, blank - without.blank) : 0, note }] : [];
  });
  return { open, out };
}

/** What a check tells the page about the unread pills of the others. `known`: photos it already carries. No more of them than the page may answer about at once. */
export const othersUnread = (open: readonly StillUnread[], known: readonly string[]): Pick<UnreadNow, "others" | "pills"> => {
  const others = open.filter((one) => !known.includes(one.id));
  return { others: others.slice(0, MAX_SAID).map((one) => one.id), pills: others.reduce((sum, one) => sum + one.left, 0) };
};

/** The things in these notes, or only in `mine`, that the app itself saw no pill in. */
export const maybeNoPill = (open: readonly StillUnread[], mine?: string): Pick<UnreadNow, "noPill"> => {
  const rest = mine ? open.filter((one) => one.id === mine) : open, about = rest.slice(0, MAX_SAID), count = about.reduce((sum, one) => sum + one.doubted, 0);
  return count ? { noPill: { ids: about.flatMap((one) => (one.doubted ? [one.id] : [])), count, ...(rest.every((one) => one.left === one.doubted) ? { all: true as const } : {}) } } : {};
};
/** These notes once what the person called no pill isn't counted any more. */
const withoutThose = (open: readonly StillUnread[], said: Said): StillUnread[] =>
  open.map((one) => (one.doubted && said.none?.includes(one.id) ? { ...one, left: one.left - one.doubted, pills: one.note.open?.without?.pills ?? one.pills } : one));

/**
 * What this check says about the unread pills of the others. `mine`: its own note. `pills`: how many it photographed, for a poured pile.
 * `silent`: this photo didn't show one pill that was held against a label, so it can't stand in for the unread one, whatever was said about it. Nor can a pile with a half-read pill that nothing remembers.
 */
export function settling(all: readonly StillUnread[], said: Said, mine: { id: string; by: string; photos?: string; first?: string; pills?: number; silent?: boolean }): Settled[] {
  const open = withoutThose(all, said), same = open.filter((one) => said.same?.includes(one.id)), out = open.filter((one) => said.out?.includes(one.id));
  // The same photo once more, or another photo of the other side of the same pill.
  const itself = open.filter(({ id, note, pills }) => id === mine.first || (mine.photos && note.photos === mine.photos && (mine.pills ?? pills) >= pills) || (mine.first && note.settles?.some((one) => one.id === mine.first)));
  const none = all.filter((one) => one.doubted && said.none?.includes(one.id)), gone = [...out.map(({ id }): Settled => ({ id, by: mine.id, out: true })), ...none.map(({ id }): Settled => ({ id, by: mine.id, none: true }))];
  if (mine.silent) return gone;
  const words = [...gone, ...itself.map(({ id }): Settled => ({ id, by: mine.id, all: true }))];
  if (mine.pills === undefined) return [...words, ...same.map(({ id }): Settled => ({ id, by: mine.by }))];
  const enough = mine.pills >= pillsIn(same, said.each);
  return enough ? [...words, ...same.map(({ id }): Settled => ({ id, by: mine.id, all: true }))] : words;
}
/** A pile can only hold the pills of other piles if it shows at least as many: as many as all of them left together, or, when they were the same ones `each` time, as the biggest. */
const pillsIn = (same: readonly StillUnread[], each?: true): number => Math.max(0, ...same.map((one) => Math.max(one.pills, one.left)), each ? 0 : same.reduce((sum, one) => sum + one.left, 0));
/** How many pills a photo must show before it can be the one with these unread pills in it, when this one shows fewer. */
export const tooFew = (open: readonly StillUnread[], said: Said, pills: number): number | undefined => {
  const needs = pillsIn(withoutThose(open, said).filter((one) => said.same?.includes(one.id)), said.each);
  return pills >= needs ? undefined : needs;
};

export const ON_HOLD = "This pill's print fits, but there is another pill from this bottle that nobody could read. Until we know about that one, this answer is on hold.";
export const TOOK_OUT = "You told us that you took the pill we couldn't read out of this bottle. This answer isn't about that pill. Don't take it before your pharmacist has seen it.";
const FINE: ReadonlySet<BottleDecision["verdict"]> = new Set(["MATCH", "LOOKS_RIGHT"]);
/** The pour's answer while a pill of another photo is still unread. The bottle's notes remember it, so the answer itself doesn't. */
export const holdsUnread = (decision: BottleDecision, needs?: number): BottleDecision => (!FINE.has(decision.verdict) ? decision : { ...decision, verdict: "UNSURE", title: "A pill in another photo couldn't be read.",
  instruction: needs ? `This photo shows fewer pills than the photos you told us about: those had up to ${needs}. Put all ${needs} in view and start over with a new photo, or tell us below what else happened to them.` : "These pills fit your label, but this answer is on hold until we know about that one.", asks: [], next: undefined });
