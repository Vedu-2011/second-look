// A saved or shared result page, opened again after the bottle changed. Break-in rounds found "All 10 pills match your label"
// on the page of a bottle that had turned red since, and a doubt that didn't go along with a link to a second phone.
import sharp from "sharp";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scene } from "@/lib/bottle/test-scenes";
import { agrees, sees } from "@/lib/bottle/test-witness";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { decide, type LabelReading, type PillReading } from "@/lib/verdict-engine";

vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), notFound: () => { throw new Error("404"); } }));
vi.mock("@/lib/redis", () => ({ getRedis: vi.fn(() => null), key: (v: string) => "sl:" + v }));
vi.mock("@/lib/rate-limit", async (original) => ({ ...await original<typeof import("@/lib/rate-limit")>(), consumeCheckLimit: async () => ({ allowed: true, count: 1 }), consumePreparationLimit: async () => ({ allowed: true, count: 1 }) }));
vi.mock("@/lib/ai/readers", () => ({ readLabel: vi.fn(), readPill: vi.fn(), readPillGroup: vi.fn(), readPhoto: vi.fn(), readFlags: vi.fn() }));
vi.mock("@/lib/ai/explain", () => ({ explain: vi.fn(async () => ({ summary: "", pharmacyScript: "" })) }));
vi.mock("@/lib/check-service", () => ({ runCheck: vi.fn(), runResolvedCheck: vi.fn(), resolveLabelData: vi.fn() }));
const { POST: ONE } = await import("@/app/api/check/route");
const { POST: POUR } = await import("@/app/api/check-bottle/route");
const { POST: TYPED } = await import("@/app/api/verify/route");
const { clearRateLimitForTests } = await import("@/lib/rate-limit");
const { readLabel, readPill, readPhoto, readFlags } = await import("@/lib/ai/readers");
const { runCheck, runResolvedCheck, resolveLabelData } = await import("@/lib/check-service");
const { clearReadCacheForTests } = await import("@/lib/ai/read-cache");
const { default: ResultPage } = await import("./[id]/page");
const { saveBottleResult, saveResult } = await import("@/lib/result-store");
const { getRedis } = await import("@/lib/redis");
const { bottleShelf, joinShelves } = await import("@/lib/bottle/shared-notes");

const sample = SAMPLE_RESULTS[0].result, data = { labelProduct: sample.labelProduct, sameDrugProducts: [sample.labelProduct!] };
type Pill = PillReading & Record<string, unknown>;
const right = { ...sample.pill, pillVisible: true, multiplePills: false } as Pill, blank = { ...right, imprintSides: [], imprintConfidence: 0 } as Pill;
const wrong = { ...right, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 } as Pill, faint = { ...wrong, imprintConfidence: 0.6 } as Pill;
const label = { ...sample.label, isPrescriptionLabel: true } as LabelReading;
const photo = { dataUrl: `data:image/png;base64,${(await sharp({ create: { width: 24, height: 24, channels: 3, background: "white" } }).png().toBuffer()).toString("base64")}` };
let pile = await scene(6);
const blob = (b: Buffer) => new Blob([new Uint8Array(b)], { type: "image/png" });
const events = async (response: Response) => (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
const post = (body: object) => ONE(new Request("http://localhost/api/check", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const answer = (all: { type: string }[]) => all.findLast((event) => event.type !== "held") as never as { type: string; continuationId: string; shareId: string; continuationToken: string; result: { shareId: string; verdict: string; reasons: string[]; decision: { verdict: string } } };

/** A new "Check one pill" of this bottle: a new check id, as after "Start over" or a reload. */
const one = async (bottleId: string, pill: Pill, more: object = {}) => {
  vi.mocked(readPill).mockResolvedValue(pill as never);
  return events(await post({ labelImage: photo, pillImage: photo, checkId: crypto.randomUUID(), bottleId, allowFlip: false, ...more }));
};
/** A new pour of this bottle, as after a reload: only the bottle's number is known. */
const pour = async (bottleId: string, pill: Pill, more: Record<string, string> = {}) => {
  clearReadCacheForTests(); vi.mocked(readPill).mockResolvedValue(pill as never); vi.mocked(readPhoto).mockImplementation(sees(pill as never));
  const form = new FormData(); form.set("labelImage", blob(await scene(1)), "label.png"); form.set("bottleImage", blob(pile), "bottle.png"); form.set("bottleId", bottleId);
  for (const [name, value] of Object.entries(more)) form.set(name, value);
  return events(await POUR(new Request("http://localhost/api/check-bottle", { method: "POST", body: form })));
};
const verdict = (all: { type: string }[]) => { const last = answer(all); return last.type !== "result" ? last.type : last.result.decision?.verdict ?? last.result.verdict; };

beforeEach(() => {
  clearRateLimitForTests();
  vi.mocked(getRedis).mockReturnValue(null); clearReadCacheForTests();
  vi.mocked(readLabel).mockResolvedValue(label as never); vi.mocked(readFlags).mockImplementation(agrees);
  vi.mocked(resolveLabelData).mockResolvedValue({ data } as never);
  vi.mocked(runCheck).mockImplementation(async (l, p) => ({ ...sample, ...decide(l, p, data), label: l, pill: p }));
  vi.mocked(runResolvedCheck).mockImplementation(async (l, p) => ({ ...structuredClone(sample), ...decide(l, p, data), label: l, pill: p }));
});

const idOf = (all: { type: string }[]) => answer(all).shareId ?? answer(all).result.shareId;
const open = async (id: string) => renderToStaticMarkup(await ResultPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
const now = (html: string) => /data-saved-now="(\w+)"/.exec(html)?.[1];
/** Anything that says or shows "fine": the green card, a tick, a green ring, the words. */
const FINE = /verdict-match|verdict-same|text-match|border-match|bg-match|✓|≈|[Mm]atches (?:your|the) label|All match|Looks right|\d+ match|pills? match(?:es)?(?! your label\.<)/;
const later = (ms = 60_000) => vi.setSystemTime(Date.now() + ms);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("a saved page never shows a standing green", () => {
  it("one pill: the date, a new check is needed, and no word that it was right", async () => {
    const first = await one(crypto.randomUUID(), right); expect(verdict(first)).toBe("MATCH");
    const html = await open(idOf(first));
    expect(now(html)).toBe("new"); expect(html).toContain("A new check is needed."); expect(html).toMatch(/<time dateTime="\d{4}-/); expect(html).not.toMatch(FINE);
  });
  it("a pour, and more pills beside it", async () => {
    const bottle = crypto.randomUUID(), first = await pour(bottle, right); expect(verdict(first)).toBe("MATCH");
    const html = await open(idOf(first)); expect(now(html)).toBe("new"); expect(html).toContain("6 pills"); expect(html).not.toMatch(FINE);
    const more = await pour(bottle, right, { morePillsOf: idOf(first), continuationToken: answer(first).continuationToken }); expect(verdict(more)).toBe("MATCH");
    const both = await open(idOf(more)); expect(now(both)).toBe("new"); expect(both).not.toMatch(FINE);
  });
  it("pages saved before a bottle had a number", async () => {
    const { result } = answer(await one(crypto.randomUUID(), right)); const html = await open(await saveResult({ result, explanation: { summary: "It matches your label.", pharmacyScript: "" } } as never));
    expect(now(html)).toBe("new"); expect(html).not.toMatch(FINE);
    const old = await open(await saveBottleResult(answer(await pour(crypto.randomUUID(), right)).result as never)); expect(now(old)).toBe("new"); expect(old).not.toMatch(FINE);
  });
  it("no right pill gets a tick beside a wrong one or one nobody could read", async () => {
    for (const [pill, says] of [[wrong, "red"], [blank, "doubt"]] as const) {
      const result = structuredClone(answer(await pour(crypto.randomUUID(), right)).result) as never as import("@/lib/bottle/types").BottleResult, other = answer(await pour(crypto.randomUUID(), pill)).result as never as import("@/lib/bottle/types").BottleResult;
      result.pills[0] = { ...other.pills[0], number: result.pills[0].number, box: result.pills[0].box }; result.decision = other.decision;
      const html = await open(await saveBottleResult(result)); expect(now(html)).toBe(says); expect(html).toContain('data-marker="readAs"'); expect(html).not.toMatch(FINE);
    }
  });
});

describe("a later answer about the same bottle takes over the saved page", () => {
  const CHECKS = { "one pill": one, "a pour": pour } as const;
  for (const [saved, first] of Object.entries(CHECKS)) for (const [next, then] of Object.entries(CHECKS)) {
    for (const [what, pill] of [["a wrong pill", wrong], ["a faint wrong print", faint], ["a plain \"can't tell\"", blank]] as const) it(`${saved}, then ${next}: ${what}`, async () => {
      const bottle = crypto.randomUUID(), before = await first(bottle, right); expect(verdict(before)).toBe("MATCH"); later();
      const came = verdict(await then(bottle, pill)), says = came === "MISMATCH" ? "red" : "doubt"; expect(came).not.toBe("MATCH"); // many pills with the same faint wrong print are a red
      if (pill === wrong) expect(says).toBe("red"); if (pill === blank) expect(says).toBe("doubt");
      const html = await open(idOf(before)); expect(now(html)).toBe(says); expect(html).not.toMatch(FINE);
      if (says === "red") expect(html).toContain("Another check of this bottle found a pill that doesn");
      expect(now(await open(idOf(await first(crypto.randomUUID(), right))))).toBe("new"); // another bottle knows nothing of it
    });
  }
  it("a typed pill counts too, and red stays after a later fine-looking photo", async () => {
    const bottle = crypto.randomUUID(), before = await pour(bottle, right); later();
    const typed = await TYPED(new Request("http://localhost/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bottleId: bottle, label: { ndc: sample.label.ndc, form: "tablet" }, pill: { ...right, imprintSides: ["TEVA", "5728"], imprintConfidence: 1, form: "tablet", guess: null, pillVisible: undefined, multiplePills: undefined } }) }));
    expect((await typed.json()).verdict).toBe("MISMATCH"); expect(now(await open(idOf(before)))).toBe("red");
    later(); await one(bottle, right); expect(now(await open(idOf(before)))).toBe("red");
  });
  it("a plain \"can't tell\" from before the saved check says nothing about it, a doubt does", async () => {
    const bottle = crypto.randomUUID(); await one(bottle, blank); later(); const next = await one(bottle, right); expect(verdict(next)).toBe("MATCH");
    expect(now(await open(idOf(next)))).toBe("new");
  });
  it("a red page stays red, with its reason, whatever came later", async () => {
    const bottle = crypto.randomUUID(), red = await one(bottle, wrong); later(); await one(bottle, right);
    const html = await open(idOf(red)); expect(now(html)).toBe("red"); expect(html).toContain("5728"); expect(html).not.toContain("Check this bottle again");
  });
  it("when the notes can't be looked up, the page says so and still isn't green", async () => {
    const before = await one(crypto.randomUUID(), right), down = async () => { throw new Error("down"); };
    vi.mocked(getRedis).mockReturnValue({ hgetall: down, get: down } as never);
    const html = await open(idOf(before)); expect(now(html)).toBe("new"); expect(html).toContain("look up the other checks"); expect(html).not.toMatch(FINE);
  });
});

describe("a check that starts from a saved page", () => {
  it("is about the same bottle: the page hands on its number, so a doubt reaches a second phone and its answer comes back", async () => {
    const bottle = crypto.randomUUID(), before = await pour(bottle, right); later(); expect(verdict(await one(bottle, faint))).toBe("UNSURE");
    const html = await open(idOf(before)), number = /href="\/check#bottle=([0-9a-f-]{36})"/.exec(html)?.[1]; expect(number).toBe(bottle);
    expect(verdict(await one(number!, right))).toBe("UNSURE");
  });
});

describe("two phones gave one bottle a number each, and a saved page brought the one to the other", () => {
  const typed = async (bottleId: string, pill: Pill, more: object = {}) => {
    const response = await TYPED(new Request("http://localhost/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bottleId, ...more, label: { ndc: sample.label.ndc, form: "tablet" }, pill: { ...right, imprintSides: pill.imprintSides, imprintConfidence: 1, colorConfidence: 1, shapeConfidence: 1, form: "tablet", guess: null } }) }));
    return (await response.json()).verdict as string;
  };
  const SCREENS = {
    "one pill": async (bottle: string, pill: Pill, also: string[] = []) => verdict(await one(bottle, pill, { sameBottles: also })),
    "a pour": async (bottle: string, pill: Pill, also: string[] = []) => verdict(await pour(bottle, pill, { sameBottles: also.join(",") })),
    "a typed pill": (bottle: string, pill: Pill, also: string[] = []) => typed(bottle, pill, { sameBottles: also }),
  } as const;
  for (const [screen, check] of Object.entries(SCREENS)) {
    it(`${screen}: a wrong pill found here shows on the other phone's page, on its next check, and on a third number's`, async () => {
      const [mine, theirs, third] = [0, 0, 0].map(() => crypto.randomUUID()), before = await pour(theirs, right), far = await one(third, right); later();
      expect(await SCREENS["one pill"](theirs, right, [third])).toBe("MATCH");
      expect(await check(mine, wrong, [theirs])).toBe("MISMATCH"); later();
      for (const saved of [before, far]) expect(now(await open(idOf(saved)))).toBe("red");
      for (const again of Object.values(SCREENS)) expect(await again(theirs, right)).not.toBe("MATCH");
      expect(await check(crypto.randomUUID(), right)).toBe("MATCH"); // a bottle nobody joined knows nothing of it
    });
    it(`${screen}: what the other phone found counts here, and the pages here say so`, async () => {
      for (const [pill, says] of [[wrong, "red"], [faint, "doubt"]] as const) {
        const mine = crypto.randomUUID(), theirs = crypto.randomUUID(), before = await one(mine, right); await one(theirs, pill); later();
        expect(now(await open(idOf(before)))).toBe("new"); expect(await check(mine, right, [theirs])).not.toBe("MATCH"); expect(now(await open(idOf(before)))).toBe(says);
      }
    });
    it(`${screen}: right pills under both numbers are still fine, and more numbers than one bottle can have are not`, async () => {
      const mine = crypto.randomUUID(), theirs = crypto.randomUUID(); await pour(theirs, right); later();
      expect(await check(mine, right, [theirs, mine.toUpperCase()])).toBe("MATCH");
      expect(await check(mine, right, Array.from({ length: 9 }, () => crypto.randomUUID()))).toBe("UNSURE");
    });
  }
  it("a pour with a number that isn't whole can't tell", async () => { expect(await verdict(await pour(crypto.randomUUID(), right, { sameBottles: "x" }))).toBe("UNSURE"); });
  it("a chain of numbers too long to follow never comes out fine", async () => {
    const chain = Array.from({ length: 26 }, () => crypto.randomUUID());
    for (let i = 0; i + 1 < chain.length; i++) await joinShelves(bottleShelf(chain[i]), [bottleShelf(chain[i + 1])]);
    expect(await SCREENS["one pill"](chain[0], right)).toBe("UNSURE"); expect(now(await open(idOf(await one(chain[0], right))))).toBe("doubt");
  });
  for (const screen of ["one pill", "a pour"] as const) it(`${screen}: a link to the other number that couldn't be written never comes out fine`, async () => {
    const store = new Map<string, Record<string, unknown>>(), theirs = crypto.randomUUID();
    vi.mocked(getRedis).mockReturnValue({ get: async () => null, set: async () => "OK", exists: async () => 0, del: async () => 1, expire: async () => 1, hgetall: async (k: string) => store.get(k) ?? null,
      hset: async (k: string, v: Record<string, unknown>) => { if (k.includes(theirs)) throw new Error("down"); store.set(k, { ...store.get(k), ...v }); } } as never);
    expect(await SCREENS[screen](crypto.randomUUID(), right, [theirs])).toBe("UNSURE");
  }, 30_000);
});

describe("starting over with fewer pills", () => {
  it("pills nobody could read still count: no later pour is fine by itself, fewer pills can't stand in for them, and as many can once the person says it's them", async () => {
    const bottle = crypto.randomUUID(), mixed = await scene(6), fewer = await scene(5); expect(mixed).not.toEqual(fewer);
    const first = await pour(bottle, blank), unreadSame = (first.find((event) => event.type === "unread") as { unread: { mine: string } }).unread.mine; expect(verdict(first)).not.toBe("MATCH"); later();
    pile = fewer; expect(verdict(await pour(bottle, right))).toBe("UNSURE"); later();
    const less = await pour(bottle, right, { unreadSame }); expect(verdict(less)).toBe("UNSURE"); expect(JSON.stringify(answer(less).result.decision)).toContain("Put all 6 in view"); later();
    pile = mixed; expect(verdict(await pour(bottle, right))).toBe("UNSURE"); later(); expect(verdict(await pour(bottle, right, { unreadSame }))).toBe("MATCH");
  });
});
