// What one photo of a bottle showed counts for the next one: on both screens, after starting over and after the page was
// opened again. All the page has to say is the bottle's number. A break-in round found "Matches" in each of these.
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scene } from "@/lib/bottle/test-scenes";
import { agrees, sees } from "@/lib/bottle/test-witness";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { decide, type LabelReading, type PillReading } from "@/lib/verdict-engine";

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
const { readLabel, readPill, readPhoto, readFlags } = await import("@/lib/ai/readers");
const { runCheck, runResolvedCheck, resolveLabelData } = await import("@/lib/check-service");
const { clearReadCacheForTests } = await import("@/lib/ai/read-cache");
const { getRedis } = await import("@/lib/redis");

const sample = SAMPLE_RESULTS[0].result, data = { labelProduct: sample.labelProduct, sameDrugProducts: [sample.labelProduct!] };
type Pill = PillReading & Record<string, unknown>;
const right = { ...sample.pill, pillVisible: true, multiplePills: false } as Pill, blank = { ...right, imprintSides: [], imprintConfidence: 0 } as Pill;
const wrong = { ...right, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 } as Pill, faint = { ...wrong, imprintConfidence: 0.6 } as Pill;
const none = { ...blank, colors: [], shape: "", pillVisible: false } as unknown as Pill;
const label = { ...sample.label, isPrescriptionLabel: true } as LabelReading;
const photo = { dataUrl: `data:image/png;base64,${(await sharp({ create: { width: 24, height: 24, channels: 3, background: "white" } }).png().toBuffer()).toString("base64")}` };
const pile = await scene(6), blob = (b: Buffer) => new Blob([new Uint8Array(b)], { type: "image/png" });
const events = async (response: Response) => (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
const post = (body: object) => ONE(new Request("http://localhost/api/check", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const answer = (all: { type: string }[]) => all.findLast((event) => event.type !== "held") as never as { type: string; continuationId: string; result: { verdict: string; reasons: string[]; decision: { verdict: string } } };

/** A new "Check one pill" of this bottle: a new check id, as after "Start over" or a reload. */
const one = async (bottleId: string, pill: Pill, more: object = {}) => {
  vi.mocked(readPill).mockResolvedValue(pill as never);
  return events(await post({ labelImage: photo, pillImage: photo, checkId: crypto.randomUUID(), bottleId, allowFlip: false, ...more }));
};
const side = async (continuationId: string, pill: Pill) => { vi.mocked(readPill).mockResolvedValue(pill as never); return events(await post({ continuationId, otherSideImage: photo })); };
/** A new pour of this bottle, as after a reload: only the bottle's number is known. */
const pour = async (bottleId: string, pill: Pill, more: Record<string, string> = {}) => {
  clearReadCacheForTests(); vi.mocked(readPill).mockResolvedValue(pill as never); vi.mocked(readPhoto).mockImplementation(sees(pill as never));
  const form = new FormData(); form.set("labelImage", blob(await scene(1)), "label.png"); form.set("bottleImage", blob(pile), "bottle.png"); form.set("bottleId", bottleId);
  for (const [name, value] of Object.entries(more)) form.set(name, value);
  return events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })));
};
const verdict = (all: { type: string }[]) => { const last = answer(all); return last.type !== "result" ? last.type : last.result.decision?.verdict ?? last.result.verdict; };
const said = (all: { type: string }[]) => all.some((event) => event.type === "held");

beforeEach(() => {
  clearRateLimitForTests();
  vi.mocked(getRedis).mockReturnValue(null); clearReadCacheForTests();
  vi.mocked(readLabel).mockResolvedValue(label as never); vi.mocked(readFlags).mockImplementation(agrees);
  vi.mocked(resolveLabelData).mockResolvedValue({ data } as never);
  vi.mocked(runCheck).mockImplementation(async (l, p) => ({ ...sample, ...decide(l, p, data), label: l, pill: p }));
  vi.mocked(runResolvedCheck).mockImplementation(async (l, p) => ({ ...structuredClone(sample), ...decide(l, p, data), label: l, pill: p }));
});

describe("one pill, then one pill again", () => {
  it("a right pill is still called right, again and again, also after its blank side", async () => {
    const bottle = crypto.randomUUID();
    expect(verdict(await one(bottle, right))).toBe("MATCH");
    expect(verdict(await one(bottle, blank))).toBe("UNSURE");
    const last = await one(bottle, right); expect(verdict(last)).toBe("MATCH"); expect(said(last)).toBe(false);
  });
  it("a faint wrong print holds the bottle after the check ended", async () => {
    const bottle = crypto.randomUUID(), first = await one(bottle, faint);
    expect(verdict(first)).toBe("UNSURE"); expect(said(first)).toBe(true);
    const next = await one(bottle, right); expect(verdict(next)).toBe("UNSURE"); expect(said(next)).toBe(true);
    expect(verdict(await one(crypto.randomUUID(), right))).toBe("MATCH"); // another bottle knows nothing of it
  });
  it("so does another medicine's name, another color, or a print where no pill was seen", async () => {
    for (const seen of [{ ...blank, guess: { drugName: "Lipitor", strength: "20 mg" } }, { ...blank, colors: ["pink"] }, { ...none, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.9 }, { ...none, guess: { drugName: "Lipitor" } }] as Pill[]) {
      const bottle = crypto.randomUUID(); await one(bottle, seen);
      expect([seen, verdict(await one(bottle, right))]).toEqual([seen, "UNSURE"]);
    }
  });
  it("and what the first side showed, when the other side's photo failed", async () => {
    for (const seen of [{ ...blank, guess: { drugName: "Lipitor", strength: "20 mg" } }, { ...blank, colors: ["pink"] }] as Pill[]) {
      const bottle = crypto.randomUUID(), asked = answer(await one(bottle, seen, { allowFlip: true })); expect(asked.type).toBe("flip");
      vi.mocked(readPill).mockRejectedValueOnce(new Error("down"));
      expect(verdict(await events(await post({ continuationId: asked.continuationId, otherSideImage: photo })))).toBe("error");
      expect([seen, verdict(await one(bottle, right))]).toEqual([seen, "UNSURE"]);
    }
  });
  it("a first side with nothing on it is asked for its other side, and both sides together are fine", async () => {
    const bottle = crypto.randomUUID(), asked = answer(await one(bottle, blank, { allowFlip: true }));
    expect(verdict(await side(asked.continuationId, right))).toBe("MATCH");
  });
  it("a label that couldn't be read leaves the pill's look for the next try", async () => {
    const bottle = crypto.randomUUID(); vi.mocked(readLabel).mockRejectedValueOnce(new Error("down"));
    expect(verdict(await one(bottle, faint))).toBe("error");
    expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
  it("a check that is still running, from a page that was closed", async () => {
    const bottle = crypto.randomUUID(); let end: (pill: unknown) => void = () => {};
    vi.mocked(readPill).mockReset().mockReturnValueOnce(new Promise((done) => { end = done; }) as never);
    const slow = await post({ labelImage: photo, pillImage: photo, checkId: crypto.randomUUID(), bottleId: bottle });
    await vi.waitFor(() => expect(vi.mocked(readPill).mock.calls.length).toBeGreaterThan(0));
    expect(verdict(await one(bottle, right))).toBe("UNSURE");
    end(wrong); expect(verdict(await events(slow))).toBe("MISMATCH");
    expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
  it("a red, when the page has lost it, and one only the page knows of", async () => {
    const bottle = crypto.randomUUID(); expect(verdict(await one(bottle, wrong))).toBe("MISMATCH");
    const next = answer(await one(bottle, right)); expect(next.result.verdict).toBe("UNSURE"); expect(next.result.reasons.join(" ")).toContain("doesn't match your label");
    expect(verdict(await one(crypto.randomUUID(), right, { foundRed: true }))).toBe("UNSURE");
  });
});

describe("one pill and a pour are the same bottle", () => {
  it("right pills are fine on both", async () => {
    const bottle = crypto.randomUUID();
    expect(verdict(await one(bottle, right))).toBe("MATCH"); expect(verdict(await pour(bottle, right))).toBe("MATCH");
    const last = await pour(bottle, right); expect(verdict(last)).toBe("MATCH"); expect(said(last)).toBe(false); expect(verdict(await one(bottle, right))).toBe("MATCH");
  });
  it("a doubt on one pill holds a pour", async () => {
    for (const seen of [faint, { ...blank, guess: { drugName: "Lipitor", strength: "20 mg" } } as Pill]) {
      const bottle = crypto.randomUUID(); await one(bottle, seen);
      const next = await pour(bottle, right); expect([seen, verdict(next)]).toEqual([seen, "UNSURE"]); expect(said(next)).toBe(true); expect(next.at(-1).type).toBe("result");
    }
  });
  it("a doubt in a pour holds one pill, and the next pour after a reload", async () => {
    const bottle = crypto.randomUUID(), first = await pour(bottle, { ...blank, guess: { drugName: "Lipitor" } }); expect(verdict(first)).toBe("UNSURE"); expect(said(first)).toBe(true);
    expect(verdict(await one(bottle, right))).toBe("UNSURE"); expect(verdict(await pour(bottle, right))).toBe("UNSURE");
  });
  it("a red goes both ways", async () => {
    const a = crypto.randomUUID(); expect(verdict(await one(a, wrong))).toBe("MISMATCH"); expect(verdict(await pour(a, right))).toBe("MISMATCH");
    const b = crypto.randomUUID(); expect(verdict(await pour(b, wrong))).toBe("MISMATCH"); expect(verdict(await one(b, right))).toBe("UNSURE"); expect(verdict(await pour(b, right))).toBe("MISMATCH");
  });
  it("a pour that stopped after it read something wrong", async () => {
    const bottle = crypto.randomUUID(); vi.mocked(readPill).mockClear(); vi.mocked(readPhoto).mockClear(); vi.mocked(runResolvedCheck).mockRejectedValue(new Error("FDA down"));
    expect(verdict(await pour(bottle, wrong))).toBe("error"); expect(vi.mocked(readPill)).toHaveBeenCalled();
    vi.mocked(runResolvedCheck).mockImplementation(async (l, p) => ({ ...structuredClone(sample), ...decide(l, p, data), label: l, pill: p }));
    expect(["UNSURE", "MISMATCH"]).toContain(verdict(await pour(bottle, right))); expect(verdict(await one(bottle, right))).toBe("UNSURE");
  });
});

it("when the bottle's notes can't be read, nothing is called fine", async () => {
  const down = async () => { throw new Error("down"); };
  vi.mocked(getRedis).mockImplementation(() => (new Error().stack?.includes("result-store") ? { hset: down, expire: down, hgetall: down, get: async () => null, set: async () => "OK" } as never : null));
  expect(verdict(await one(crypto.randomUUID(), right))).toBe("UNSURE"); expect(verdict(await pour(crypto.randomUUID(), right))).toBe("UNSURE");
}, 20_000);
it("a made-up bottle number is refused, or counts as an open question", async () => {
  expect((await post({ labelImage: photo, pillImage: photo, bottleId: "../x" })).status).toBe(400);
  expect(verdict(await pour("../x", right))).toBe("UNSURE");
});

describe("typed on /type", () => {
  const type = async (bottleId: string | undefined, sides: string[], more: object = {}) => {
    const pill = { imprintSides: sides, imprintConfidence: 1, colors: right.colors, colorConfidence: 1, shape: right.shape, shapeConfidence: 1, guess: null };
    const response = await TYPED(new Request("http://localhost/api/verify", { method: "POST", body: JSON.stringify({ label: { drugName: label.drugName, strength: label.strength }, pill, ...(bottleId ? { bottleId } : {}), ...more }), headers: { "content-type": "application/json" } }));
    return (await response.json() as { verdict: string }).verdict;
  };
  it("the right print is fine, with and without a bottle, and for a bottle whose photos were fine", async () => {
    const id = crypto.randomUUID();
    expect(await type(undefined, right.imprintSides)).toBe("MATCH");
    expect(await type(id, right.imprintSides)).toBe("MATCH");
    expect(verdict(await one(id, right))).toBe("MATCH");
    expect(await type(id, right.imprintSides)).toBe("MATCH");
  });
  it.each([["a red", wrong], ["a doubt", faint]])("%s from a photo of this bottle: the typed pill isn't fine", async (_name, pill) => {
    const id = crypto.randomUUID();
    await one(id, pill);
    expect(await type(id, right.imprintSides)).toBe("UNSURE");
    expect(await type(crypto.randomUUID(), right.imprintSides)).toBe("MATCH");
  });
  it("the page knows of a red: the typed pill isn't fine", async () => { expect(await type(crypto.randomUUID(), right.imprintSides, { foundRed: true })).toBe("UNSURE"); });
  it("says when something seen on the bottle is still open, and not when nothing is", async () => {
    const send = async (bottleId: string, print: string[]) => (await TYPED(new Request("http://localhost/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: { drugName: sample.label.drugName, strength: sample.label.strength ?? undefined }, pill: { ...right, imprintSides: print, guess: undefined }, bottleId }) }))).json();
    const bottle = crypto.randomUUID(); expect(await send(bottle, right.imprintSides)).not.toHaveProperty("held");
    await one(bottle, faint); expect(await send(bottle, right.imprintSides)).toMatchObject({ verdict: "UNSURE", held: true });
  });
  it("a typed red counts for the photos after it, on both screens", async () => {
    const id = crypto.randomUUID();
    expect(await type(id, wrong.imprintSides)).toBe("MISMATCH");
    expect(verdict(await one(id, right))).toBe("UNSURE");
    expect(verdict(await pour(id, right))).toBe("MISMATCH");
  });
});

describe("a check the page never heard the end of", () => {
  const hex = () => crypto.randomUUID().replace(/-/g, "");
  it("one pill: a try that left no note at all is told, and nothing of this bottle is fine after it, on either screen", async () => {
    const bottle = crypto.randomUUID(), next = await one(bottle, right, { tryId: crypto.randomUUID(), tried: [crypto.randomUUID()] });
    expect(verdict(next)).toBe("UNSURE"); expect(answer(next).result.reasons[0]).toContain("An earlier try of this check never ended");
    expect(verdict(await one(bottle, right))).toBe("UNSURE"); expect(verdict(await pour(bottle, right))).toBe("UNSURE");
    expect(verdict(await one(bottle, wrong))).toBe("MISMATCH");
  });
  it("one pill: also when the other side, or skipping it, is what comes next", async () => {
    const asked = async (bottle: string) => { vi.mocked(readPill).mockResolvedValue(blank as never); return answer(await events(await post({ labelImage: photo, pillImage: photo, checkId: crypto.randomUUID(), bottleId: bottle }))); };
    for (const more of [{ otherSideImage: photo }, { skipFlip: true }]) {
      const first = await asked(crypto.randomUUID()); expect(first.type).toBe("flip"); vi.mocked(readPill).mockResolvedValue(right as never);
      expect(verdict(await events(await post({ continuationId: first.continuationId, tried: [crypto.randomUUID()], ...more })))).not.toBe("MATCH");
    }
  });
  it("one pill: a try whose note is there is not one of those", async () => {
    const bottle = crypto.randomUUID(), checkId = crypto.randomUUID(), lost = crypto.randomUUID();
    await one(bottle, right, { checkId, tryId: lost });
    expect(verdict(await one(bottle, right, { checkId, tryId: crypto.randomUUID(), tried: [lost] }))).toBe("MATCH");
    expect(verdict(await pour(bottle, right, { onePill: checkId, onePillTried: lost }))).toBe("MATCH");
  });
  it("a pour after such a try of one pill, or of a pour, waits for it, and so does everything after", async () => {
    const lost: Record<string, string>[] = [{ onePill: crypto.randomUUID(), onePillTried: crypto.randomUUID() }, { checkId: hex(), tried: hex() }];
    for (const more of lost) {
      const bottle = crypto.randomUUID(), next = await pour(bottle, right, more);
      expect(answer(next).result.decision).toMatchObject({ verdict: "UNSURE", title: "Another photo of this bottle isn't finished." }); expect(next.at(-1)).toMatchObject({ waits: true });
      expect(verdict(await one(bottle, right))).toBe("UNSURE"); expect(verdict(await pour(bottle, right))).toBe("UNSURE");
    }
    const bottle = crypto.randomUUID(), checkId = hex(); await pour(bottle, right, { checkId });
    expect(verdict(await pour(bottle, right, { checkId: hex(), tried: checkId }))).toBe("MATCH");
  });
});
describe("a page that brings many numbers along", () => {
  const others = Array.from({ length: 20 }, () => crypto.randomUUID());
  const ways = { "one pill": (own: string, pill: Pill) => one(own, pill, { sameBottles: others }), pour: (own: string, pill: Pill) => pour(own, pill, { sameBottles: others.join(",") }),
    typed: (own: string, pill: Pill) => TYPED(new Request("http://localhost/api/verify", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: { drugName: sample.label.drugName, strength: sample.label.strength ?? undefined }, pill: { ...pill, guess: undefined }, bottleId: own, sameBottles: others }) })).then((response) => response.json()) };
  it.each(Object.entries(ways))("a red found by %s is told under every one of them, also the last", async (_, check) => {
    await check(crypto.randomUUID(), wrong);
    for (const number of [others[0], others[9], others[19]]) { const next = await one(number, right); expect(verdict(next)).toBe("UNSURE"); expect(JSON.stringify(next)).toContain("found a pill that doesn't match"); }
    others.splice(0, 20, ...Array.from({ length: 20 }, () => crypto.randomUUID()));
  });
  it("and with that many a right pill is never fine", async () => { for (const check of [ways["one pill"], ways.pour]) expect(verdict(await check(crypto.randomUUID(), right))).toBe("UNSURE"); });
});
