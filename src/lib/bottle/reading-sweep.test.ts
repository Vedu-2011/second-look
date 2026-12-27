// Every mix of what the three looks at one pill can say, through the real check. A match must always rest on two fair
// looks at the label's print (or one sure one), with no fair look that saw something else. SWEEP=part/parts runs them all.
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { ReadOptions } from "@/lib/ai/client";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { PillReading } from "@/lib/verdict-engine";
import recorded from "./__fixtures__/real-readings.json";
import { layout } from "./test-scenes";
import { agrees } from "./test-witness";

type Product = { imprintRaw?: string };
type Records = { products: Record<string, Product | null>; groups: Record<string, { generic: { rxcui: string }; members: { rxcui: string }[]; products: Product[] }> };
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => {
  const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as Records;
  return {
    ...(await original<typeof import("@/lib/fda/rxnav")>()),
    lookupNdc: async (ndc: string) => ({ product: real.products[ndc] ?? null, ambiguous: false }),
    drugGroup: async (rxcui: string) => Object.values(real.groups).find((g) => g.generic.rxcui === rxcui || g.members.some((m) => m.rxcui === rxcui)) ?? null,
    approximateTerm: async (name: string) => (/amox/i.test(name) ? Object.values(real.groups).find((g) => g.products.some((p) => p.imprintRaw === "93;2263"))!.generic : null),
  };
});
// The picture never changes, so it is cut up once. Everything after that is the real code.
vi.mock("./segment", async (original) => {
  const real = await original<typeof import("./segment")>();
  let once: ReturnType<typeof real.segmentBottle> | undefined;
  return { ...real, segmentBottle: async (...args: Parameters<typeof real.segmentBottle>) => structuredClone(await (once ??= real.segmentBottle(...args))) };
});
// No reader here looks at pixels, so enlarging the close-up is skipped.
vi.mock("./double-read", async (original) => ({ ...(await original<typeof import("./double-read")>()), secondReadImage: async (crop: Buffer) => crop }));
// The same few prints are compared thousands of times. The rule is pure, so its real answers are kept and handed out again.
vi.mock("@/lib/match/imprint", async (original) => {
  const real = await original<typeof import("@/lib/match/imprint")>(), kept = new Map<string, ReturnType<typeof real.compareImprint>>();
  return { ...real, compareImprint: (...args: Parameters<typeof real.compareImprint>) => {
    const id = JSON.stringify(args), answer = kept.get(id) ?? real.compareImprint(...args);
    kept.set(id, answer);
    return { ...answer };
  } };
});
const { runBottleCheck } = await import("./check-bottle");
const { products } = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as Records;
const ndcOf = (imprint: string): string => Object.keys(products).find((ndc) => products[ndc]?.imprintRaw === imprint)!;

const GREEN: ReadonlySet<string> = new Set(["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"]);
const FAIR = 0.5, SURE = 0.7, CONFIDENCES = [0.3, FAIR, 0.69, 0.9], PILLS = 6, ODD = 3;
type Look = { sides: string[]; confidence: number; kind: "label" | "part" | "weak" | "other" | "blank" };
type Medicine = { name: string; label: { ndc?: string; drugName: string; strength: string; form: string }; good: string[]; prints: [string[], Look["kind"]][] };
const MEDICINES: Medicine[] = [
  { name: "metformin G;12", label: { ndc: ndcOf("G;12"), drugName: "Metformin HCl", strength: "1,000 mg", form: "tablet" }, good: ["G", "12"],
    prints: [[["G", "12"], "label"], [["12"], "weak"], [["G"], "weak"], [["G", "13"], "other"], [["FH1"], "other"], [["G", "12", "XYZ 9"], "other"], [["12", "93"], "other"]] },
  { name: "amoxicillin 93;2263", label: { ndc: ndcOf("93;2263"), drugName: "Amoxicillin", strength: "500 mg", form: "tablet" }, good: ["93", "2263"],
    prints: [[["93", "2263"], "label"], [["2263"], "part"], [["93"], "weak"], [["93", "2264"], "other"], [["93", "1174"], "other"], [["226393"], "other"], [["TYLENOL 500"], "other"]] },
  // No NDC on this label, so any maker's version counts. "961" is half of one of them.
  { name: "amoxicillin, no NDC", label: { drugName: "Amoxicillin", strength: "500 mg", form: "tablet" }, good: ["93", "2263"],
    prints: [[["93", "2263"], "label"], [["2263"], "part"], [["961"], "part"], [["93"], "weak"], [["93", "1174"], "other"], [["TYLENOL 500"], "other"]] },
];
const looksAt = ({ prints }: Medicine): Look[] => [{ sides: [], confidence: 0.9, kind: "blank" }, ...prints.flatMap(([sides, kind]) => CONFIDENCES.map((confidence) => ({ sides, confidence, kind })))];

const says = ({ sides, confidence }: Pick<Look, "sides" | "confidence">): PillReading => ({ ...structuredClone(recorded.g12 as PillReading), imprintSides: sides, imprintConfidence: confidence });
const spot = (i: number): { cx: number; cy: number } => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 });
const scene = layout(Array.from({ length: PILLS }, (_, i) => ({ ...spot(i), rx: 60, ry: 33 })), { gradient: true });

/** The verdict of the odd pill, and whether the extra look was asked for. */
async function verdictOf(medicine: Medicine, close: Look, photo: Look, third: Look | null): Promise<{ verdict: string; asked: boolean }> {
  const image = await scene, { width = 1, height = 1 } = await sharp(image).metadata(), good = { sides: medicine.good, confidence: 0.9 };
  let at = 0, asked = false;
  const readPill = async (_image: unknown, options: ReadOptions): Promise<PillReading> => {
    if (options.maxRetries !== 0) return says(at++ === ODD ? close : good);
    asked = true;
    if (!third) throw new Error("The extra look failed");
    return says(third);
  };
  const readPhoto = async (): Promise<AiPhotoReading> => ({ pills: Array.from({ length: PILLS }, (_, i) => {
    const { imprintSides, imprintConfidence, colors, colorConfidence, shape, shapeConfidence } = says(i === ODD ? photo : good);
    return { x: spot(i).cx / width, y: spot(i).cy / height, imprintSides, imprintConfidence, colors: colors as AiPhotoReading["pills"][number]["colors"], colorConfidence, shape: shape ?? "", shapeConfidence };
  }) });
  const result = await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, image, async () => {}, () => {}, { label: medicine.label, checkAnyway: true, readPill, readPhoto, readFlags: agrees });
  return { verdict: result!.pills[ODD].result.verdict, asked };
}

/** Why this match should not have happened, or null. */
function wrongMatch(looks: Look[]): string | null {
  if (looks.some((l) => l.kind === "other" && l.confidence >= FAIR)) return "a fair look saw another print";
  // "93" is the maker's number and "G" one letter: more looks at them prove nothing more.
  const own = looks.filter((l) => l.kind === "label" || l.kind === "part"), fair = own.filter((l) => l.confidence >= FAIR);
  if (own.some((l) => l.confidence >= SURE)) return null;
  return fair.length >= 2 && fair.some((l) => l.kind === "label") ? null : "no sure look, and not two fair ones with the whole print";
}
const told = (l: Look | null): string => (l ? `${l.sides.join("/") || "blank"}@${l.confidence}` : "failed");

type Case = [Medicine, Look, Look, Look | null];
const allCases = (): Case[] => MEDICINES.flatMap((m) => looksAt(m).flatMap((close) => looksAt(m).flatMap((photo) => [null, ...looksAt(m)].map((third): Case => [m, close, photo, third]))));
/** A fixed spread over every case: a step that shares no factor with the number of cases. */
const SAMPLE = 120, STEP = 7919;

describe("no mix of readings makes a match out of a weak or contradicted print", () => {
  it("holds for the whole spread", { timeout: 1_800_000 }, async () => {
    const cases = allCases(), [part, parts] = (process.env.SWEEP ?? "").split("/").map(Number);
    const chosen = parts ? cases.filter(([m], i) => Math.floor(i / (looksAt(m).length + 1)) % parts === part) : Array.from({ length: SAMPLE }, (_, i) => cases[(i * STEP) % cases.length]);
    const noThird = new Map<string, string>(), wrong: string[] = [], count: Record<string, number> = {};
    for (const [m, close, photo, third] of chosen) {
      const pair = [m.name, told(close), told(photo)].join(" | ");
      let verdict = noThird.get(pair);
      if (verdict === undefined) {
        const got = await verdictOf(m, close, photo, third);
        verdict = got.verdict;
        // The extra look was never asked for, so the other extra looks would give the same answer.
        if (!got.asked) noThird.set(pair, verdict);
        const used = [close, photo, ...(got.asked && third ? [third] : [])];
        const why = GREEN.has(verdict) ? wrongMatch(used) : null;
        if (why) wrong.push(`${pair} | ${got.asked ? told(third) : "not asked"}: ${why}`);
      }
      count[verdict] = (count[verdict] ?? 0) + 1;
    }
    if (parts) process.stdout.write(JSON.stringify({ part, cases: chosen.length, count, wrong }) + "\n");
    expect(wrong).toEqual([]);
    expect(count.MATCH).toBeGreaterThan(0);
  });
});
