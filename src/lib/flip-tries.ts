// "Check one pill" can ask for the other side of the pill. The same first photo can then be continued more than once, and
// what one of those tries saw must not be gone in the next: a red stays red, and a doubt stays a doubt.
import type { CheckResult } from "./check-service";
import { noteFlip, type FlipNote } from "./flip-store";
import { isPositive, withoutMatch } from "./no-match";

/** Longer than a check may run (the route stops at 60 seconds), so an older try without an end never came to one. */
const STILL_RUNNING_MS = 75_000;
const WHY = {
  open: "Another photo of this pill left a doubt, so we can't be sure of it. Start a new check.",
  running: "Another photo of this pill is still being checked, so we can't be sure of it yet.",
  lost: "Your other photo of this pill couldn't be read, so we can't be sure of it. Take that photo again.",
  storage: "We couldn't look up your other photos of this pill, so we can't be sure of it. Start a new check.",
} as const;
const endOf = (result: CheckResult): FlipNote["end"] => (result.verdict === "MISMATCH" ? "red" : isPositive(result) ? "fine" : "open");

export type FlipTry = { settle: (result: CheckResult) => Promise<CheckResult>; lost: () => Promise<void> };
/** `withPhoto`: this try brings a photo of its own. Without one it can't make up for a photo that got lost. */
export async function startTry(id: string, withPhoto: boolean): Promise<FlipTry> {
  const mine: FlipNote = { try: crypto.randomUUID(), at: Date.now() };
  let ended = false;
  await noteFlip(id, mine);
  return {
    async settle(result) {
      ended = true;
      const { notes, complete } = await noteFlip(id, { ...mine, end: endOf(result), ...(result.verdict === "MISMATCH" ? { red: result } : {}) });
      const others = notes.filter((note) => note.try !== mine.try), red = others.find((note) => note.end === "red" && note.red)?.red;
      if (result.verdict === "MISMATCH") return result;
      if (red) return red;
      if (!isPositive(result)) return result;
      const running = others.some((note) => !note.end && Date.now() - note.at < STILL_RUNNING_MS);
      const why = !complete ? WHY.storage : others.some((note) => note.end === "open" || note.end === "red") ? WHY.open : running ? WHY.running
        : !withPhoto && others.some((note) => note.end === "lost" || !note.end) ? WHY.lost : null;
      if (!why) return result;
      const unsure = withoutMatch(result, why);
      await noteFlip(id, { ...mine, end: "open" });
      return unsure;
    },
    /** The photo was never read to the end. */
    async lost() { if (!ended) await noteFlip(id, { ...mine, end: "lost" }); },
  };
}
