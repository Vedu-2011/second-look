// What an earlier photo of the same bottle left open. A second photo can show less than the first (a pill lands blank side
// up, or outside the picture), so it may never quietly undo a red or an open question. A red stays red until a new check.
// A pill nobody could read isn't forgotten either: a later photo must show at least as many pills before it can be fine.
// An open question closes only when every pill, and at least as many as before, shows the label's own print.
// What never closes without a new check: a pill whose red the AI's answer softened, a pill the AI picked out, and any answer that
// named another medicine or saw another print, color or shape. An answer that only says "I can't tell" is an open question, and
// answering it is what a second photo is for: it closes when that photo proves every pill (green-gate.ts), and at least as many.
// This can only ever take a green answer away.
import { IMPRINT_MIN_CONFIDENCE, type PillReading } from "@/lib/verdict-engine";
import { appearanceWarning, isConfirmed, pileHidden } from "./decide-bottle";
import { ONE_PILL_REGION } from "./segment";
import { hasPrint, listed } from "./two-readings";
import type { Settled } from "./unread";
import type { BottleClump, BottleDecision, BottlePill, BottleResult, EarlierPhoto, SeenLook } from "./types";

const GREEN: ReadonlySet<BottleDecision["verdict"]> = new Set(["MATCH", "LOOKS_RIGHT"]);

const PROVEN: ReadonlySet<string> = new Set(["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"]);
const wasRed = (p: BottlePill): boolean => p.result.verdict === "MISMATCH" || p.previousVerdict === "MISMATCH";
/** Somebody read a print on this pill that is on no version of the label's medicine, and nothing settled it. */
function hasOpenPrint(pill: BottlePill, versions: readonly string[]): boolean {
  if (pill.result.verdict !== "UNSURE") return false;
  if (pill.openPrint) return true;
  const prints = [pill.result.pill.imprintSides, pill.doubleRead?.firstImprint, pill.doubleRead?.secondImprint].flatMap((sides) => (sides ? [sides] : []));
  return prints.some((imprintSides) => {
    const reading: PillReading = { ...pill.result.pill, imprintSides, pillVisible: true, multiplePills: false };
    return hasPrint(reading) && !listed(reading, versions);
  });
}

/** Its letters were read well, though they don't prove it yet: most prints have a second side, and a pour shows one side of each. */
const wasRead = ({ result: { pill } }: BottlePill): boolean => hasPrint(pill) && pill.imprintConfidence >= IMPRINT_MIN_CONFIDENCE;
/** Proven in this photo, or in the first one of the same pills, which a second photo doesn't read again. */
const readFully = (p: BottlePill): boolean => isConfirmed(p) || Boolean(p.carried && p.previousVerdict && PROVEN.has(p.previousVerdict));
/**
 * The pills this photo leaves unread. One without a readable print always is. One of which only a part was read, or that lacks something
 * else for a match, is one when another pill in the same photo was read fully: then this medicine can be read in a pour, and this pill is the
 * exception. When none was, that is how the medicine lies in every pour (one side up), and holding all of them would hold every bottle of it.
 */
const unreadPills = (pills: readonly BottlePill[]): BottlePill[] => { const some = pills.some(readFully); return pills.filter((p) => !readFully(p) && (some || !wasRead(p))); };
/** Every pill in this photo was read fully, or is remembered as unread or red. Only then can it stand in for unread pills of another photo: a pill half read, and not remembered, can't. */
export const standsIn = ({ pills }: Pick<BottleResult, "pills">): boolean => { const left = unreadPills(pills); return pills.every((p) => readFully(p) || wasRed(p) || left.includes(p)); };

/** At least how many pills lie in a spot of the photo that nobody read: pills that touch, a pill cut off at the edge, the rest of a pile and a pill that may be hidden under it. */
const pillsNotRead = (c: BottleClump): number => (c.pile ? Math.max(pileHidden(c) ? 1 : 0, c.pile.count - c.pile.read) : c.minor || c.readAsOne ? 0 : c.kind === "touching" && (c.relativeArea ?? Infinity) > ONE_PILL_REGION ? 2 : 1);

/** It has an unread pill that somebody saw, not only things no look saw a pill in. Of two such photos nobody can say which thing is which: one may have shown a pill where the other saw nothing. So then nothing is "no pill". */
const sawUnread = (one: EarlierPhoto | null | undefined): boolean => ((one?.without ?? one)?.blank ?? 0) > 0;
export function leftOpen(previous: BottleResult, versions: readonly string[]): EarlierPhoto | null {
  const { earlier, pills, decision, strayPrint } = previous, fine = GREEN.has(decision.verdict), clumps = fine ? [] : (previous.clumps ?? []);
  // Such a spot may be a thread or a packet, so a later photo doesn't have to show more pills because of it: `pills` counts only what had a number.
  const spots = clumps.reduce((sum, c) => sum + pillsNotRead(c), 0);
  const red = earlier?.red === true || decision.verdict === "MISMATCH" || pills.some(wasRed);
  const question = earlier?.question === true || strayPrint === true || decision.verdict === "WARNING" || pills.some((p) => hasOpenPrint(p, versions));
  const unread = earlier?.unread === true || spots > 0 || pills.some((p) => !isConfirmed(p));
  const held = earlier?.held === true || pills.some((p) => p.softened || appearanceWarning(p));
  const count = pills.length + (strayPrint ? 1 : 0), blank = fine ? 0 : Math.max(earlier?.blank ?? 0, unreadPills(pills).length + spots), most = Math.max(earlier?.pills ?? 0, count);
  // The same without what no look saw a pill in (no-pill.ts), here and in the earlier photo.
  const real = pills.filter((p) => !p.noPill), before = earlier?.without ?? earlier, seen = unreadPills(real).length + clumps.reduce((sum, c) => sum + (c.noPill ? 0 : pillsNotRead(c)), 0);
  const without = seen && sawUnread(earlier) ? null : { blank: Math.max(before?.blank ?? 0, seen), pills: Math.max(before?.pills ?? 0, count - pills.length + real.length) };
  return red || question || unread || held ? { red, question, ...(unread ? { unread: true as const, ...(blank ? { blank } : {}), ...(without && without.blank < blank ? { without } : {}) } : {}), ...(held ? { held: true as const } : {}), pills: most } : null;
}

/**
 * What one photo of a bottle left open, kept under the bottle's first photo. `pile`: the first photo of the same pills
 * (photos of other pills from the bottle start a new pile). `after`: the photos of that pile it already takes in.
 */
export type BottleNote = { id: string; pile: string; after: string[]; open: EarlierPhoto | null;
  /** The photos it reads (a hash), so a retry of the same ones doesn't wait on itself. */
  photos?: string;
  /** The check of one pill that this photo, side or answer is part of. */
  check?: string;
  /** Every look this photo and the photos it follows had. */
  looks?: readonly SeenLook[];
  /** Written when the photo's check starts, and gone when it ends. */
  running?: true;
  /** When it started, on a running one. When it was written, on every other. */
  at?: number;
  /** Only what a check of the bottle told the person: red, or no clear answer. For the saved pages, not for a new photo. */
  said?: "red" | "unsure";
  /** Unread pills of other photos that the person spoke for in this check (unread.ts). */
  settles?: readonly Settled[];
  /** The name of another shelf with notes of the same bottle: two phones each gave it a number. */
  with?: string };
/** No check lives longer than this: the platform ends it (maxDuration, 300 s). */
const LONGEST_CHECK_MS = 310_000;
/** Still reading, as far as anyone can know. */
const alive = (n: BottleNote): boolean => n.running === true && n.at !== undefined && Date.now() - n.at < LONGEST_CHECK_MS;
/** Another try of the very same photos is still reading them. It may see what this one didn't, so its end is worth waiting for. */
export const sameStillRunning = (notes: readonly BottleNote[], mine: { id: string; photos: string }): boolean => notes.some((n) => n.id !== mine.id && n.photos === mine.photos && alive(n));
/** Another photo of this bottle, or an earlier try of this one, never came to an end. What it was reading when it broke off isn't known,
 * and reading the same photos again doesn't tell: the second answer can be a better one than the first. So nothing is fine until a new check. */
export const stillRunning = (notes: readonly BottleNote[], mine: { id: string }): boolean => notes.some((n) => n.running && n.id !== mine.id);
/** Not fine while another photo is unfinished. Nothing is remembered from this: once that one ends, its own note says what it saw. */
export const waitsForOther = (decision: BottleDecision): BottleDecision => (!GREEN.has(decision.verdict) ? decision : { ...decision, verdict: "UNSURE", title: "Another photo of this bottle isn't finished.",
  instruction: "We can't call these pills fine before we know what that one shows. Wait for it, then snap again. If it doesn't finish, show the pills to your pharmacist.", asks: [], next: "pour_again" });
/**
 * What the bottle's OTHER photos left open, for a new photo of `pile`. A photo that a later one already takes in, or
 * that is in `seen` (this photo carries it), says nothing more. For photos of other pills, how many pills were read there
 * doesn't matter here, and good pills here can't settle a question about those, not even when that photo is shown beside this one.
 * `again`: this photo starts the bottle over. Then a pill nobody could read there still counts: it takes as many pills as before.
 * `known`: the page gave the bottle a number. Then unread.ts keeps the pills nobody could read, and they don't count twice.
 */
export function openElsewhere(notes: readonly BottleNote[], pile: string, seen: readonly string[], again = false, known = false): EarlierPhoto[] {
  const later = new Set(notes.flatMap((n) => (n.running ? [] : n.after))), carried = new Set(seen);
  return notes.flatMap(({ id, pile: from, open }) => {
    if (!open || later.has(id)) return [];
    if (from === pile) return carried.has(id) ? [] : [open];
    if (open.red || open.question || open.held) return [{ red: open.red, question: false, held: true as const, pills: 0 }];
    return again && open.unread && !(known && open.blank) ? [open] : [];
  });
}
/** Not fine while more bottles count as this one than anybody can have in hand. A photo can't change that, so it isn't an open question. */
export const tooManyBottles = (decision: BottleDecision): BottleDecision => (!GREEN.has(decision.verdict) ? decision : { ...decision, verdict: "UNSURE", title: "Too many bottles count as this one.",
  instruction: "More than 8 other bottles count as this one, so we can't be sure of these pills. If you haven't checked this bottle here before, press “Check a different bottle”. If you have, show the pills to your pharmacist.", asks: [], next: undefined });
/** The new photo's answer once every other photo of the bottle has had its say. Each can only take a green answer away. */
export function withOtherPhotos(now: { decision: BottleDecision; earlier: EarlierPhoto | null }, others: readonly EarlierPhoto[], pills: number): { decision: BottleDecision; earlier: EarlierPhoto | null } {
  return others.reduce((so, other) => {
    const { decision, earlier: left } = withEarlierPhoto(so.decision, other, pills), kept = so.earlier;
    if (!left || !kept) return { decision, earlier: left ?? kept };
    const most = (one: EarlierPhoto, two: EarlierPhoto | NonNullable<EarlierPhoto["without"]>) => ({ blank: Math.max(one.blank ?? 0, two.blank ?? 0), pills: Math.max(one.pills, two.pills) });
    const all = most(left, kept), { blank } = all, without = sawUnread(left) && sawUnread(kept) ? null : most({ ...left, ...left.without }, { ...kept, ...kept.without });
    return { decision, earlier: { red: left.red || kept.red, question: left.question || kept.question, ...(left.unread || kept.unread ? { unread: true as const, ...(blank ? { blank } : {}), ...(without && without.blank < blank ? { without } : {}) } : {}), ...(left.held || kept.held ? { held: true as const } : {}), pills: all.pills } };
  }, now);
}

/** The new photo's answer, with what the earlier one left open. `earlier` is null once nothing is open any more. */
export function withEarlierPhoto(decision: BottleDecision, earlier: EarlierPhoto | null, pills: number): { decision: BottleDecision; earlier: EarlierPhoto | null } {
  if (!earlier) return { decision, earlier };
  if (earlier.red) {
    return { earlier, decision: decision.verdict === "MISMATCH" ? decision : { ...decision, verdict: "MISMATCH", title: "A pill in an earlier photo doesn't match your label.",
      instruction: "This photo can't undo that. Don't take any pills from this bottle; call your pharmacy.", asks: [], next: undefined } };
  }
  const settles = earlier.question ? decision.verdict === "MATCH" : GREEN.has(decision.verdict);
  if (settles && !earlier.held && pills >= earlier.pills) return { decision, earlier: null };
  if (!GREEN.has(decision.verdict)) return { decision, earlier };
  if (!earlier.question && !earlier.held) return { earlier, decision: { ...decision, verdict: "UNSURE", title: "Your earlier photo had more pills.",
    instruction: `We couldn't read every pill there, and this photo shows fewer. Put all ${earlier.pills} back in view, spread them out, and snap again.`, asks: [], next: "pour_again" } };
  return { earlier, decision: { ...decision, verdict: "UNSURE", title: "Something in your earlier photo is still open.",
    instruction: "A pill there had a print or a look that isn't your label's medicine, and this photo doesn't settle it. Show the pills to your pharmacist. New photos of this bottle can't settle it.", asks: [], next: undefined } };
}
