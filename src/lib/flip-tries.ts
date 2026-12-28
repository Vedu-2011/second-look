// One check of "Check one pill" can take more than one try: the answer got lost on its way and the person tries again, or
// the other side is asked for and photographed more than once. What one of those tries saw must not be gone in the next:
// a red stays red, and a doubt stays a doubt.
import type { CheckResult } from "./check-service";
import { flipNotes, noteFlip, type FlipNote } from "./flip-store";
import { lookOf } from "./bottle/seen-looks";
import type { SeenLook } from "./bottle/types";
import { tokenizeImprint } from "./match/imprint";
import { isPositive, withoutMatch } from "./no-match";
import type { Judge } from "./one-pill-judge";
import type { PillReading } from "./verdict-engine";

/** Longer than a check may run (the route stops at 60 seconds), so an older try without an end never came to one. */
const STILL_RUNNING_MS = 75_000;
const WHY = {
  open: "Another photo of this pill left a doubt, so we can't be sure of it. Show it to your pharmacist.",
  running: "Another photo of this pill is still being checked, so we can't be sure of it yet.",
  never: "An earlier try of this check never ended, so we don't know what its photo showed. Show this pill to your pharmacist before you take it.",
  lost: "Your other photo of this pill couldn't be read, so we can't be sure of it. Take that photo again.",
  storage: "We couldn't look up your other photos of this pill, so we can't be sure of it. Try again in a minute.",
} as const;
/** Said with a red that this check already had, so it isn't read as the answer to the newest photo. */
export const FROM_BEFORE = "This is what an earlier photo in this check showed. A new photo can't undo it.";
const pause = (ms: number) => new Promise<void>((next) => setTimeout(next, ms));
const endOf = (result: CheckResult): FlipNote["end"] => (result.verdict === "MISMATCH" ? "red" : isPositive(result) ? "fine" : "open");

const stillRunning = (note: FlipNote): boolean => !note.end && Date.now() - note.at < STILL_RUNNING_MS;
/** It stopped without a word, and nobody knows what its photo showed. */
const cutOff = (note: FlipNote): boolean => !note.end && !stillRunning(note) && !note.read;
/** Tries the page sent and never got an answer to, that left no note at all: the storage was away the whole time. Nobody knows what those photos showed either. */
const unknownTries = (notes: readonly FlipNote[], tried: readonly string[], sent?: string): string[] =>
  [...new Set(tried)].filter((one) => one !== sent && !notes.some((note) => note.sent === one || note.try === one));
/** Its photo was read, but no answer about it was ever given. */
const unheard = (note: FlipNote): boolean => Boolean(note.read) && (!note.end || note.end === "lost" || note.end === "asked");
export type FlipTry = {
  /** What this try's own photo showed. Noted before anything else happens with it. */
  reads: (pill: PillReading) => Promise<void>;
  /** `judge`: weighs a photo that another try read but never gave an answer about. */
  settle: (result: CheckResult, judge?: Judge) => Promise<CheckResult>;
  /** This try ends with a question for the person. Returns a red that this check already had. */
  asks: (judge?: Judge) => Promise<CheckResult | null>;
  lost: () => Promise<void>;
  /** The answer waits for something: another try is still running, or the notes couldn't be read. The next try belongs to this check too. */
  waits: () => boolean;
  /** Earlier tries of this check that nobody has a note of, known once this one has settled. */
  never?: () => readonly string[];
};
/** `brings`: the photo this try has of its own. Without one it can't make up for an other side that got lost. */
/** `page`: the number the page gave this try, and those of the earlier tries of this check that never brought it an answer. */
export async function startTry(id: string, brings: "first" | "other" | null, page: { sent?: string; tried?: readonly string[] } = {}): Promise<FlipTry> {
  let mine: FlipNote = { try: crypto.randomUUID(), at: Date.now(), ...(page.sent ? { sent: page.sent } : {}), ...(brings === "first" ? { first: true as const } : {}) };
  let ended = false, waiting = false, never: string[] = [];
  /** The storage may be away for a moment, and a note nobody finds is a photo nobody knows about. */
  const surely = async (note: FlipNote) => {
    for (let wait = 250; ; wait *= 2) { const noted = await noteFlip(id, note); if (noted.complete || wait > 1000) return noted; await pause(wait); }
  };
  const end = (more: Partial<FlipNote>) => { ended = true; return surely({ ...mine, ...more }); };
  /** What the other tries at this check know: a red, a doubt, or a photo we couldn't look at again just now. */
  const hear = async (notes: readonly FlipNote[], judge: Judge) => {
    const others = notes.filter((note) => note.try !== mine.try);
    const before = (red: CheckResult): CheckResult => ({ ...red, reasons: [FROM_BEFORE, ...red.reasons] });
    const known = others.find((note) => note.end === "red" && note.red)?.red;
    if (known) return { others, red: before(known), doubt: true, cut: false, failed: false, later: false };
    const judged = await Promise.all(others.filter(unheard).map((note) => judge(note.read!).catch(() => "failed" as const)));
    const red = judged.flatMap((one) => (one && typeof one === "object" ? [one.red] : []))[0];
    // From now on that red is this check's, also if this answer gets lost too.
    if (red) await end({ end: "red", red });
    return { others, red: red ? before(red) : null, failed: judged.includes("failed"), later: judged.includes("later"), cut: others.some(cutOff),
      doubt: judged.includes("doubt") || others.some((note) => note.end === "open" || note.end === "red") };
  };
  // The other tries must know of this one. It keeps telling them while it reads, which starts after a few seconds either way: a red is worth telling.
  const told = (async () => { while (!ended && !mine.read && !(await noteFlip(id, mine)).complete && Date.now() - mine.at < STILL_RUNNING_MS) await pause(500); })();
  await Promise.race([told, pause(3000)]);
  return {
    async reads(pill) { mine = { ...mine, read: pill }; await surely(mine); },
    async settle(result, judge = async () => "doubt") {
      // Nothing on this label to hold the photo against: what it showed waits for a label that has it.
      const later = !isPositive(result) && result.verdict !== "MISMATCH" && mine.read ? await judge(mine.read).catch(() => null) === "later" : false;
      const { notes, complete } = await end({ end: later ? "asked" : endOf(result), ...(result.verdict === "MISMATCH" ? { red: result } : {}) });
      if (result.verdict === "MISMATCH") return result;
      // Such a try gets the note it never left: broken off. Then every later check knows of it too.
      never = complete ? unknownTries(notes, page.tried ?? [], page.sent) : [];
      const broken = never.map((one): FlipNote => ({ try: one, sent: one, at: 0 }));
      await Promise.all(broken.map(surely));
      const { others, red, doubt, cut, failed, later: othersLater } = await hear([...notes, ...broken], judge);
      if (red) return red;
      // Whatever this answer is: what it waits for may still turn out red, so the check isn't over.
      const running = others.some(stillRunning);
      waiting = !complete || failed || running || later || othersLater;
      if (!isPositive(result)) return result;
      const why = !complete || failed ? WHY.storage : doubt ? WHY.open : cut ? WHY.never : running ? WHY.running
        : !brings && others.some((note) => !note.first && note.end === "lost") ? WHY.lost : null;
      if (!why) return result;
      // What it waits for says itself what it saw, once it ends. Only a real doubt stays on the check.
      if (doubt || cut || why === WHY.lost) await end({ end: "open" });
      return withoutMatch(result, why);
    },
    async asks(judge = async () => "doubt") { return (await hear((await end({ end: "asked" })).notes, judge)).red; },
    waits: () => waiting,
    never: () => never,
    /** No answer came of it. What its photo showed, if it was read, stays in the note. */
    async lost() { if (!ended) await end({ end: "lost" }); },
  };
}

/** A single pill of this bottle was checked and the answer never reached the person: what is known of it, for a pour. */
export async function onePillLeft(id: string, tried: readonly string[] = []): Promise<{ red: boolean; running: boolean; complete: boolean; looks: SeenLook[]; never: string[] }> {
  const { notes, complete } = await flipNotes(id);
  const looks = notes.flatMap(({ read }) => (!read || read.pillVisible === false ? []
    : [lookOf(read.multiplePills ? { ...read, imprintSides: [...new Set(tokenizeImprint(read.imprintSides))] } : read)]));
  return { red: notes.some((note) => note.end === "red"), running: notes.some(stillRunning), complete: complete && !notes.some(cutOff), looks, never: complete ? unknownTries(notes, tried) : [] };
}
