// Phase 12 through the real routes: label photos read before the pills (merged on the server, conflicts settled by
// the person), and more photos of pills from the same bottle. The one-photo flow must stay exactly as it was.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { scene } from "@/lib/bottle/test-scenes";
import { agrees, sees } from "@/lib/bottle/test-witness";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";
import { openElsewhere, sameStillRunning, stillRunning, waitsForOther, withOtherPhotos } from "@/lib/bottle/earlier-photo";

vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/rate-limit", async (original) => {
  const real = await original<typeof import("@/lib/rate-limit")>();
  return { ...real, consumePreparationLimit: vi.fn(async () => ({ allowed: true, count: 1 })) };
});
vi.mock("@/lib/ai/readers", () => ({ readLabel: vi.fn(), readPill: vi.fn(), readPillGroup: vi.fn(), readPhoto: vi.fn(), readFlags: vi.fn() }));
vi.mock("@/lib/check-service", () => ({ resolveLabelData: vi.fn(async () => ({})), runResolvedCheck: vi.fn() }));

const { POST } = await import("./route");
const { POST: READ } = await import("../read-label/route");
const { readLabel, readPill, readPhoto, readFlags } = await import("@/lib/ai/readers");
const { resolveLabelData, runResolvedCheck } = await import("@/lib/check-service");
const { AiUnavailableError } = await import("@/lib/ai/client");
const { clearNotesForTests, clearPaidForTests, clearRateLimitForTests, hourlyUsedForTests } = await import("@/lib/rate-limit");
const { clearReadCacheForTests } = await import("@/lib/ai/read-cache");
const { clearBottleNotesForTests, clearLabelSessionsForTests } = await import("@/lib/result-store");
const { LABEL_UPLOAD_BYTES: LABEL_LIMIT } = await import("@/lib/bottle/upload");
const sample = SAMPLE_RESULTS[0].result;
/** The saved sample, with the two fields every real close-up answer has. */
const source = { ...sample, pill: { ...sample.pill, pillVisible: true, multiplePills: false } };
const labelPhoto = await scene(1), sidePhoto = await scene(2), bottle = await scene(9), more = await scene(6);
const FRONT: LabelReading = { drugName: "Metformin HCl", strength: "1,000 mg", ndc: null, isPrescriptionLabel: true, confidence: { drugName: 0.9, strength: 0.9, ndc: 0, form: 0.8 } };
const SIDE: LabelReading = { drugName: "Metformin", strength: "", ndc: "70010-065", isPrescriptionLabel: false, confidence: { drugName: 0.7, strength: 0, ndc: 0.9, form: 0 } };
const blob = (b: Buffer) => new Blob([new Uint8Array(b)], { type: "image/png" });
function readLabelRequest(photo: Buffer, session?: { labelId: string; labelToken: string }) {
  const form = new FormData(); form.set("labelImage", blob(photo), "label.png");
  if (session) { form.set("labelId", session.labelId); form.set("labelToken", session.labelToken); }
  return new Request("http://localhost/api/read-label", { method: "POST", body: form });
}
function checkRequest(fields: Record<string, string>, pills = bottle) {
  const form = new FormData(); form.set("bottleImage", blob(pills), "bottle.png");
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new Request("http://localhost/api/check-bottle", { method: "POST", body: form });
}
const events = async (response: Response) => (await response.text()).trim().split("\n").map((s) => JSON.parse(s));
let seenLabels: LabelReading[] = [];

beforeEach(() => {
  vi.clearAllMocks(); clearReadCacheForTests(); clearPaidForTests(); clearRateLimitForTests(); clearNotesForTests(); clearLabelSessionsForTests(); clearBottleNotesForTests(); seenLabels = [];
  vi.mocked(readPhoto).mockImplementation(sees(source.pill)); vi.mocked(readFlags).mockImplementation(agrees);
  vi.mocked(readLabel).mockResolvedValue(FRONT);
  vi.mocked(readPill).mockResolvedValue(source.pill);
  vi.mocked(runResolvedCheck).mockImplementation(async (l: LabelReading, p: PillReading) => { seenLabels.push(l); return { ...structuredClone(source), label: l, pill: p, verdict: "MATCH" as const }; });
});

describe("label photos read before the pills", () => {
  it("two photos merge on the server; the check uses that label and never reads it again", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json();
    expect(first).toMatchObject({ photos: 1, label: FRONT, missing: ["ndc"], conflicts: [] });
    vi.mocked(readLabel).mockResolvedValueOnce(SIDE);
    const second = await (await READ(readLabelRequest(sidePhoto, first))).json();
    expect(second).toMatchObject({ labelId: first.labelId, photos: 2, label: { drugName: "Metformin HCl", strength: "1,000 mg", ndc: "70010-065", isPrescriptionLabel: true }, missing: [], conflicts: [] });
    expect(second.labelToken).toBeUndefined(); // the token is handed out once
    vi.mocked(readLabel).mockClear();
    const result = (await events(await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken })))).at(-1);
    expect(result.type).toBe("result");
    expect(readLabel).not.toHaveBeenCalled();
    expect(result.result.label).toMatchObject({ drugName: "Metformin HCl", strength: "1,000 mg", ndc: "70010-065" });
    expect(seenLabels.every((l) => l.ndc === "70010-065")).toBe(true);
  });
  it("one label photo through the new path checks exactly like the old one", async () => {
    const read = await (await READ(readLabelRequest(labelPhoto))).json();
    const viaId = (await events(await POST(checkRequest({ labelId: read.labelId, labelToken: read.labelToken })))).at(-1);
    clearReadCacheForTests();
    const form = new FormData(); form.set("labelImage", blob(labelPhoto), "label.png"); form.set("bottleImage", blob(bottle), "bottle.png");
    const old = (await events(await POST(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })))).at(-1);
    expect(viaId.result.label).toEqual(old.result.label);
    expect(viaId.result.decision).toEqual(old.result.decision);
  });
  it("photos that disagree on the strength: the check refuses until the person picks, then uses their pick", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json();
    vi.mocked(readLabel).mockResolvedValueOnce({ ...FRONT, strength: "500 mg" });
    const second = await (await READ(readLabelRequest(sidePhoto, first))).json();
    expect(second.conflicts).toEqual([{ field: "strength", options: [{ value: "1,000 mg", photos: [0] }, { value: "500 mg", photos: [1] }] }]);
    expect(second.label.strength).toBeUndefined();
    const refused = await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken }));
    expect(refused.status).toBe(409);
    const picked = (await events(await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken, labelChoices: JSON.stringify({ strength: "500 mg" }) })))).at(-1);
    expect(picked.result.label.strength).toBe("500 mg");
  });
  it("a reading can't be borrowed: wrong token, unknown id, a fourth photo", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json();
    expect((await POST(checkRequest({ labelId: first.labelId, labelToken: "f".repeat(64) }))).status).toBe(403);
    expect((await POST(checkRequest({ labelId: crypto.randomUUID(), labelToken: first.labelToken }))).status).toBe(404);
    expect((await READ(readLabelRequest(sidePhoto, { labelId: first.labelId, labelToken: "0".repeat(64) }))).status).toBe(403);
    await READ(readLabelRequest(sidePhoto, first)); await READ(readLabelRequest(await scene(3), first));
    expect((await READ(readLabelRequest(await scene(4), first))).status).toBe(400);
  });
  it("an oversized label upload is refused while it streams, with no Content-Length to trust", async () => {
    const big = new Uint8Array(LABEL_LIMIT + 200_000), boundary = "x";
    const head = new TextEncoder().encode(`--${boundary}\r\nContent-Disposition: form-data; name="labelImage"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`);
    const body = new ReadableStream({ start(c) { c.enqueue(head); for (let i = 0; i < big.length; i += 65536) c.enqueue(big.subarray(i, i + 65536)); c.close(); } });
    const response = await READ(new Request("http://localhost/api/read-label", { method: "POST", body, headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, duplex: "half" } as RequestInit));
    expect(response.status).toBe(400); expect(readLabel).not.toHaveBeenCalled();
  });
  it("not a prescription label: said on the label step, before any pill is read", async () => {
    vi.mocked(readLabel).mockResolvedValue({ isPrescriptionLabel: false });
    const read = await (await READ(readLabelRequest(labelPhoto))).json();
    expect(read.exit).toMatchObject({ code: "not_label" });
    expect(readPill).not.toHaveBeenCalled();
  });
  it("the first label photo is free (it was always part of the check); each extra one is one unit", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json();
    expect(hourlyUsedForTests("unknown")).toBe(0);
    await READ(readLabelRequest(sidePhoto, first));
    expect(hourlyUsedForTests("unknown")).toBe(1);
  });
  it("a label read that fails on our side says so and can be retried (the browser then falls back to the old path)", async () => {
    vi.mocked(readLabel).mockRejectedValueOnce(new Error("overloaded"));
    const failed = await READ(readLabelRequest(labelPhoto));
    expect(failed.status).toBe(502); expect(await failed.json()).toMatchObject({ retryable: true });
  });
});

describe("two label photos at the same moment", () => {
  const other: LabelReading = { drugName: "Warfarin", strength: "5 mg", ndc: null, isPrescriptionLabel: true, confidence: { drugName: 0.9, strength: 0.9, ndc: 0, form: 0 } };
  it("neither is lost, and the pills wait for both", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json(), ends: ((r: LabelReading) => void)[] = [];
    vi.mocked(readLabel).mockImplementation(() => new Promise((end) => { ends.push(end); }));
    const both = [READ(readLabelRequest(sidePhoto, first)), READ(readLabelRequest(more, first))];
    await vi.waitFor(() => expect(ends).toHaveLength(2));
    const early = await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken }));
    expect(early.status).toBe(409); expect((await early.json()).error).toMatch(/still being read/);
    ends[0](other); ends[1](FRONT);
    const answers = await Promise.all(both.map(async (r) => (await r).json()));
    expect(answers.map((a) => a.photos).sort()).toEqual([2, 3].sort());
    const late = await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken }));
    expect(late.status).toBe(409); expect((await late.json()).error).toMatch(/disagree/);
  });
  it("a photo that fails is not waited for, and a third extra one is refused", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json();
    vi.mocked(readLabel).mockRejectedValueOnce(new Error("overloaded"));
    expect((await READ(readLabelRequest(sidePhoto, first))).status).toBe(502);
    expect((await events(await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken })))).at(-1).result.decision.verdict).toBe("MATCH");
    for (const photo of [sidePhoto, more]) expect((await READ(readLabelRequest(photo, first))).status).toBe(200);
    expect((await READ(readLabelRequest(bottle, first))).status).toBe(400);
  });
  it("a label photo added while the pills are checked: that check isn't fine", async () => {
    const first = await (await READ(readLabelRequest(labelPhoto))).json();
    let added = false;
    vi.mocked(readPill).mockImplementation(async () => { if (!added) { added = true; await READ(readLabelRequest(sidePhoto, first)); } return source.pill; });
    expect((await events(await POST(checkRequest({ labelId: first.labelId, labelToken: first.labelToken })))).at(-1).result.decision.verdict).toBe("UNSURE");
  });
});

describe("more pills from the same bottle", () => {
  async function firstPhoto() {
    const form = new FormData(); form.set("labelImage", blob(labelPhoto), "label.png"); form.set("bottleImage", blob(bottle), "bottle.png");
    return (await events(await POST(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })))).at(-1);
  }
  it("photo 2 reuses the label (no new label read), is a normal check, and links photo 1", async () => {
    const first = await firstPhoto();
    vi.mocked(readLabel).mockClear(); const before = hourlyUsedForTests("unknown");
    const second = (await events(await POST(checkRequest({ morePillsOf: first.shareId, continuationToken: first.continuationToken }, more)))).at(-1);
    expect(second.type).toBe("result");
    expect(readLabel).not.toHaveBeenCalled();
    expect(second.result.photos).toEqual([first.shareId]);
    expect(second.result.pills.map((p: { number: number }) => p.number)).toEqual([1, 2, 3, 4, 5, 6]); // numbers restart per photo
    expect(hourlyUsedForTests("unknown") - before).toBe(4); // 6 pills and the two whole-photo questions (5 each) = 4 units, like any check
    const third = (await events(await POST(checkRequest({ morePillsOf: second.shareId, continuationToken: second.continuationToken }, more)))).at(-1);
    expect(third.result.photos).toEqual([first.shareId, second.shareId]);
    expect((await POST(checkRequest({ morePillsOf: third.shareId, continuationToken: third.continuationToken }, more))).status).toBe(400); // 3 photos at most
  });
  it("only the browser that made the check can add to it", async () => {
    const first = await firstPhoto();
    expect((await POST(checkRequest({ morePillsOf: first.shareId, continuationToken: "a".repeat(64) }, more))).status).toBe(403);
  });
  it("a flip on photo 2 keeps the link to photo 1", async () => {
    const first = await firstPhoto();
    const second = (await events(await POST(checkRequest({ morePillsOf: first.shareId, continuationToken: first.continuationToken }, more)))).at(-1);
    const flipped = (await events(await POST(checkRequest({ previousId: second.shareId, continuationToken: second.continuationToken }, more)))).at(-1);
    expect(flipped.type).toBe("result"); expect(flipped.result.photos).toEqual([first.shareId]);
  });
});

// A break-in round found that the same photo could be continued twice: a red from one new photo was forgotten when the
// older photo was continued again. Every photo of one bottle now counts, whichever photo the next one starts from.
describe("one bottle, several photos that each start from the same earlier one", () => {
  const FINE = "MATCH" as const, WRONG = "MISMATCH" as const;
  const answer = (verdict: "MATCH" | "MISMATCH") => vi.mocked(runResolvedCheck).mockImplementation(async (l: LabelReading, p: PillReading) => ({ ...structuredClone(source), label: l, pill: p, verdict }));
  async function start(verdict: "MATCH" | "MISMATCH" = FINE) {
    answer(verdict);
    const form = new FormData(); form.set("labelImage", blob(labelPhoto), "label.png"); form.set("bottleImage", blob(bottle), "bottle.png");
    return (await events(await POST(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })))).at(-1);
  }
  async function next(kind: "previousId" | "morePillsOf", from: { shareId: string; continuationToken: string }, verdict: "MATCH" | "MISMATCH", photo = more) {
    answer(verdict); clearReadCacheForTests();
    return (await events(await POST(checkRequest({ [kind]: from.shareId, continuationToken: from.continuationToken }, photo)))).at(-1);
  }
  const verdictOf = (e: { result: { decision: { verdict: string } } }) => e.result.decision.verdict;
  for (const first of ["previousId", "morePillsOf"] as const) for (const second of ["previousId", "morePillsOf"] as const)
    it(`red after ${first} stays when the first photo is continued again by ${second}`, async () => {
      const a = await start(); expect(verdictOf(a)).toBe("MATCH");
      expect(verdictOf(await next(first, a, WRONG))).toBe("MISMATCH");
      const c = await next(second, a, FINE);
      expect(verdictOf(c)).toBe("MISMATCH");
      expect(verdictOf(await next("previousId", c, FINE))).toBe("MISMATCH"); // and it stays on what follows
    });
  it("a red on more pills of a later photo reaches a flip of the very first one", async () => {
    const a = await start(), b = await next("previousId", a, FINE);
    expect(verdictOf(b)).toBe("MATCH");
    await next("morePillsOf", b, WRONG);
    expect(verdictOf(await next("previousId", a, FINE))).toBe("MISMATCH");
  });
  // A break-in round found that the first photo never left a note, so "more pills" beside a red one came out fine.
  it("a red first photo holds more pills from its bottle", async () => {
    const a = await start(WRONG); expect(verdictOf(a)).toBe("MISMATCH");
    const b = await next("morePillsOf", a, FINE); expect(verdictOf(b)).toBe("MISMATCH");
    expect(verdictOf(await next("previousId", b, FINE))).toBe("MISMATCH");
    expect(verdictOf(await next("morePillsOf", b, FINE))).toBe("MISMATCH");
  });
  it("and it still does when the first photo's note was lost", async () => {
    const a = await start(WRONG); clearBottleNotesForTests();
    expect(verdictOf(await next("morePillsOf", a, FINE))).toBe("MISMATCH");
  });
  it("other bottles, and good photos of the same bottle, change nothing", async () => {
    const red = await start(WRONG); expect(verdictOf(red)).toBe("MISMATCH");
    const a = await start(), b = await next("morePillsOf", a, FINE), c = await next("previousId", a, FINE);
    expect([a, b, c].map(verdictOf)).toEqual(["MATCH", "MATCH", "MATCH"]);
    expect(b.result.earlier).toBeUndefined(); expect(c.result.earlier).toBeUndefined();
  });
  it("notes: a later photo speaks for the ones it takes in; other pills can't settle a question; a lost note is never fine", () => {
    const open = { red: false, question: true, pills: 5 }, note = (id: string, pile: string, after: string[], o: typeof open | null) => ({ id, pile, after, open: o });
    expect(openElsewhere([note("b", "a", ["a"], open)], "a", ["c", "a"])).toEqual([open]);
    expect(openElsewhere([note("b", "a", ["a"], open), note("d", "a", ["a", "b"], null)], "a", ["c", "a"])).toEqual([]);
    expect(openElsewhere([note("m", "m", [], open)], "a", ["c", "a"])).toEqual([{ red: false, question: false, held: true, pills: 0 }]);
    expect(openElsewhere([note("m", "m", [], open)], "n", ["n", "a", "m"])).toEqual([{ red: false, question: false, held: true, pills: 0 }]); // shown beside it, and still open
    const fine = { verdict: "MATCH" as const, title: "", instruction: "", matched: 5, unreadable: 0, flagged: [] };
    expect(withOtherPhotos({ decision: fine, earlier: null }, [open], 5).decision.verdict).toBe("MATCH"); // same pills, all shown again and fine
    expect(withOtherPhotos({ decision: fine, earlier: null }, [open], 4).decision.verdict).toBe("UNSURE");
    expect(withOtherPhotos({ decision: fine, earlier: null }, [open, { red: true, question: false, pills: 1 }], 5)).toMatchObject({ decision: { verdict: "MISMATCH" }, earlier: { red: true } });
  });
  it("when the notes can't be read back, a follow-up is not called fine", async () => {
    const a = await start();
    const store = await import("@/lib/redis"), down = async () => { throw new Error("down"); };
    const spy = vi.spyOn(store, "getRedis").mockImplementation(() => (new Error().stack?.includes("result-store") ? { hset: down, expire: down, hgetall: down, get: async () => null, set: async () => "OK" } as never : null)); // the limits keep their own memory
    try { expect(verdictOf(await next("previousId", a, FINE))).toBe("UNSURE"); expect(verdictOf(await next("morePillsOf", a, FINE))).toBe("UNSURE"); }
    finally { spy.mockRestore(); }
  });
  // A break-in round found that a new first photo under the label that was already there started with nothing remembered, so
  // "Start over with a new photo" and "Retake label photo" both turned a red into a green. The page now says which check it
  // comes after, whatever its label says; only "Check a different bottle" starts clean.
  describe("a new first photo of a bottle that already had an answer", () => {
    const from = (a: { shareId: string; continuationToken: string }) => ({ sameBottleAs: a.shareId, continuationToken: a.continuationToken });
    async function anew(fields: Record<string, string>, photo = more) {
      answer(FINE); clearReadCacheForTests();
      const read = await (await READ(readLabelRequest(labelPhoto))).json();
      return (await events(await POST(checkRequest({ labelId: read.labelId, labelToken: read.labelToken, ...fields }, photo)))).at(-1);
    }
    it.each([["another photo", more], ["the same photo", bottle]] as const)("a red stays, with %s, and on what follows", async (_name, photo) => {
      const b = await anew(from(await start(WRONG)), photo); expect(verdictOf(b)).toBe(WRONG);
      expect(verdictOf(await next("previousId", b, FINE))).toBe(WRONG);
      expect(verdictOf(await anew(from(b)))).toBe(WRONG);
    });
    it("a red on a later photo counts too, whichever answer the page still knows", async () => {
      const a = await start(); await next("previousId", a, WRONG); expect(verdictOf(await anew(from(a)))).toBe(WRONG);
    });
    it("a red is still there after an answer about something else in between", async () => {
      const a = await start(WRONG); vi.mocked(readLabel).mockResolvedValueOnce({ ...source.label, drugName: "Amoxicillin", strength: "500 mg", ndc: null });
      const b = await anew(from(a), bottle); expect(b.result.label.drugName).toBe("Amoxicillin");
      expect(verdictOf(await anew(from(b)))).toBe(WRONG);
    });
    it("a stopped photo that read another print holds it", async () => {
      const a = await start(); expect(await stopped(() => checkRequest({ previousId: a.shareId, continuationToken: a.continuationToken }, more))).toMatchObject({ doubt: true });
      expect(verdictOf(await anew(from(a)))).toBe("UNSURE");
    }, 20_000);
    it("so does an answer that is gone, or that this browser didn't make", async () => {
      const a = await start();
      expect(verdictOf(await anew({ sameBottleAs: crypto.randomUUID(), continuationToken: "a".repeat(64) }))).toBe("UNSURE");
      expect(verdictOf(await anew({ ...from(a), continuationToken: "a".repeat(64) }))).toBe("UNSURE");
    });
    // A red about a single pill of this bottle, whether the page has it (foundRed) or never got it (onePill).
    it("a red about one pill of the bottle holds the pour, also when its answer got lost", async () => {
      expect(verdictOf(await anew({}))).toBe(FINE);
      const b = await anew({ foundRed: "1" }); expect(verdictOf(b)).toBe(WRONG);
      expect(verdictOf(await next("previousId", b, FINE))).toBe(WRONG);
      const { startTry } = await import("@/lib/flip-tries"), one = crypto.randomUUID(), attempt = await startTry(one, "first");
      expect(verdictOf(await anew({ onePill: one }))).toBe("UNSURE");
      await attempt.settle({ ...sample, verdict: WRONG }); expect(verdictOf(await anew({ onePill: one }))).toBe(WRONG);
      const fine = crypto.randomUUID(); await (await startTry(fine, "first")).asks(); expect(verdictOf(await anew({ onePill: fine }))).toBe(FINE);
      const lost = crypto.randomUUID(), cut = await startTry(lost, "first"); await cut.reads({ ...sample.pill, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 }); await cut.lost();
      expect(verdictOf(await anew({ onePill: lost }))).toBe("UNSURE");
    });
    it("the label photo can come along with the pills", async () => {
      const a = await start(WRONG); answer(FINE); clearReadCacheForTests();
      const form = new FormData(); form.set("labelImage", blob(labelPhoto), "label.png"); form.set("bottleImage", blob(more), "bottle.png");
      for (const [k, v] of Object.entries(from(a))) form.set(k, v);
      expect(verdictOf((await events(await POST(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })))).at(-1))).toBe(WRONG);
    });
    it("after a fine answer it can be fine, and after pills that couldn't be read once they are all back in view", async () => {
      expect(verdictOf(await anew(from(await start())))).toBe(FINE);
      vi.mocked(readPill).mockResolvedValue({ ...source.pill, imprintSides: [], imprintConfidence: 0.1 });
      vi.mocked(readPhoto).mockImplementation(sees({ ...source.pill, imprintSides: [], imprintConfidence: 0.1 }));
      vi.mocked(runResolvedCheck).mockImplementation(async (l: LabelReading, p: PillReading) => ({ ...structuredClone(source), label: l, pill: p, verdict: "UNSURE" as const }));
      const form = new FormData(); form.set("labelImage", blob(labelPhoto), "label.png"); form.set("bottleImage", blob(bottle), "bottle.png"); clearReadCacheForTests();
      const blank = (await events(await POST(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })))).at(-1);
      expect(verdictOf(blank)).not.toBe(FINE);
      vi.mocked(readPill).mockResolvedValue(source.pill); vi.mocked(readPhoto).mockImplementation(sees(source.pill));
      // Nine pills there, six here: the one nobody could read may be among those left out. With all nine back it can be fine.
      const fewer = await anew(from(blank));
      expect(fewer.result.decision).toMatchObject({ verdict: "UNSURE", title: "Your earlier photo had more pills." });
      expect(verdictOf(await anew(from(blank), bottle))).toBe(FINE);
    });
  });
  // The check stopped after a look had read something wrong: the limit was used up, or the storage went away.
  async function stopped(request: () => Request, notesDown = false) {
    answer(FINE); clearReadCacheForTests();
    vi.mocked(resolveLabelData).mockResolvedValue({ data: { labelProduct: { imprintRaw: "IB;200" }, sameDrugProducts: [] } } as never);
    vi.mocked(readPill).mockResolvedValueOnce({ ...source.pill, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 }).mockRejectedValue(new AiUnavailableError());
    const store = await import("@/lib/redis"), down = async () => { throw new Error("down"); };
    const spy = notesDown ? vi.spyOn(store, "getRedis").mockImplementation(() => (new Error().stack?.includes("result-store") ? { hset: down, expire: down, hgetall: down, get: async () => null, set: async () => "OK" } as never : null)) : null;
    const last = (await events(await POST(request()))).at(-1); spy?.mockRestore();
    vi.mocked(readPill).mockReset().mockResolvedValue(source.pill); vi.mocked(resolveLabelData).mockResolvedValue({} as never);
    return last;
  }
  it.each([false, true])("a stopped check that read another print is remembered for the bottle (storage gone: %s)", async (gone) => {
    const a = await start(), b = await stopped(() => checkRequest({ previousId: a.shareId, continuationToken: a.continuationToken }, more), gone);
    expect(b).toMatchObject({ type: "error", doubt: true });
    expect(verdictOf(await next("previousId", a, FINE))).toBe("UNSURE"); expect(verdictOf(await next("morePillsOf", a, FINE))).toBe("UNSURE");
  }, 20_000);
  // Two photos sent on at the same moment: the one that ends first can't know yet what the other will see.
  describe("two photos of one bottle at the same moment", () => {
    const go = (a: { shareId: string; continuationToken: string }, photo: typeof more) => POST(checkRequest({ previousId: a.shareId, continuationToken: a.continuationToken }, photo));
    const NOT_DONE = "Another photo of this bottle isn't finished.";
    it.each([["red", WRONG], ["fine", FINE]] as const)("the first to end is not fine while the other still runs, and the other ends %s", async (_name, verdict) => {
      const a = await start(); clearReadCacheForTests();
      let release = () => {}, waiting = 0; const gate = new Promise<void>((r) => { release = r; });
      vi.mocked(readPill).mockImplementation(async () => { waiting++; await gate; return source.pill; });
      const slow = go(a, more).then(events);
      await vi.waitFor(() => expect(waiting).toBeGreaterThan(0), { timeout: 20_000 });
      vi.mocked(readPill).mockResolvedValue(source.pill); clearReadCacheForTests();
      const quick = (await events(await go(a, bottle))).at(-1);
      expect(quick.result.decision).toMatchObject({ verdict: "UNSURE", title: NOT_DONE });
      answer(verdict); release();
      expect(verdictOf((await slow).at(-1))).toBe(verdict);
      expect(verdictOf(await next("previousId", a, FINE, bottle))).toBe(verdict); // both have ended now
    }, 40_000);
    it("a photo that ended with an error isn't waited for, and trying it again doesn't wait on itself", async () => {
      const a = await start(); clearReadCacheForTests();
      vi.mocked(readPill).mockRejectedValue(new AiUnavailableError());
      expect((await events(await go(a, more))).at(-1).type).toBe("error");
      vi.mocked(readPill).mockReset().mockResolvedValue(source.pill);
      expect(verdictOf(await next("previousId", a, FINE, bottle))).toBe("MATCH");
      expect(verdictOf(await next("previousId", a, FINE))).toBe("MATCH");
    });
    it("a photo that never ended holds the others for good, also when the same photos are sent again", () => {
      const note = (id: string, photos: string, running?: true) => ({ id, pile: "a", after: ["a"], open: null, photos, ...(running ? { running } : {}) });
      const mine = { id: "c", photos: "P" };
      expect(stillRunning([note("b", "Q", true), note("c", "P", true)], mine)).toBe(true);
      expect(stillRunning([note("c", "P", true), note("d", "Q")], mine)).toBe(false); // only itself
      // What the first try saw before it broke off isn't known. The same photos read again can come out better than they did then.
      expect(stillRunning([note("b", "P", true), note("c", "P")], mine)).toBe(true);
      expect(stillRunning([note("b", "Q", true), note("d", "Q"), note("c", "P")], mine)).toBe(true);
      // The same photos on another server are waited for only as long as that try can be alive. After that they still hold.
      const now = { ...note("b", "P", true), at: Date.now() }, old = { ...now, at: Date.now() - 311_000 };
      expect([sameStillRunning([now], mine), stillRunning([now], mine)]).toEqual([true, true]);
      expect([sameStillRunning([old], mine), stillRunning([old], mine), sameStillRunning([{ ...now, id: "c" }], mine)]).toEqual([false, true, false]);
      expect(waitsForOther({ verdict: "MISMATCH", title: "Red", instruction: "", matched: 0, unreadable: 0, flagged: [1] })).toMatchObject({ verdict: "MISMATCH", title: "Red" });
    });
  });
  it("the same first photo tried again, or sent on by the browser that saw it stop, isn't fine either", async () => {
    const first = (extra: Record<string, string> = {}) => { const r = new FormData(); r.set("labelImage", blob(labelPhoto), "label.png"); r.set("bottleImage", blob(bottle), "bottle.png"); for (const [k, v] of Object.entries(extra)) r.set(k, v); return new Request("http://localhost/api/check-bottle", { method: "POST", body: r }); };
    const checkId = "a".repeat(32), once = async (r: Request) => { clearReadCacheForTests(); return (await events(await POST(r))).at(-1); };
    expect(await stopped(() => first({ checkId }))).toMatchObject({ type: "error", doubt: true });
    expect(verdictOf(await once(first({ checkId })))).toBe("UNSURE");
    expect(verdictOf(await once(first({ checkId: "b".repeat(32) })))).toBe("MATCH"); // a new check
    expect(verdictOf(await once(first({ unfinished: "1" })))).toBe("UNSURE");
  });
  // The browser never got an answer to a first photo. It only knows the id it gave that check, and sends it along with the next photo.
  describe("a first photo whose answer never arrived", () => {
    const A = "a".repeat(32), first = (id: string, tried = "", photo = more) => { const r = new FormData(); r.set("labelImage", blob(labelPhoto), "label.png"); r.set("bottleImage", blob(photo), "bottle.png"); r.set("checkId", id); r.set("tried", tried); return new Request("http://localhost/api/check-bottle", { method: "POST", body: r }); };
    const once = async (r: Request) => { clearReadCacheForTests(); return (await events(await POST(r))).at(-1); };
    const PINK = { ...source.pill, imprintSides: [], imprintConfidence: 0.2, colors: ["pink"] };
    const breaksOff = async (pill: PillReading) => {
      vi.mocked(readPill).mockResolvedValueOnce(pill).mockRejectedValue(new AiUnavailableError());
      const last = await once(first(A, "", bottle)); vi.mocked(readPill).mockReset().mockResolvedValue(source.pill); return last;
    };
    it("it had read something else: the next photo knows, and so does the one after that", async () => {
      expect((await stopped(() => first(A, "", bottle))).type).toBe("error");
      const second = await once(first("b".repeat(32), A)); expect(verdictOf(second)).toBe("UNSURE");
      expect(verdictOf(await next("previousId", second, FINE))).toBe("UNSURE");
    }, 20_000);
    it("it had seen a color that only the next photo can judge", async () => {
      expect(await breaksOff(PINK)).toMatchObject({ type: "error" });
      const second = await once(first("b".repeat(32), A)); expect(verdictOf(second)).toBe("UNSURE"); expect(second.result.earlier.held).toBe(true);
    }, 20_000);
    it("it had a red answer that got lost on the way", async () => {
      answer(WRONG); expect(verdictOf(await once(first(A, "", bottle)))).toBe(WRONG); answer(FINE);
      expect(verdictOf(await once(first("b".repeat(32), A)))).toBe(WRONG);
    });
    it("it saw nothing wrong: the next photo can be fine", async () => {
      expect((await breaksOff(source.pill)).type).toBe("error");
      expect(verdictOf(await once(first("b".repeat(32), A)))).toBe("MATCH");
    }, 20_000);
    it("nobody has a note of it: it may have seen anything, so the next photo isn't fine", async () => {
      const last = await once(first("c".repeat(32), "d".repeat(32)));
      expect(last.result.decision).toMatchObject({ verdict: "UNSURE", title: "Another photo of this bottle isn't finished." });
    }, 20_000);
    // The page sends the same photo again while the first try still runs on another server, and that one's marks on its readings were lost.
    const overtaken = async (seen: PillReading, waitMs = "") => {
      let release = () => {}, waiting = 0; const gate = new Promise<void>((r) => { release = r; }); clearReadCacheForTests(); vi.stubEnv("BOTTLE_SAME_WAIT_MS", waitMs);
      vi.mocked(readPill).mockImplementation(async () => { waiting++; await gate; return seen; });
      const slow = POST(first(A, "", bottle)).then(events); await vi.waitFor(() => expect(waiting).toBeGreaterThan(0), { timeout: 20_000 });
      vi.mocked(readPill).mockReset().mockResolvedValue(source.pill);
      const quick = once(first(A, A, bottle));
      if (!waitMs) setTimeout(release, 6000);
      const last = await quick; release(); await slow; vi.unstubAllEnvs();
      return last;
    };
    it("the second try waits for the first, and says what that one saw", async () => {
      const second = await overtaken({ ...source.pill, imprintSides: ["TEVA", "5728"] });
      expect(["UNSURE", "MISMATCH"]).toContain(verdictOf(second)); expect(second.waits).toBeUndefined();
      expect(["UNSURE", "MISMATCH"]).toContain(verdictOf(await next("previousId", second, FINE)));
    }, 40_000);
    it("the second try is fine when the first one was", async () => { expect(verdictOf(await overtaken(source.pill))).toBe("MATCH"); }, 40_000);
    it("a first try that takes too long: not fine, and the next photo asks again", async () => {
      const second = await overtaken({ ...source.pill, imprintSides: ["TEVA", "5728"] }, "300");
      expect(second).toMatchObject({ waits: true, result: { decision: { verdict: "UNSURE", title: "Another photo of this bottle isn't finished." } } });
      expect(["UNSURE", "MISMATCH"]).toContain(verdictOf(await once(first("b".repeat(32), A))));
    }, 40_000);
    it("it is still running, too many are listed, or they can't be looked up: not fine", async () => {
      let release = () => {}, waiting = 0; const gate = new Promise<void>((r) => { release = r; }); clearReadCacheForTests();
      vi.mocked(readPill).mockImplementation(async () => { waiting++; await gate; return source.pill; });
      const slow = POST(first(A, "", bottle)).then(events); await vi.waitFor(() => expect(waiting).toBeGreaterThan(0), { timeout: 20_000 });
      vi.mocked(readPill).mockResolvedValue(source.pill);
      expect((await once(first("b".repeat(32), A))).result.decision).toMatchObject({ verdict: "UNSURE", title: "Another photo of this bottle isn't finished." });
      release(); await slow; expect(verdictOf(await once(first("c".repeat(32), A)))).toBe("MATCH");
      expect(verdictOf(await once(first("d".repeat(32), Array.from({ length: 50 }, (_, i) => String(i).padStart(32, "0")).join(","))))).toBe("UNSURE");
      const store = await import("@/lib/redis"), down = async () => { throw new Error("down"); };
      const spy = vi.spyOn(store, "getRedis").mockImplementation(() => (new Error().stack?.includes("result-store") ? { hset: down, expire: down, hgetall: down, get: async () => null, set: async () => "OK" } as never : null));
      try { expect(verdictOf(await once(first("e".repeat(32), A)))).toBe("UNSURE"); } finally { spy.mockRestore(); }
    }, 40_000);
  });
});
