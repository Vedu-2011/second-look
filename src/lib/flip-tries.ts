// One check of "Check one pill" can take more than one try: the answer got lost on its way and the person tries again, or
// the other side is asked for and photographed more than once. What one of those tries saw must not be gone in the next:
// a red stays red, and a doubt stays a doubt.
import type { CheckResult } from "./check-service";
import { flipNotes, noteFlip, type FlipNote } from "./flip-store";
import { isPositive, withoutMatch } from "./no-match";

/** Longer than a check may run (the route stops at 60 seconds), so an older try without an end never came to one. */
const STILL_RUNNING_MS = 75_000;
const WHY = {
  open: "Another photo of this pill left a doubt, so we can't be sure of it. Start a new check.",
  running: "Another photo of this pill is still being checked, so we can't be sure of it yet.",
  lost: "Your other photo of this pill couldn't be read, so we can't be sure of it. Take that photo again.",
  storage: "We couldn't look up your other photos of this pill, so we can't be sure of it. Try again in a minute.",
} as const;
/** Said with a red that this check already had, so it isn't read as the answer to the newest photo. */
export const FROM_BEFORE = "This is what an earlier photo in this check showed. A new photo can't undo it.";
const endOf = (result: CheckResult): FlipNote["end"] => (result.verdict === "MISMATCH" ? "red" : isPositive(result) ? "fine" : "open");

const stillRunning = (note: FlipNote): boolean => !note.end && Date.now() - note.at < STILL_RUNNING_MS;
export type FlipTry = {
  settle: (result: CheckResult) => Promise<CheckResult>;
  /** This try ends with a question for the person. `doubt`: it read something no later photo may hide. Returns a red another try had. */
  asks: (doubt?: boolean) => Promise<CheckResult | null>;
  lost: () => Promise<void>;
  /** The answer waits for something: another try is still running, or the notes couldn't be read. The next try belongs to this check too. */
  waits: () => boolean;
};
/** `brings`: the photo this try has of its own. Without one it can't make up for an other side that got lost. */
export async function startTry(id: string, brings: "first" | "other" | null): Promise<FlipTry> {
  const mine: FlipNote = { try: crypto.randomUUID(), at: Date.now(), ...(brings === "first" ? { first: true as const } : {}) };
  let ended = false, waiting = false;
  const redIn = (notes: readonly FlipNote[]): CheckResult | null => {
    const red = notes.find((note) => note.try !== mine.try && note.end === "red" && note.red)?.red;
    return red ? { ...red, reasons: [FROM_BEFORE, ...red.reasons] } : null;
  };
  await noteFlip(id, mine);
  return {
    async settle(result) {
      ended = true;
      const { notes, complete } = await noteFlip(id, { ...mine, end: endOf(result), ...(result.verdict === "MISMATCH" ? { red: result } : {}) });
      const others = notes.filter((note) => note.try !== mine.try), red = redIn(notes);
      if (result.verdict === "MISMATCH") return result;
      if (red) return red;
      if (!isPositive(result)) return result;
      const running = others.some(stillRunning);
      const why = !complete ? WHY.storage : others.some((note) => note.end === "open" || note.end === "red") ? WHY.open : running ? WHY.running
        : !brings && others.some((note) => !note.first && (note.end === "lost" || !note.end)) ? WHY.lost : null;
      if (!why) return result;
      // What it waits for says itself what it saw, once it ends. Only a real doubt stays on the check.
      waiting = why === WHY.storage || why === WHY.running;
      if (!waiting) await noteFlip(id, { ...mine, end: "open" });
      return withoutMatch(result, why);
    },
    async asks(doubt = false) {
      ended = true;
      return redIn((await noteFlip(id, { ...mine, end: doubt ? "open" : "asked" })).notes);
    },
    waits: () => waiting,
    /** The photo was never read to the end. */
    async lost() { if (!ended) await noteFlip(id, { ...mine, end: "lost" }); },
  };
}

/** A single pill of this bottle was checked and the answer never reached the person: what is known of it, for a pour. */
export async function onePillLeft(id: string): Promise<{ red: boolean; running: boolean; complete: boolean }> {
  const { notes, complete } = await flipNotes(id);
  return { red: notes.some((note) => note.end === "red"), running: notes.some(stillRunning), complete };
}
