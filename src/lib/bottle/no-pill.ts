// A packet or a thread between the pills is something nobody can read either, so it holds the bottle like an unread pill does. The
// person may say that it was no pill, but only where the app saw none itself: every look it took at that spot came back, and not one
// of them saw a pill there. One look that failed, was cut short or missed a pill somewhere else is no such answer.
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import { tokenizeImprint } from "@/lib/match/imprint";
import type { PillReading } from "@/lib/verdict-engine";
import { nothingThere } from "./photo-look";
import type { BottleClump, BottlePill, Heard } from "./types";

const sawNone = (r: PillReading): boolean => r.pillVisible === false && !r.multiplePills && !r.guess && !r.odd && !r.unclear && !tokenizeImprint(r.imprintSides).length;
/** Every close-up look came back, and each said that there is no pill. */
export const emptyHanded = ({ readings, failed }: Heard): boolean => !failed && readings.length > 0 && readings.every(sawNone);

/** Its number was given for its outline alone. Nothing was read on it, in this photo or an earlier one, and nothing speaks against it. */
const onlyOutline = (p: BottlePill): boolean => Boolean(p.heard && emptyHanded(p.heard)) && sawNone(p.result.pill) && p.result.verdict === "UNSURE"
  && !p.previousVerdict && !p.carried && !p.fromPile && !p.fromRegion && !p.openPrint && !p.softened && !p.halves && !p.aiFlag;

/**
 * Marks what no look saw a pill in. `closer`: the regions a closer look was taken at, and whether every one of them came back empty. A
 * region nobody looked at closely, like one at the photo's edge, is never marked. Both looks at the whole photo must have come back,
 * found every other pill of it, and have nothing left over that could be this one.
 */
export function markNoPill(pills: BottlePill[], clumps: BottleClump[], { look, flags }: { look: AiPhotoReading | null; flags: AiFlags | null }, closer: ReadonlyMap<number, boolean>, image: { width: number; height: number }): { pills: BottlePill[]; clumps: BottleClump[] } {
  const spots = clumps.map((c, i) => !c.pile && !c.readAsOne && !c.minor && closer.get(i) === true), things = pills.map(onlyOutline);
  const boxes = pills.filter((_, i) => !things[i]).map((p) => p.box), others = [...clumps.map((c) => c.box), ...pills.filter((_, i) => things[i]).map((p) => p.box)];
  if (!boxes.length || ![...spots, ...things].some(Boolean) || !look || !flags || look.lost || flags.lost) return { pills, clumps };
  const [one, two] = [look, flags].map((its) => nothingThere(its, boxes, others, image));
  if (!one || !two) return { pills, clumps };
  const none = (at: number): boolean => one[at] && two[at];
  let thing = clumps.length;
  return { clumps: clumps.map((c, i) => (spots[i] && none(i) ? { ...c, noPill: true as const } : c)), pills: pills.map((p, i) => (things[i] && none(thing++) ? { ...p, noPill: true as const } : p)) };
}
