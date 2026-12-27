// What the two whole-photo questions (the look, and which pills the AI flags) may cost. The real route, readers and limits; only the network and the FDA lookup are stood in.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { layout, scene } from "@/lib/bottle/test-scenes";
import { allMatch, inPhoto } from "@/lib/bottle/test-witness";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";
import type { SegmentedBottle } from "@/lib/bottle/segment";

vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/bottle/segment", async (original) => {
  const real = await original<typeof import("@/lib/bottle/segment")>();
  return { ...real, segmentBottle: vi.fn(real.segmentBottle) };
});
vi.mock("@/lib/check-service", () => ({ resolveLabelData: vi.fn(async () => ({})), runResolvedCheck: vi.fn() }));

const { POST } = await import("./route");
const { segmentBottle } = await import("@/lib/bottle/segment");
const { runResolvedCheck } = await import("@/lib/check-service");
const { clearReadCacheForTests } = await import("@/lib/ai/read-cache");
const { clearPaidForTests, clearRateLimitForTests, hourlyUsedForTests } = await import("@/lib/rate-limit");
const { getBottleResult } = await import("@/lib/result-store");
const source = SAMPLE_RESULTS[0].result;

type Call = { tool: string; image: string; at: number };
type Answer = (tool: string, attempt: number) => unknown;
/** Every request that would have left for the AI company, in order. */
let calls: Call[] = [], answer: Answer;
const count = (tool: string): number => calls.filter((c) => c.tool === tool).length;
const pill = (sure: number): object => ({ imprintSides: source.pill.imprintSides, imprintConfidence: sure, colors: source.pill.colors, colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, form: "tablet", pillVisible: true, multiplePills: false, photoProblems: [], scored: false, guess: null });
const good = (sure: number): Answer => (tool) => tool === "record_photo" ? { pills: at.map((p) => inPhoto({ ...source.pill, shape: "oval" }, p)) } : tool === "report" ? allMatch(at)
  : tool === "record_pill" ? pill(sure)
  : tool === "record_label" ? { drugName: "Metformin", strength: "1,000 mg", dosageForm: "tablet", ndc: "70010-065", pharmacyName: null, directions: null, isPrescriptionLabel: true, confidence: { drugName: 0.95, strength: 0.95, ndc: 0.95, dosageForm: 0.95 } }
  : { pills: [], pileCount: 0, countConfidence: 0.9, somePillsMayBeHidden: false };

beforeEach(() => {
  clearReadCacheForTests(); clearPaidForTests(); clearRateLimitForTests(); vi.clearAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "stand-in"); calls = []; answer = good(0.95);
  vi.mocked(runResolvedCheck).mockImplementation(async (label: LabelReading, p: PillReading) => ({ ...structuredClone(source), label, pill: p, verdict: "MATCH" as const }));
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: { body: string }) => {
    const body = JSON.parse(init.body), tool: string = body.tools[0].name, image: string = body.messages[0].content[0].source.data;
    calls.push({ tool, image, at: Date.now() });
    const input = answer(tool, calls.filter((c) => c.image === image && c.tool === tool).length);
    if (input instanceof Error) throw input;
    return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", id: "t", name: tool, input }] }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
const png = (data: Buffer): Blob => new Blob([new Uint8Array(data)], { type: "image/png" });
const label = await scene(1), six = await scene(6);
const at = (await segmentBottle(six)).boxes.map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
function request(photo: Buffer, fields: Record<string, string> = {}): Request {
  const form = new FormData();
  for (const [name, value] of Object.entries({ checkAnyway: "1", ...fields })) form.set(name, value);
  if (!fields.previousId) form.set("labelImage", png(label), "label.png");
  form.set("bottleImage", png(photo), "bottle.png");
  return new Request("http://localhost/api/check-bottle", { method: "POST", body: form });
}
const last = async (r: Request) => JSON.parse((await (await POST(r)).text()).trim().split("\n").at(-1)!);
const used = (): number => hourlyUsedForTests("unknown");
const CHECK = { checkId: "d".repeat(32) };

describe("the whole-photo look is counted, bounded and paid once", () => {
  it("each question is one request and counts as five reads", async () => {
    expect((await last(request(six))).type).toBe("result");
    expect([count("record_photo"), count("report")]).toEqual([1, 1]);
    expect(used()).toBe(4); // 6 pills + 5 + 5 = 16 reads
  });
  it("a visitor without enough units left never starts it", async () => {
    for (let i = 0; i < 7; i++) await last(request(six)); // 28 of the 30 units an hour
    calls = [];
    await last(request(six));
    expect([count("record_photo"), count("report")]).toEqual([0, 0]);
  });
  it("a retry of the same check does not ask again, whether the look worked or failed", async () => {
    for (const fails of [false, true]) {
      clearReadCacheForTests(); clearPaidForTests(); calls = [];
      answer = (tool, attempt) => tool === "record_photo" && fails ? { pills: "nonsense" } : good(0.95)(tool, attempt);
      vi.mocked(runResolvedCheck).mockRejectedValueOnce(new Error("socket hang up"));
      expect(await last(request(six, CHECK))).toMatchObject({ type: "error", retryable: true });
      const paid = calls.length, units = used();
      expect(count("record_photo")).toBe(fails ? 2 : 1); expect(count("report")).toBe(1);
      expect((await last(request(six, CHECK))).type).toBe("result");
      expect(calls).toHaveLength(paid); expect(used()).toBe(units);
    }
  });
  it("two copies of one check running together share one look", async () => {
    await Promise.all([last(request(six, CHECK)), last(request(six, CHECK))]);
    expect([count("record_photo"), count("report")]).toEqual([1, 1]); expect(used()).toBe(4);
  });
  it("a photo of nothing but a pile has no single pill to compare, so there is no look", async () => {
    const real = await segmentBottle(six), none: SegmentedBottle = { ...real, boxes: [], crops: [], features: [], outlines: [], clumps: [{ kind: "touching", relativeArea: 4, box: { x: 0.1, y: 0.1, width: 0.3, height: 0.3 } }], clumpCrops: [null], clumpOutlines: [null], clumpFeatures: [null] };
    vi.mocked(segmentBottle).mockResolvedValueOnce(none);
    await last(request(six));
    expect([count("record_photo"), count("report")]).toEqual([0, 0]); expect(count("record_pill_group")).toBe(1); expect(used()).toBe(1);
  });
});

describe("snapping the pills again", () => {
  async function first(unresolved: number) {
    const out = await last(request(six)), stored = (await getBottleResult(out.shareId))!.result;
    if (unresolved) stored.unresolvedRegions = unresolved;
    stored.decision.asks = []; calls = [];
    return { previousId: out.shareId as string, continuationToken: out.continuationToken as string, before: used() };
  }
  it("with nothing to read again, no AI is called and only the smallest unit is charged", async () => {
    const { before, ...again } = await first(1);
    const out = await last(request(six, again));
    expect(out.result.followUp.reread).toEqual([]);
    expect(calls).toHaveLength(0); expect(used() - before).toBe(1);
  });
  it("when the pills are read again there is one look, counted with them", async () => {
    const { before, ...again } = await first(0);
    const out = await last(request(six, again));
    expect(out.result.followUp.reread).toEqual([1, 2, 3, 4, 5, 6]);
    expect([count("record_photo"), count("report")]).toEqual([1, 1]); expect(used() - before).toBe(4);
  });
});

it("the most AI requests one check can cause is 57, for 10 units", async () => {
  const twenty = await layout(Array.from({ length: 20 }, (_, i) => ({ cx: 120 + (i % 5) * 230, cy: 90 + Math.floor(i / 5) * 190, rx: 50, ry: 28 })), { gradient: true });
  const real = await segmentBottle(twenty);
  expect(real.crops).toHaveLength(20);
  vi.mocked(segmentBottle).mockResolvedValueOnce({ ...real, clumps: Array.from({ length: 6 }, (_, i) => ({ kind: "touching" as const, relativeArea: 3, box: { x: 0.05 + i * 0.15, y: 0.85, width: 0.1, height: 0.1 } })) });
  // The dearest answers there are: the first try of everything is useless, and what comes back is always half sure.
  answer = (tool, attempt) => (attempt === 1 ? { nonsense: true } : good(0.6)(tool, attempt));
  await last(request(twenty));
  // label 2 · photo 2 · flags 2 · 20 pills × 2 · 3 piles × 2 · 5 extra looks × 1
  expect([count("record_label"), count("record_photo"), count("report"), count("record_pill_group"), count("record_pill")]).toEqual([2, 2, 2, 6, 45]);
  expect(calls).toHaveLength(57); expect(used()).toBe(10);
});
