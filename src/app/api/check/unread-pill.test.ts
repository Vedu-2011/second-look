// A pill nobody could read stays with its bottle, through the real routes: the next pill reads fine, and the answer is on hold all
// the same, on every screen and on a second phone, until the person photographed it again or says they took it out of the bottle.
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { layout, scene } from "@/lib/bottle/test-scenes";
import { segmentBottle } from "@/lib/bottle/segment";
import { agrees, allMatch, inPhoto, sees } from "@/lib/bottle/test-witness";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { decide, type LabelReading, type PillReading } from "@/lib/verdict-engine";
import { requireWholePrint } from "@/lib/whole-print";

vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("@/lib/redis", () => ({ getRedis: vi.fn(() => null), key: (v: string) => "sl:" + v }));
vi.mock("@/lib/rate-limit", async (original) => ({ ...await original<typeof import("@/lib/rate-limit")>(), consumeCheckLimit: async () => ({ allowed: true, count: 1 }), consumePreparationLimit: async () => ({ allowed: true, count: 1 }) }));
vi.mock("@/lib/ai/readers", () => ({ readLabel: vi.fn(), readPill: vi.fn(), readPillGroup: vi.fn(), readPhoto: vi.fn(), readFlags: vi.fn() }));
vi.mock("@/lib/ai/explain", () => ({ explain: vi.fn(async () => ({ summary: "", pharmacyScript: "" })) }));
vi.mock("@/lib/check-service", () => ({ runCheck: vi.fn(), runResolvedCheck: vi.fn(), resolveLabelData: vi.fn() }));
const { POST: ONE } = await import("./route");
const { POST: POUR } = await import("../check-bottle/route");
const { POST: TYPED } = await import("../verify/route");
const { clearRateLimitForTests } = await import("@/lib/rate-limit");
const { readLabel, readPill, readPillGroup, readPhoto, readFlags } = await import("@/lib/ai/readers");
const { runCheck, runResolvedCheck, resolveLabelData } = await import("@/lib/check-service");
const { clearReadCacheForTests } = await import("@/lib/ai/read-cache");
const { getRedis } = await import("@/lib/redis");

const sample = SAMPLE_RESULTS[0].result, data = { labelProduct: sample.labelProduct, sameDrugProducts: [sample.labelProduct!] };
type Pill = PillReading & Record<string, unknown>;
const right = { ...sample.pill, pillVisible: true, multiplePills: false } as Pill, blank = { ...right, imprintSides: [], imprintConfidence: 0 } as Pill;
const wrong = { ...right, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 } as Pill, faint = { ...wrong, imprintConfidence: 0.6 } as Pill;
const label = { ...sample.label, isPrescriptionLabel: true } as LabelReading;
/** Every photo is another one, as with a real camera. */
let shots = 0;
const shoot = async () => ({ dataUrl: `data:image/png;base64,${(await sharp({ create: { width: 24, height: 24, channels: 3, background: { r: ++shots % 256, g: 200, b: 90 } } }).png().toBuffer()).toString("base64")}` });
const photo = await shoot();
const pile = await scene(6), blob = (b: Buffer) => new Blob([new Uint8Array(b)], { type: "image/png" });
const events = async (response: Response) => (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
const post = (body: object) => ONE(new Request("http://localhost/api/check", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const answer = (all: { type: string }[]) => all.findLast((event) => event.type !== "held" && event.type !== "unread") as never as { type: string; continuationId: string; result: { verdict: string; reasons: string[]; decision: { verdict: string } } };

/** A new "Check one pill" of this bottle: a new check id, as after "Start over" or a reload. */
const one = async (bottleId: string, pill: Pill, more: object = {}) => {
  vi.mocked(readPill).mockResolvedValue(pill as never);
  return events(await post({ labelImage: photo, pillImage: await shoot(), checkId: crypto.randomUUID(), bottleId, allowFlip: false, ...more }));
};
const side = async (continuationId: string, pill: Pill, more: object = {}) => { vi.mocked(readPill).mockResolvedValue(pill as never); return events(await post({ continuationId, otherSideImage: await shoot(), ...more })); };
/** A new pour of this bottle, as after a reload: only the bottle's number is known. */
const pour = async (bottleId: string, pill: Pill, more: Record<string, string> = {}, shot = pile) => {
  clearReadCacheForTests(); vi.mocked(readPill).mockResolvedValue(pill as never); vi.mocked(readPhoto).mockImplementation(sees(pill as never));
  const form = new FormData(); form.set("labelImage", blob(await scene(1)), "label.png"); form.set("bottleImage", blob(shot), "bottle.png"); form.set("bottleId", bottleId);
  for (const [name, value] of Object.entries(more)) form.set(name, value);
  return events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })));
};
/** The same picture with a faint grain, so no two close-ups are the same picture. */
const grainy = async (shot: Buffer) => {
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i++) { const at = Math.floor(i / 3), x = at % info.width, y = Math.floor(at / info.width); data[i] = Math.max(0, data[i] - ((Math.imul(x * 1619 + y * 31337, 1103515245) >>> 24) % 3)); }
  return sharp(data, { raw: info }).png().toBuffer();
};
const grain = await grainy(pile);
/** The same, but every pill has a reading of its own. Those past the end of the list are right. */
const mixed = async (bottleId: string, pills: readonly Pill[], more: Record<string, string> = {}, shot = grain) => {
  const { crops, boxes } = await segmentBottle(shot), whose = new Map(crops.map((crop, i) => [crop.toString("base64"), pills[i] ?? right])); expect(whose.size).toBe(crops.length);
  clearReadCacheForTests();
  vi.mocked(readPill).mockImplementation(async (crop) => { const pill = whose.get(crop.base64); if (!pill) throw new Error("The extra look failed"); return structuredClone(pill) as never; });
  vi.mocked(readPhoto).mockResolvedValue({ pills: boxes.map((b, i) => inPhoto(pills[i] ?? right, { x: b.x + b.width / 2, y: b.y + b.height / 2 })) } as never);
  const form = new FormData(); form.set("labelImage", blob(await scene(1)), "label.png"); form.set("bottleImage", blob(shot), "bottle.png"); form.set("bottleId", bottleId);
  for (const [name, value] of Object.entries(more)) form.set(name, value);
  return events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })));
};
const verdict = (all: { type: string }[]) => { const last = answer(all); return last.type !== "result" ? last.type : last.result.decision?.verdict ?? last.result.verdict; };
type Unread = { mine?: string; others: string[]; pills: number; again?: string; noPill?: { ids: string[]; count: number; all?: true } };
const unread = (all: { type: string }[]) => (all.find((event) => event.type === "unread") as never as { unread: Unread } | undefined)?.unread;
const words = (all: { type: string }[]) => JSON.stringify(answer(all).result);
/** As /type sends it when the person says that the letters are hard to read. */
const unsure = { ...right, imprintConfidence: 0.4 } as Pill;
const typed = async (bottleId: string, pill: Pill, more: object = {}) => {
  const response = await TYPED(new Request("http://localhost/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: { drugName: label.drugName, strength: label.strength ?? undefined }, bottleId,
    pill: { imprintSides: pill.imprintSides, imprintConfidence: pill.imprintConfidence, colors: right.colors, colorConfidence: 1, shape: right.shape, shapeConfidence: 1, guess: null }, ...more }) }));
  return await response.json() as { verdict: string; reasons: string[]; unread?: Unread; tookOut?: true };
};

beforeEach(() => {
  clearRateLimitForTests();
  vi.mocked(getRedis).mockReturnValue(null); clearReadCacheForTests();
  vi.mocked(readLabel).mockResolvedValue(label as never); vi.mocked(readFlags).mockImplementation(agrees);
  vi.mocked(resolveLabelData).mockResolvedValue({ data } as never);
  vi.mocked(runCheck).mockImplementation(async (l, p) => requireWholePrint({ ...structuredClone(sample), ...decide(l, p, data), label: l, pill: p }));
  vi.mocked(runResolvedCheck).mockImplementation(async (l, p) => ({ ...structuredClone(sample), ...decide(l, p, data), label: l, pill: p }));
});

describe("a pill nobody could read", () => {
  it("isn't forgotten because the next one reads fine, and not because the one after that does", async () => {
    const bottle = crypto.randomUUID(), first = await one(bottle, blank);
    expect(verdict(first)).toBe("UNSURE"); const mine = unread(first)!.mine!; expect(mine).toBeTruthy(); expect(unread(first)!.others).toEqual([]);
    for (let next = 0; next < 2; next++) {
      const after = await one(bottle, right); expect(verdict(after)).toBe("UNSURE"); expect(words(after)).toContain("nobody could read");
      expect(unread(after)).toMatchObject({ others: [mine], pills: 1 }); expect(unread(after)!.mine).toBeUndefined();
    }
  });
  it("holds the pour, and what is typed, too", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!;
    const poured = await pour(bottle, right); expect(answer(poured).result.decision).toMatchObject({ verdict: "UNSURE", title: "A pill in another photo couldn't be read." }); expect(unread(poured)).toMatchObject({ others: [mine], pills: 1 });
    expect(await typed(bottle, right)).toMatchObject({ verdict: "UNSURE", unread: { others: [mine], pills: 1 } });
  });
  it("holds the answer on a second phone that knows the bottle by a number of its own", async () => {
    const here = crypto.randomUUID(), there = crypto.randomUUID(), { mine } = unread(await one(here, blank))!;
    const next = await one(there, right, { sameBottles: [here] }); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.others).toEqual([mine]);
    expect(verdict(await one(there, right))).toBe("UNSURE"); // joined from now on
    expect(verdict(await one(crypto.randomUUID(), right))).toBe("MATCH");
  });
  it("typed as unclear, it holds the photos after it", async () => {
    const bottle = crypto.randomUUID(), first = await typed(bottle, unsure);
    expect(first.verdict).toBe("UNSURE"); expect(first.unread?.mine).toBeTruthy(); expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
  it("in a pour, it holds one pill after it", async () => {
    const bottle = crypto.randomUUID(), first = await pour(bottle, blank); expect(verdict(first)).toBe("UNSURE"); expect(unread(first)!.mine).toBeTruthy();
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.pills).toBeGreaterThan(1);
  });
  it.each(["G", "12"])("a pour that shows only \"%s\" of each \"G;12\" is something else: checked one at a time, right pills are fine", async (side) => {
    const bottle = crypto.randomUUID(), half = { ...right, imprintSides: [side] } as Pill; expect(right.imprintSides).toEqual(["G", "12"]);
    const poured = await pour(bottle, half); expect(verdict(poured)).toBe("UNSURE"); expect(unread(poured)).toBeUndefined();
    const next = await one(bottle, right); expect(verdict(next)).toBe("MATCH"); expect(unread(next)).toBeUndefined();
  });
  it("also when other pills are added to that pour with \"Check more pills\"", async () => {
    const bottle = crypto.randomUUID(), first = await pour(bottle, blank), { shareId, continuationToken } = answer(first) as never as { shareId: string; continuationToken: string };
    const more = await pour(bottle, right, { morePillsOf: shareId, continuationToken }, await scene(4));
    expect(verdict(more)).toBe("UNSURE"); expect(unread(more)!.others).toEqual([unread(first)!.mine]); expect(verdict(await one(bottle, right))).toBe("UNSURE");
    const again = await pour(bottle, right, { previousId: shareId, continuationToken }); expect(verdict(again)).toBe("MATCH"); // The first photo's own next photo settles it.
    expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("adding pills to a pour that was fine is fine", async () => {
    const bottle = crypto.randomUUID(), { shareId, continuationToken } = answer(await pour(bottle, right)) as never as { shareId: string; continuationToken: string };
    const more = await pour(bottle, right, { morePillsOf: shareId, continuationToken }, await scene(4)); expect(verdict(more)).toBe("MATCH"); expect(unread(more)).toBeUndefined();
  });
  it.each([["pills that touch", 2, 4, () => scene(6, { touching: true })], ["a pill cut off at the edge", 1, 4, () => layout([{ cx: 200, cy: 300 }, { cx: 500, cy: 300 }, { cx: 800, cy: 300 }, { cx: 500, cy: 600 }, { cx: 1190, cy: 600 }])]] as const)("so do %s, that nobody read", async (_, some, atLeast, shot) => {
    const bottle = crypto.randomUUID(), first = await pour(bottle, right, {}, await shot()); expect(verdict(first)).toBe("UNSURE"); expect(unread(first)?.mine).toBeTruthy();
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.pills).toBe(some);
    expect(verdict(await pour(bottle, right, {}, await scene(atLeast)))).toBe("UNSURE");
    const few = await pour(bottle, right, { unreadSame: unread(first)!.mine! }, await scene(atLeast - 1)); expect(verdict(few)).toBe("UNSURE");
    expect(verdict(await pour(bottle, right, { unreadSame: unread(first)!.mine! }, await scene(atLeast)))).toBe("MATCH"); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it.each([["may hide a pill", { mayBeHidden: true, countConfidence: 0.95 }], ["was hard to count", { mayBeHidden: false, countConfidence: 0.3 }]])("so does a pile that %s", async (_, seen) => {
    const bottle = crypto.randomUUID(), inPile = (x: number) => ({ ...right, center: { x, y: 0.5 }, box: { x: x - 0.18, y: 0.2, width: 0.36, height: 0.6 }, imprintConfidence: 0.95, colorConfidence: 0.95, shapeConfidence: 0.95, form: "tablet", partlyHidden: false, photoProblems: [] });
    vi.mocked(readPillGroup).mockResolvedValueOnce({ pills: [inPile(0.3), inPile(0.7)], pileCount: 2, countConfidence: seen.countConfidence, somePillsMayBeHidden: seen.mayBeHidden } as never);
    const first = await pour(bottle, right, {}, await scene(6, { touching: true })); expect(verdict(first)).toBe("UNSURE"); expect(unread(first)?.mine).toBeTruthy();
    expect(verdict(await one(bottle, right))).toBe("UNSURE"); expect(verdict(await pour(bottle, right, { unreadSame: unread(first)!.mine! }))).toBe("MATCH"); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("something that is no pill never asks for more pills than there are", async () => {
    const pills = [{ cx: 200, cy: 300 }, { cx: 500, cy: 300 }, { cx: 800, cy: 300 }, { cx: 500, cy: 600 }], bottle = crypto.randomUUID();
    const first = await pour(bottle, right, {}, await layout([...pills, { cx: 900, cy: 760, rx: 130, ry: 80, rect: true, color: "#e8e4da" }])); expect(verdict(first)).toBe("UNSURE"); expect(unread(first)?.mine).toBeTruthy();
    expect(verdict(await pour(bottle, right, { unreadSame: unread(first)!.mine! }, await layout(pills)))).toBe("MATCH");
  });
  it.each(["sameBottleAs", "morePillsOf"])("so does the photo it is checked beside (%s), when that one's note never reached the bottle", async (field) => {
    const first = await pour(crypto.randomUUID(), blank), { shareId, continuationToken } = answer(first) as never as { shareId: string; continuationToken: string };
    const bottle = crypto.randomUUID(), next = await pour(bottle, right, { [field]: shareId, continuationToken }); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.others).toHaveLength(1);
    expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
  it("nudged apart and snapped again, pills that touched hold nothing", async () => {
    const pills = (second: number) => layout([{ cx: 130, cy: 200 }, { cx: second, cy: 200 }, { cx: 560, cy: 200 }, { cx: 800, cy: 200 }, { cx: 560, cy: 500 }].map((p) => ({ ...p, rx: 42, ry: 27 })));
    const bottle = crypto.randomUUID(), first = await pour(bottle, right, {}, await pills(185)), { shareId, continuationToken } = answer(first) as never as { shareId: string; continuationToken: string };
    expect(unread(first)?.mine).toBeTruthy();
    expect(verdict(await pour(bottle, right, { previousId: shareId, continuationToken }, await pills(230)))).toBe("MATCH"); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("also when its photo was sent twice, as after a lost connection, and both tries ended together", async () => {
    const bottle = crypto.randomUUID(), checkId = "a".repeat(32), sheet = await scene(1); await mixed(crypto.randomUUID(), [blank]); // Now the readers know that picture.
    const twice = await Promise.all([1, 2].map(async () => { const form = new FormData(); form.set("labelImage", blob(sheet), "label.png"); form.set("bottleImage", blob(grain), "bottle.png"); form.set("bottleId", bottle); form.set("checkId", checkId); return events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form }))); }));
    for (const its of twice) expect(verdict(its)).not.toBe("MATCH");
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)).toMatchObject({ pills: 1 }); expect(verdict(await one(bottle, right, { unread: { same: unread(next)!.others } }))).toBe("MATCH");
    const alone = crypto.randomUUID(), body = { labelImage: photo, pillImage: await shoot(), checkId: crypto.randomUUID(), bottleId: alone, allowFlip: false }; vi.mocked(readPill).mockResolvedValue(blank as never); await Promise.all([1, 2].map(async () => events(await post(body))));
    const after = await one(alone, right); expect(verdict(after)).toBe("UNSURE"); expect(unread(after)).toMatchObject({ pills: 1 });
  });
  it("also when the page asked for its other side and never got it", async () => {
    const bottle = crypto.randomUUID(), asked = await one(bottle, blank, { allowFlip: true }); expect(answer(asked).type).toBe("flip");
    expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
});

const part = (...sides: string[]) => ({ ...right, imprintSides: sides }) as Pill;
describe("something the app itself saw no pill in", () => {
  const PILLS = [{ cx: 200, cy: 300 }, { cx: 500, cy: 300 }, { cx: 800, cy: 300 }, { cx: 500, cy: 600 }], PACKET: Parameters<typeof layout>[0][number] = { cx: 900, cy: 760, rx: 130, ry: 80, rect: true, color: "#e8e4da" };
  /** Cotton as big and as pale as a pill, so its outline gets a number. In another color it would be a pill that looks different. */
  const SMALL: typeof PACKET = { cx: 900, cy: 760 };
  const nothing = { ...blank, pillVisible: false, colors: [], colorConfidence: 0, shapeConfidence: 0 } as Pill;
  /** Four right pills and a packet. `close`: what the close-ups of the packet say. `look`, `flags`: whether that look at the whole photo has a pill there. */
  const beside = async (bottleId: string, { close = nothing, look = false, flags = false, packet: thing = PACKET, broken, fields = {} }: { fields?: Record<string, string>; close?: Pill; look?: boolean; flags?: boolean; packet?: typeof PACKET; broken?: "readPhoto" | "readFlags" } = {}) => {
    const shot = await grainy(await layout([...PILLS, thing])), { boxes, clumps, crops } = await segmentBottle(shot); expect([boxes.length, clumps.length]).toEqual(thing.rect ? [4, 1] : [5, 0]);
    const at = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }), isPill = (b: { x: number; y: number; width: number; height: number }) => at(b).y < 0.7;
    const whose = new Map(crops.map((crop, i) => [crop.toString("base64"), isPill(boxes[i]) ? right : close]));
    const seen = (packet: boolean) => [...boxes, ...clumps.map((c) => c.box)].filter((b) => packet || isPill(b)).map(at);
    clearReadCacheForTests();
    vi.mocked(readPill).mockImplementation(async (crop) => structuredClone(whose.get(crop.base64) ?? close) as never);
    const there = close.pillVisible !== false;
    vi.mocked(readPillGroup).mockResolvedValue({ pills: there ? [{ ...close, center: { x: 0.5, y: 0.5 }, box: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }, colorConfidence: 0.95, shapeConfidence: 0.95, form: "tablet", partlyHidden: false, photoProblems: [] }] : [], pileCount: there ? 1 : 0, countConfidence: 0.9, somePillsMayBeHidden: false } as never);
    vi.mocked(readPhoto).mockResolvedValue({ pills: seen(look).map((p) => inPhoto(right, p)) } as never); vi.mocked(readFlags).mockResolvedValue(allMatch(seen(flags)) as never);
    if (broken) vi.mocked({ readPhoto, readFlags }[broken]).mockRejectedValue(new Error("gone"));
    const form = new FormData(); form.set("labelImage", blob(await scene(1)), "label.png"); form.set("bottleImage", blob(shot), "bottle.png"); form.set("bottleId", bottleId); for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })));
  };
  const usual = () => { vi.mocked(readFlags).mockImplementation(agrees); };
  const SIZES = [["a big one", PACKET], ["one as big as a pill", SMALL]] as const;
  it.each(SIZES)("holds the bottle until the person says that it was no pill: %s", async (_, packet) => {
    const bottle = crypto.randomUUID(), first = await beside(bottle, { packet }), { mine, noPill } = unread(first)!; expect(verdict(first)).toBe("UNSURE"); expect(noPill).toMatchObject({ ids: [mine], all: true }); usual();
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)).toMatchObject({ others: [mine], noPill: { ids: [mine], all: true } });
    const told = await one(bottle, right, { unread: { none: [mine!] } }); expect(verdict(told)).toBe("MATCH"); expect(unread(told)).toBeUndefined(); expect(words(told)).not.toContain("took");
    expect(verdict(await one(bottle, right))).toBe("MATCH"); expect(verdict(await pour(bottle, right))).toBe("MATCH");
  });
  it("also said with the next pour, or beside typed letters", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await beside(bottle))!; usual(); expect(verdict(await pour(bottle, right, { unreadNone: mine! }))).toBe("MATCH");
    const other = crypto.randomUUID(), its = unread(await beside(other))!; expect((await typed(other, right)).unread?.pills).toBeGreaterThan(0); const said = await typed(other, right, { unread: { none: [its.mine!] } }); expect(said.unread).toBeUndefined(); expect(said.tookOut).toBeUndefined();
  });
  it.each(SIZES.flatMap(([size, packet]) => [["a close-up saw a blank pill", { close: blank }], ["a close-up read a print", { close: part("G") }], ["a close-up was blurry, but saw a pill", { close: { ...right, imprintConfidence: 0.3 } as Pill }], ["the look at the whole photo has a pill there", { look: true }], ["the other look at it has a pill there", { flags: true }],
    ["the look at the whole photo didn't come back", { broken: "readPhoto" as const }], ["the other look at it didn't come back", { broken: "readFlags" as const }]].map(([what, how]) => [`${what}, ${size}`, { ...how as object, packet }] as const)))("is never offered, and does nothing, when %s", async (_, how) => {
    const bottle = crypto.randomUUID(), first = await beside(bottle, how); expect(["UNSURE", "FACE_DOWN"]).toContain(verdict(first)); expect(unread(first)?.noPill).toBeUndefined(); usual();
    const next = await one(bottle, right), open = unread(next)!; expect(verdict(next)).toBe("UNSURE"); expect(open.noPill).toBeUndefined(); expect(open.others).toHaveLength(1);
    const told = await one(bottle, right, { unread: { none: open.others } }); expect(verdict(told)).toBe("UNSURE"); expect(unread(told)!.others).toEqual(open.others);
  });
  it("is never offered for what no close-up was taken of: a pill cut off at the edge that both looks at the whole photo missed", async () => {
    const bottle = crypto.randomUUID(), shot = await grainy(await layout([...PILLS, { cx: 1180, cy: 760 }])), { boxes, clumps } = await segmentBottle(shot); expect(boxes).toHaveLength(4); expect(clumps).toMatchObject([{ kind: "cutoff" }]);
    const places = boxes.map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
    clearReadCacheForTests(); vi.mocked(readPill).mockResolvedValue(right as never); vi.mocked(readPhoto).mockResolvedValue({ pills: places.map((p) => inPhoto(right, p)) } as never); vi.mocked(readFlags).mockResolvedValue(allMatch(places) as never);
    const form = new FormData(); form.set("labelImage", blob(await scene(1)), "label.png"); form.set("bottleImage", blob(shot), "bottle.png"); form.set("bottleId", bottle);
    const first = await events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form }))), { mine, noPill } = unread(first)!; expect(verdict(first)).toBe("UNSURE"); expect(mine).toBeTruthy(); expect(noPill).toBeUndefined(); usual();
    const told = await one(bottle, right, { unread: { none: [mine!] } }); expect(verdict(told)).toBe("UNSURE"); expect(unread(told)!.others).toEqual([mine]);
  });
  it.each([["photographed again as the same pills", false], ["sent again, the very same try", true]])("doesn't stand in for a pill that was seen before and couldn't be read: %s", async (_, retry) => {
    const bottle = crypto.randomUUID(), checkId = "a".repeat(32), first = await beside(bottle, { packet: SMALL, close: blank, look: true, flags: true, fields: { checkId } }), { mine } = unread(first)!; expect(mine).toBeTruthy(); expect(unread(first)!.noPill).toBeUndefined();
    const second = await beside(bottle, { packet: SMALL, fields: retry ? { checkId } : { unreadSame: mine! } }), its = unread(second)!; expect(verdict(second)).toBe("UNSURE"); expect(its).toMatchObject({ mine: expect.any(String), others: [] }); expect(its.noPill).toBeUndefined(); usual();
    const told = await one(bottle, right, { unread: { none: [its.mine!, mine!] } }); expect(verdict(told)).toBe("UNSURE"); expect(unread(told)).toMatchObject({ others: [its.mine], pills: 1 }); expect(unread(told)!.noPill).toBeUndefined();
    expect(verdict(await one(bottle, right, { unread: { same: [its.mine!] } }))).toBe("MATCH");
  });
  it.each([["photographed again as the same pills", false], ["sent again, the very same try", true]])("nor does it in the next photo of that pour, after \"Snap again\": %s", async (_, retry) => {
    const bottle = crypto.randomUUID(), checkId = "b".repeat(32), { mine } = unread(await beside(bottle, { packet: SMALL, close: blank, look: true, flags: true, fields: { checkId } }))!;
    const second = await beside(bottle, { packet: SMALL, fields: retry ? { checkId } : { unreadSame: mine! } }), { shareId, continuationToken } = answer(second) as never as { shareId: string; continuationToken: string };
    const third = await beside(bottle, { packet: { cx: 930, cy: 750 }, fields: { previousId: shareId, continuationToken } }), its = unread(third)!; expect(verdict(third)).toBe("UNSURE"); expect(its.mine).toBeTruthy(); expect(its.noPill).toBeUndefined(); usual();
    const told = await one(bottle, right, { unread: { none: [its.mine!] } }); expect(verdict(told)).toBe("UNSURE"); expect(unread(told)).toMatchObject({ others: [its.mine], pills: 1 }); expect(unread(told)!.noPill).toBeUndefined();
    expect(verdict(await one(bottle, right, { unread: { same: [its.mine!] } }))).toBe("MATCH");
  });
  it("after \"Snap again\" it can still be called no pill when no photo before it had a pill that was seen", async () => {
    const bottle = crypto.randomUUID(), { shareId, continuationToken } = answer(await beside(bottle, { packet: SMALL })) as never as { shareId: string; continuationToken: string };
    const next = await beside(bottle, { packet: { cx: 930, cy: 750 }, fields: { previousId: shareId, continuationToken } }), { mine, noPill } = unread(next)!; expect(noPill).toMatchObject({ ids: [mine], all: true }); usual();
    expect(verdict(await one(bottle, right, { unread: { none: [mine!] } }))).toBe("MATCH");
  });
  it("it says nothing about a real pill nobody could read, in that photo or another", async () => {
    const bottle = crypto.randomUUID(), lone = unread(await one(bottle, blank))!.mine!, { mine } = unread(await beside(bottle))!; usual();
    const told = await one(bottle, right, { unread: { none: [mine!, lone] } }); expect(verdict(told)).toBe("UNSURE"); expect(unread(told)).toMatchObject({ others: [lone], pills: 1 }); expect(unread(told)!.noPill).toBeUndefined();
  });
});

describe("a pill of which only a part was read", () => {
  it.each([["one side of its print", part("G")], ["the other side", part("12")], ["its print, but blurry", { ...right, imprintConfidence: 0.4 } as Pill],
    ["its print, and no color", { ...right, colors: [], colorConfidence: 0 } as Pill]])("holds the bottle when the others were read fully: %s", async (_, half) => {
    const bottle = crypto.randomUUID(), first = await mixed(bottle, [half]); expect(verdict(first)).toBe("UNSURE"); expect(unread(first)).toMatchObject({ mine: expect.any(String), others: [] });
    const { mine } = unread(first)!;
    const poured = await pour(bottle, right); expect(answer(poured).result.decision).toMatchObject({ verdict: "UNSURE", title: "A pill in another photo couldn't be read." }); expect(unread(poured)).toMatchObject({ others: [mine], pills: 1 });
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)).toMatchObject({ others: [mine], pills: 1 });
    expect(await typed(bottle, right)).toMatchObject({ verdict: "UNSURE", unread: { others: [mine], pills: 1 } });
  });
  it("two of them are two pills", async () => {
    const bottle = crypto.randomUUID(); await mixed(bottle, [part("G"), part("12")]); expect(unread(await one(bottle, right))!.pills).toBe(2);
  });
  it.each(["same", "out"] as const)("photographed again, or taken out, it holds nothing: %s", async (how) => {
    const bottle = crypto.randomUUID(), { mine } = unread(await mixed(bottle, [part("12")]))!;
    const next = await one(bottle, right, { unread: { [how]: [mine] } }); expect(verdict(next)).toBe("MATCH"); expect(unread(next)).toBeUndefined();
    expect(verdict(await pour(bottle, right))).toBe("MATCH");
  });
  it("so does the next photo of that pour, and the same pills poured again", async () => {
    const bottle = crypto.randomUUID(), first = await mixed(bottle, [part("12")]), { shareId, continuationToken } = answer(first) as never as { shareId: string; continuationToken: string };
    expect(verdict(await pour(bottle, right, { previousId: shareId, continuationToken }, await scene(6, { background: "#eeeeee" })))).toBe("MATCH"); expect(verdict(await one(bottle, right))).toBe("MATCH");
    const other = crypto.randomUUID(), { mine } = unread(await mixed(other, [part("12")]))!;
    expect(verdict(await pour(other, right, { unreadSame: mine! }))).toBe("MATCH"); expect(verdict(await one(other, right))).toBe("MATCH");
  });
  it("holds nothing when no pill in the photo was read fully", async () => {
    const bottle = crypto.randomUUID(), first = await mixed(bottle, [part("G"), part("12"), part("12"), part("G"), part("G"), part("12")]);
    expect(verdict(first)).toBe("UNSURE"); expect(unread(first)).toBeUndefined(); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("alone in a photo it holds nothing either", async () => {
    const bottle = crypto.randomUUID(), first = await one(bottle, part("12")); expect(verdict(first)).toBe("UNSURE"); expect(unread(first)).toBeUndefined(); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
});
describe("a pill of which only a part was read can't stand in for one nobody could read", () => {
  /** The bottle still has one unread pill, whichever photo it is remembered by, and reading it fully ends that. */
  const stillOne = async (bottle: string) => {
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.pills).toBe(1);
    expect(verdict(await one(bottle, right, { unread: { same: unread(next)!.others } }))).toBe("MATCH"); expect(verdict(await one(bottle, right))).toBe("MATCH");
  };
  it("photographed again", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!, again = await one(bottle, part("12"), { unread: { same: [mine] } });
    expect(verdict(again)).toBe("UNSURE"); expect(unread(again)).toMatchObject({ mine: expect.any(String), others: [] }); await stillOne(bottle);
  });
  it("the very same photo, read better the second time", async () => {
    const bottle = crypto.randomUUID(), pillImage = await shoot(); await one(bottle, blank, { pillImage }); clearReadCacheForTests(); await one(bottle, part("12"), { pillImage }); await stillOne(bottle);
  });
  it("its other side", async () => {
    const bottle = crypto.randomUUID(), asked = answer(await one(bottle, blank, { allowFlip: true })), both = await side(asked.continuationId, part("12")); expect(verdict(both)).toBe("UNSURE"); await stillOne(bottle);
  });
  it("the first side of a photo that is then asked to be turned over, and never is", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!, asked = await one(bottle, part("12"), { allowFlip: true, unread: { same: [mine] } }); expect(answer(asked).type).toBe("flip"); await stillOne(bottle);
  });
  it("nor with \"Skip: use the first photo\"; its other side does", async () => {
    const start = async () => { const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!; return { bottle, id: answer(await one(bottle, part("12"), { allowFlip: true, unread: { same: [mine] } })).continuationId }; };
    const skipped = await start(); expect(verdict(await events(await post({ continuationId: skipped.id, skipFlip: true })))).toBe("UNSURE"); await stillOne(skipped.bottle);
    const turned = await start(); expect(verdict(await side(turned.id, part("G")))).toBe("MATCH"); expect(verdict(await one(turned.bottle, right))).toBe("MATCH");
  });
  it("typed", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!, next = await typed(bottle, part("12"), { unread: { same: [mine] } });
    expect(next.verdict).toBe("UNSURE"); expect(next.unread?.mine).toBeTruthy(); await stillOne(bottle);
  });
  it("one pill of a pile takes one with it, not all", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await pour(bottle, blank, {}, await scene(3)))!, next = await one(bottle, part("12"), { unread: { same: [mine] } });
    expect(unread(next)).toMatchObject({ mine: expect.any(String), others: [mine], pills: 2 });
  });
  it("in a pour of which no pill was read fully", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!; expect(verdict(await pour(bottle, part("12"), { unreadSame: mine! }))).toBe("UNSURE"); await stillOne(bottle);
  });
  it("in a pour that was read fully but for that one", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!, next = await mixed(bottle, [part("12")], { unreadSame: mine! });
    expect(unread(next)).toMatchObject({ mine: expect.any(String), others: [] }); await stillOne(bottle);
  });
});

describe("photographed again, it is not held against the bottle any more", () => {
  it("the retake says which pill it is", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!;
    const next = await one(bottle, right, { unread: { same: [mine] } }); expect(verdict(next)).toBe("MATCH"); expect(unread(next)).toBeUndefined(); expect(words(next)).not.toContain("tookOut");
    expect(verdict(await one(bottle, right))).toBe("MATCH"); expect(verdict(await pour(bottle, right))).toBe("MATCH");
  });
  it("a retake that can't be read either stays open, as one pill", async () => {
    const bottle = crypto.randomUUID(), first = unread(await one(bottle, blank))!, second = unread(await one(bottle, blank, { unread: { same: [first.mine] } }))!;
    expect(second.others).toEqual([]); const next = await one(bottle, right); expect(unread(next)).toMatchObject({ others: [second.mine], pills: 1 });
    expect(verdict(await one(bottle, right, { unread: { same: [second.mine] } }))).toBe("MATCH");
  });
  it("its other side is the same pill, without a word", async () => {
    const bottle = crypto.randomUUID(), asked = answer(await one(bottle, blank, { allowFlip: true }));
    const both = await side(asked.continuationId, right); expect(verdict(both)).toBe("MATCH"); expect(unread(both)).toBeUndefined();
    expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("so is the very same photo", async () => {
    const bottle = crypto.randomUUID(), pillImage = await shoot(); await one(bottle, blank, { pillImage });
    expect(verdict(await one(bottle, right, { pillImage }))).toBe("MATCH");
  });
  it("typed again it is", async () => {
    const bottle = crypto.randomUUID(), { mine } = (await typed(bottle, unsure)).unread!;
    expect(await typed(bottle, right, { unread: { same: [mine] } })).toMatchObject({ verdict: "MATCH" });
  });
  it("said only afterwards: the photo that was fine is not read again", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!, checkId = crypto.randomUUID(), held = unread(await one(bottle, right, { checkId }))!;
    vi.mocked(readPill).mockClear(); expect(held.again).toBeTruthy();
    const next = await events(await post({ continuationId: held.again, skipFlip: true, unread: { same: [mine] } }));
    expect(verdict(next)).toBe("MATCH"); expect(vi.mocked(readPill)).not.toHaveBeenCalled(); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("one photo of one pill can't be two unread pills of a pour", async () => {
    const bottle = crypto.randomUUID(), first = unread(await pour(bottle, blank))!;
    const next = await one(bottle, right, { unread: { same: [first.mine] } }); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.others).toEqual([first.mine]);
  });
  it("sending one check again and again closes one pill, not all of them", async () => {
    const bottle = crypto.randomUUID(), first = unread(await pour(bottle, blank))!, checkId = crypto.randomUUID(), count = unread(await one(bottle, right))!.pills;
    for (let again = 0; again < 3; again++) expect(unread(await one(bottle, right, { checkId, unread: { same: [first.mine] } }))!.pills).toBe(count - 1);
  });
  it("the pour shows them all again; a smaller one can't", async () => {
    const more = await scene(6, { background: "#eeeeee" }), small = await scene(2), bottle = crypto.randomUUID(), { mine } = unread(await pour(bottle, blank))!;
    const few = await pour(bottle, right, { unreadSame: mine! }, small); expect(verdict(few)).toBe("UNSURE"); expect(unread(few)!.others).toEqual([mine]);
    expect(verdict(await pour(bottle, right, { unreadSame: mine! }, more))).toBe("MATCH"); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
});

describe("taken out of the bottle", () => {
  it("the answer can be fine again, and it and those after it say so in words", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!;
    const next = await one(bottle, right, { unread: { out: [mine] } }); expect(verdict(next)).toBe("MATCH"); expect(words(next)).toContain('"tookOut":true');
    expect(words(await one(bottle, right))).toContain('"tookOut":true'); expect(words(await pour(bottle, right))).toContain('"tookOut":true'); expect(await typed(bottle, right)).toMatchObject({ verdict: "MATCH", tookOut: true });
  });
  it("said on the pour, for all of a pile", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await pour(bottle, blank))!;
    const next = await pour(bottle, right, { unreadOut: mine! }, await scene(2)); expect(verdict(next)).toBe("MATCH"); expect(words(next)).toContain('"tookOut":true');
  });
  it("said by a photo that is itself unread: the new one is still open", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!, next = unread(await one(bottle, blank, { unread: { out: [mine] } }))!;
    expect(next.others).toEqual([]); expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
});

describe("what a person says can't take anything else away", () => {
  it.each([["a red", wrong], ["a faint wrong print", faint], ["another color", { ...blank, colors: ["pink"] } as Pill], ["another medicine's name", { ...blank, guess: { drugName: "Lipitor", strength: "20 mg" } } as Pill]])("not %s", async (_, pill) => {
    const bottle = crypto.randomUUID(), first = await one(bottle, pill); expect(unread(first)?.mine).toBeUndefined();
    const { bottleNotes } = await import("@/lib/result-store"), all = (await bottleNotes(`bottle-${bottle}`)).notes.map((note) => note.id);
    for (const how of [{ same: all }, { out: all }]) expect(verdict(await one(bottle, right, { unread: how }))).toBe("UNSURE");
    expect(verdict(await pour(bottle, right, { unreadOut: all.join(",") }))).not.toMatch(/^(MATCH|LOOKS_RIGHT)$/u);
  });
  it("not letters somebody typed that don't fit, though they weren't sure of them", async () => {
    const bottle = crypto.randomUUID(), first = await typed(bottle, { ...unsure, imprintSides: ["TEVA", "5728"] } as Pill), ids = first.unread?.mine ? [first.unread.mine] : [];
    expect(first.verdict).not.toBe("MATCH"); expect(verdict(await one(bottle, right, { unread: { out: ids } }))).toBe("UNSURE");
  });
  it("made-up numbers, and a made-up list, clear nothing", async () => {
    const bottle = crypto.randomUUID(); await one(bottle, blank);
    expect(verdict(await one(bottle, right, { unread: { same: [crypto.randomUUID()], out: [crypto.randomUUID()] } }))).toBe("UNSURE");
    expect((await post({ labelImage: photo, pillImage: photo, bottleId: bottle, unread: { out: ["all"] } })).status).toBe(400);
    expect(verdict(await pour(bottle, right, { unreadOut: "all,*,1" }))).toBe("UNSURE");
  });
  it("a check that never ended isn't an unread pill", async () => {
    const bottle = crypto.randomUUID(), lost = crypto.randomUUID(); await one(bottle, right, { tryId: crypto.randomUUID(), tried: [lost] });
    expect(verdict(await one(bottle, right, { unread: { out: [lost] } }))).toBe("UNSURE");
  });
});

describe("only a photo of that pill can stand in for it", () => {
  const none = { ...right, pillVisible: false, imprintSides: [], imprintConfidence: 0 } as Pill, several = { ...right, multiplePills: true } as Pill;
  it.each([["no pill", none], ["several pills", several]])("a retake that shows %s doesn't", async (_, pill) => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!;
    expect(verdict(await one(bottle, pill, { unread: { same: [mine] } }))).toBe("early_exit");
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)).toMatchObject({ others: [mine], pills: 1 });
    expect(verdict(await one(bottle, right, { unread: { same: [mine] } }))).toBe("MATCH");
  });
  it.each([["no pill", none], ["several pills", several]])("nor does an other side that shows %s", async (_, pill) => {
    const bottle = crypto.randomUUID(), asked = answer(await one(bottle, blank, { allowFlip: true })); await side(asked.continuationId, pill);
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.pills).toBe(1);
  });
  it("nor one next to a label nobody could read", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await one(bottle, blank))!;
    vi.mocked(readLabel).mockResolvedValue({ ...label, isPrescriptionLabel: false } as never); expect(verdict(await one(bottle, right, { unread: { same: [mine] } }))).toBe("early_exit");
    vi.mocked(readLabel).mockResolvedValue(label as never); expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
  it("one photo is one pill of a pile, also when it is uploaded again as a new check", async () => {
    const bottle = crypto.randomUUID(), { mine, pills } = unread(await pour(bottle, blank, {}, await scene(2)))!, pillImage = await shoot(); expect(pills).toBe(0);
    for (let i = 0; i < 2; i++) { const next = await one(bottle, right, { pillImage, unread: { same: [mine] } }); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.pills).toBe(1); }
    expect(verdict(await one(bottle, right, { unread: { same: [mine] } }))).toBe("MATCH");
  });
  it.each([2, 3])("also when it is said under each answer: one photo in %i checks", async (pills) => {
    const bottle = crypto.randomUUID(), pillImage = await shoot(); await pour(bottle, blank, {}, await scene(pills));
    for (let i = 0; i < pills; i++) {
      const { again, others } = unread(await one(bottle, right, { pillImage }))!, said = await events(await post({ continuationId: again, skipFlip: true, unread: { same: others } }));
      expect(verdict(said)).toBe("UNSURE"); expect(unread(said)?.pills).toBe(pills - 1);
    }
    for (let i = 1; i < pills; i++) { const { again, others } = unread(await one(bottle, right))!, said = await events(await post({ continuationId: again, skipFlip: true, unread: { same: others } })); expect(verdict(said)).toBe(i === pills - 1 ? "MATCH" : "UNSURE"); }
  });
  it("one pill that couldn't be read twice: its good photo says so once, and one tap says it was the same one each time", async () => {
    const bottle = crypto.randomUUID(); await one(bottle, blank); const { mine } = unread(await one(bottle, blank))!;
    const { again, others } = unread(await one(bottle, right, { unread: { same: [mine] } }))!; expect(others).toHaveLength(1);
    expect(verdict(await events(await post({ continuationId: again, skipFlip: true, unread: { same: others, each: true } })))).toBe("MATCH");
  });
  it("so is one typed pill, sent twice", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await pour(bottle, blank, {}, await scene(2)))!, checkId = crypto.randomUUID();
    for (let i = 0; i < 2; i++) expect(await typed(bottle, right, { checkId, unread: { same: [mine] } })).toMatchObject({ verdict: "UNSURE", unread: { pills: 1 } });
    expect((await typed(bottle, right, { checkId: crypto.randomUUID(), unread: { same: [mine] } })).verdict).toBe("MATCH");
  });
  it("nor three times, when it couldn't be read itself the first time", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await pour(bottle, blank, {}, await scene(2)))!, pillImage = await shoot(); await one(bottle, blank, { pillImage });
    for (let i = 0; i < 2; i++) { clearReadCacheForTests(); expect(verdict(await one(bottle, right, { pillImage, unread: { same: [mine] } }))).toBe("UNSURE"); }
  });
  it("nor as the other side of a pill, and as a pill of its own after that", async () => {
    const bottle = crypto.randomUUID(), { mine } = unread(await pour(bottle, blank, {}, await scene(2)))!, picture = await shoot();
    const asked = answer(await one(bottle, blank, { allowFlip: true, unread: { same: [mine] } })); await side(asked.continuationId, right, { otherSideImage: picture, unread: { same: [mine] } });
    clearReadCacheForTests(); expect(verdict(await one(bottle, right, { pillImage: picture, unread: { same: [mine] } }))).toBe("UNSURE");
  });
  it("two pills that couldn't be read need two photos, or the word that it was the same one each time", async () => {
    const bottle = crypto.randomUUID(); await one(bottle, blank); await one(bottle, blank); const { others } = unread(await one(bottle, right))!; expect(others).toHaveLength(2);
    const next = await one(bottle, right, { unread: { same: others.slice(0, 1) } }); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)).toMatchObject({ pills: 1, others: others.slice(1) });
    expect(verdict(await one(bottle, right, { unread: { same: others.slice(1) } }))).toBe("MATCH");
  });
  it("the same small pile poured three times isn't asked for as one big pile", async () => {
    const bottle = crypto.randomUUID(), three = () => scene(3); await pour(bottle, blank, {}, await three()); await pour(bottle, { ...blank, shape: "oval" } as Pill, {}, await three());
    const all = unread(await one(bottle, right))!; expect(all.pills).toBe(6); const unreadSame = all.others.join(",");
    expect(answer(await pour(bottle, right, { unreadSame }, await three())).result.decision).toMatchObject({ verdict: "UNSURE", instruction: expect.stringContaining("Put all 6 in view") });
    await pour(bottle, right, { unreadSame, unreadEach: "1" }, await three()); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("a pour's unread pills outlive two more photos of it with fewer pills", async () => {
    const bottle = crypto.randomUUID(); let last = await pour(bottle, blank);
    for (const pills of [5, 4]) {
      const { shareId, continuationToken } = answer(last) as never as { shareId: string; continuationToken: string };
      last = await pour(bottle, right, { previousId: shareId, continuationToken }, await scene(pills)); expect(verdict(last)).toBe("UNSURE");
    }
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(unread(next)!.others).toHaveLength(1); expect((await typed(bottle, right)).verdict).toBe("UNSURE");
  });
});
describe("with more bottles joined than one bottle can have", () => {
  const sameBottles = () => Array.from({ length: 9 }, () => crypto.randomUUID());
  it("the answer says that, and what to press", async () => {
    const next = await one(crypto.randomUUID(), right, { sameBottles: sameBottles() }); expect(verdict(next)).toBe("UNSURE"); expect(words(next)).toContain("Check a different bottle"); expect(words(next)).not.toContain("Try again in a minute");
    const poured = await pour(crypto.randomUUID(), right, { sameBottles: sameBottles().join(",") }); expect(answer(poured).result.decision).toMatchObject({ verdict: "UNSURE", title: "Too many bottles count as this one." });
  });
});
