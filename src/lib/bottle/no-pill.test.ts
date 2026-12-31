// "That was no pill" is offered only for what the app itself saw no pill in, with every look it took. One that failed, was cut short,
// or missed a pill somewhere else says nothing about a packet.
import { describe, expect, it } from "vitest";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import type { PillReading } from "@/lib/verdict-engine";
import { emptyHanded, markNoPill } from "./no-pill";
import { allMatch, inPhoto } from "./test-witness";
import type { BottleClump, BottlePill } from "./types";

const result = SAMPLE_RESULTS[0].result, read: PillReading = { ...result.pill, pillVisible: true, multiplePills: false }, none: PillReading = { ...read, imprintSides: [], imprintConfidence: 0, pillVisible: false, guess: null };
const image = { width: 1000, height: 1000 }, at = (x: number, y: number) => ({ x, y, width: 0.1, height: 0.06 }), middle = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const heard = (...readings: PillReading[]) => ({ readings, failed: 0 });
const pill = (n: number, extra: Partial<BottlePill> = {}): BottlePill => ({ number: n, box: at(0.1 + n * 0.15, 0.2), result: { ...result, verdict: "MATCH", pill: read }, heard: heard(read), ...extra });
const thing = (n: number, extra: Partial<BottlePill> = {}) => pill(n, { result: { ...result, verdict: "UNSURE", pill: none }, heard: heard(none), ...extra });
const spot = (extra: Partial<BottleClump> = {}): BottleClump => ({ kind: "touching", box: at(0.6, 0.7), relativeArea: 1, ...extra });
type Asked = { look: AiPhotoReading | null; flags: AiFlags | null };
/** Both looks at the whole photo saw these. */
const looks = (...boxes: { x: number; y: number; width: number; height: number }[]) => ({ look: { pills: boxes.map((b) => inPhoto(read, middle(b))) } as AiPhotoReading, flags: allMatch(boxes.map(middle)) });
const pills = [pill(1), pill(2), pill(3)], boxes = pills.map((p) => p.box);
/** Whether the region, or the pill after the three read ones, may be called no pill. */
const spotIs = (clump: BottleClump, asked: Asked = looks(...boxes), closer = new Map([[0, true]])) => markNoPill(pills, [clump], asked, closer, image).clumps[0].noPill;
const thingIs = (its: BottlePill, asked: Asked = looks(...boxes)) => markNoPill([...pills, its], [], asked, new Map(), image).pills.map((p) => p.noPill);

describe("what the app itself saw no pill in", () => {
  it("is a spot where neither look at the whole photo has anything, though both found every pill", () => {
    expect(spotIs(spot())).toBe(true); expect(spotIs(spot({ kind: "cutoff" }))).toBe(true); expect(thingIs(thing(4))).toEqual([undefined, undefined, undefined, true]);
  });
  it("is nothing a look saw something in, even one of them, and nothing a closer look read or failed at", () => {
    const { look, flags } = looks(...boxes), both = looks(...boxes, spot().box), numbered = looks(...boxes, thing(4).box);
    for (const asked of [both, { look: both.look, flags }, { look, flags: both.flags }]) expect(spotIs(spot(), asked)).toBeUndefined();
    for (const asked of [numbered, { look: numbered.look, flags }, { look, flags: numbered.flags }]) expect(thingIs(thing(4), asked)[3]).toBeUndefined();
    expect(spotIs(spot(), looks(...boxes), new Map([[0, false]]))).toBeUndefined();
  });
  it("is nothing nobody looked at closely, like a spot at the photo's edge or one pile too many", () => {
    for (const kind of ["touching", "cutoff"] as const) expect(spotIs(spot({ kind }), looks(...boxes), new Map())).toBeUndefined();
    expect(markNoPill(pills, [spot(), spot({ box: at(0.6, 0.5) })], looks(...boxes), new Map([[1, true]]), image).clumps.map((c) => c.noPill)).toEqual([undefined, true]);
  });
  it("is nothing when a look failed, was cut short, missed another pill, or saw one that is nowhere", () => {
    const { look, flags } = looks(...boxes), short = looks(...boxes.slice(1)), more = looks(...boxes, at(0.1, 0.9));
    for (const asked of [{ look: null, flags }, { look, flags: null }, { look: { pills: [] }, flags }, { look: { ...look, lost: true as const }, flags }, { look, flags: { ...flags, lost: true as const } }, short, { look, flags: short.flags }, more, { look, flags: more.flags }]) {
      expect(spotIs(spot(), asked)).toBeUndefined(); expect(thingIs(thing(4), asked)[3]).toBeUndefined();
    }
    // Without one real pill in the photo nothing shows that the looks saw anything at all.
    expect(markNoPill([thing(1)], [spot()], looks(), new Map([[0, true]]), image)).toEqual({ pills: [thing(1)], clumps: [spot()] });
  });
  it("is never a pile, a region read as one pill, or a pill with anything read on it", () => {
    for (const extra of [{ pile: { read: 1, count: 2, countConfidence: 1, mayBeHidden: false } }, { readAsOne: true }] as const) expect(spotIs(spot(extra))).toBeUndefined();
    const blank = { ...none, pillVisible: true };
    for (const extra of [{ heard: heard(blank) }, { heard: heard(none, blank) }, { heard: { readings: [none], failed: 1 } }, { heard: { readings: [], failed: 1 } }, { heard: heard({ ...none, imprintSides: ["93"] }) }, { heard: heard({ ...none, multiplePills: true }) }, { heard: undefined },
      { openPrint: true }, { softened: true }, { halves: true }, { aiFlag: true }, { carried: true }, { previousVerdict: "UNSURE" }, { fromPile: true }] as Partial<BottlePill>[]) expect(thingIs(thing(4, extra))[3]).toBeUndefined();
    // An earlier photo read something there: the two photos together say so.
    expect(thingIs(thing(4, { result: { ...result, verdict: "UNSURE", pill: read } }))[3]).toBeUndefined();
    expect(thingIs(thing(4, { result: { ...result, verdict: "MISMATCH", pill: none } }))[3]).toBeUndefined();
    expect(emptyHanded(heard())).toBe(false);
  });
  it("a cut-off pill that both looks saw stays one, and the packet beside it is still a packet", () => {
    const cut = spot({ kind: "cutoff", box: at(0, 0.5) }), packet = spot();
    expect(markNoPill(pills, [cut, packet], looks(...boxes, cut.box), new Map([[0, true], [1, true]]), image).clumps.map((c) => c.noPill)).toEqual([undefined, true]);
  });
});
