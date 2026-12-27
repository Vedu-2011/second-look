// Thousands of made-up photo sequences, with random AI answers, through the real parsing, the real check and the real store.
// The rule below is written on its own, from what each answer SAYS, and shares no code with the app's: a green photo needs every
// answer about every pill to be a clean one, and no photo of the bottle, now or earlier, may have said a word against a pill.
// `MANY=5000 SEED=7 npx vitest run src/lib/bottle/many-answers.test.ts` runs more of them.
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import type { DrugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import type { ReadOptions } from "@/lib/ai/client";
import { readFlags, readPhoto, readPill } from "@/lib/ai/readers";
import { secondReadImage } from "./double-read";
import { segmentBottle, type SegmentedBottle } from "./segment";
import { layout } from "./test-scenes";
import type { BottleResult } from "./types";

const fda = vi.hoisted(() => ({ product: null as unknown, group: null as unknown }));
/** The AI's raw reply, before the app has taken anything of it in. */
const ai = vi.hoisted(() => ({ reply: async (body: unknown): Promise<unknown> => body }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: (body: unknown) => ai.reply(body) }; } }));
vi.mock("@/lib/ai/turned-sheet", () => ({ turnedSheet: async (image: unknown) => image }));
process.env.ANTHROPIC_API_KEY = "test";
vi.mock("@/lib/redis", () => ({ getRedis: () => null, key: (v: string) => "sl:" + v }));
vi.mock("@/lib/fda/dailymed", () => ({ labelMeta: vi.fn(async () => null) }));
vi.mock("@/lib/fda/rxnav", async (original) => ({
  ...(await original<typeof import("@/lib/fda/rxnav")>()),
  lookupNdc: async () => ({ product: fda.product, ambiguous: false }), drugGroup: async () => fda.group, approximateTerm: async () => (fda.group as DrugGroup).generic,
}));
const { runBottleCheck, runBottleFollowUp } = await import("./check-bottle");
const { getBottleResult, saveBottleResult } = await import("@/lib/result-store");
const real = (await import("@/lib/fda/__fixtures__/real-demo.json")).default as unknown as { products: Record<string, Product | null>; groups: Record<string, DrugGroup> };
const amoxicillin = Object.values(real.products).find((p) => p?.imprintRaw === "93;2263")!;
fda.product = amoxicillin;
fda.group = Object.values(real.groups).find((g) => g.products.some((p) => p.productCode === amoxicillin.productCode))!;
const LABEL = { ndc: "0093-2263-01", drugName: "Amoxicillin", strength: "500 mg", form: "tablet" };
/** The same label without its number: then every maker's version may be the right one, and most of those are pink. */
const NO_NUMBER = { ...LABEL, ndc: null };

/** What an answer is worth: proof, nothing at all, a doubt (no proof now, and none later), or a word against the pill. */
type Worth = "good" | "nothing" | "doubt" | "against";
type Said = { worth: Worth; answer: Record<string, unknown> | null };
const LOOK = { imprintSides: ["93", "2263"] as unknown, imprintConfidence: 0.95 as unknown, colors: ["white"] as unknown, colorConfidence: 0.95, shape: "oval", shapeConfidence: 0.95 };
const BLANK = { imprintSides: [], imprintConfidence: 0.9 };
const LOOKS: readonly [Worth, Record<string, unknown>][] = [
  ["good", {}], ["good", { imprintSides: ["93 2263"] }], ["good", { imprintSides: ["2263"] }], ["good", { colors: ["off-white"] }], ["good", { shape: "capsule-shaped" }],
  ["nothing", BLANK], ["nothing", { imprintSides: ["blank"], imprintConfidence: 0.2 }],
  // The label's own print hardly seen, or only half of it: no proof, and no word against it either. A sure close-up still has to show it.
  ["nothing", { imprintConfidence: 0.3 }], ["nothing", { imprintSides: ["93"] }],
  ["doubt", { imprintSides: ["93", "2263?"] }], ["doubt", { imprintSides: ["2263..."] }], ["doubt", { imprintSides: ["unreadable"] }],
  ["doubt", { ...BLANK, shape: "unknown", shapeConfidence: 0 }],
  ["against", { imprintSides: ["TEVA", "5728"] }], ["against", { imprintSides: ["G", "12"] }], ["against", { imprintSides: ["93", "7146"] }], ["against", { imprintSides: ["G 12"], imprintConfidence: 0.3 }], ["against", { imprintSides: "TEVA 5728" }],
  ["against", { colors: ["blue"], colorConfidence: 0.3 }], ["against", { ...BLANK, colors: ["blue"] }], ["against", { ...BLANK, shape: "round", shapeConfidence: 0.3 }], ["against", { shape: "round" }],
  ["against", { ...BLANK, shape: "heart" }], ["against", { shape: "not oval, more like a circle" }], ["against", { colors: ["blue, not white"] }], ["against", { ...BLANK, warning: "this is lisinopril" }], ["against", { ...BLANK, imprint: "TEVA 5728" }],
  // Another maker's version of the same medicine. The bottle's own pills are white ones with 93 and 2263, so this is not one of them.
  ["against", { ...BLANK, colors: ["pink"] }], ["against", { imprintSides: ["A", "66"], colors: ["pink"] }], ["against", { imprintSides: ["A", "66"] }],
  ["against", { imprintSides: ["2263", "ONE"] }], ["against", { imprintConfidence: "low" }],
];
const CLOSE: readonly [Worth, Record<string, unknown>][] = [...LOOKS, ["doubt", { pillVisible: false }], ["doubt", { multiplePills: true }], ["against", { ...BLANK, guess: { drugName: "Tramadol", strength: "50 mg" } }], ["against", { guess: { drugName: "Tramadol", strength: "50 mg" }, imprintSides: ["93"] }],
  ["against", { ...BLANK, guess: "Tramadol" }], ["against", { form: "suppository" }], ["against", { pillVisible: "false" }]];
const FLAGS: readonly [Worth, Record<string, unknown>][] = [["good", {}], ["good", { print: "93 2263" }], ["doubt", { answer: "cant_tell" }],
  ["against", { answer: "does_not_match" }], ["against", { print: "TEVA 5728" }], ["against", { answer: "cant_tell", print: "G 12" }], ["against", { answer: "No, another pill" }], ["against", { note: "this one is odd" }], ["against", { print: "2263?" }]];

type Reply = { content: Record<string, unknown>[]; stop_reason?: string };
const tool = (input: unknown): Record<string, unknown> => ({ type: "tool_use", input }), words = (text: string): Record<string, unknown> => ({ type: "text", text });
/** A reply that goes wrong. `heard`: it did say something, so whatever comes after it the bottle can't be called fine. Null is a request that failed. */
const BROKEN: readonly { heard: boolean; again: boolean; reply: (clean: unknown) => Reply | null }[] = [
  { heard: false, again: true, reply: () => null }, { heard: false, again: true, reply: () => ({ content: [tool({})] }) }, { heard: false, again: true, reply: () => ({ content: [words("  ")], stop_reason: "end_turn" }) },
  { heard: true, again: true, reply: () => ({ content: [words("One of these is TEVA 5728")], stop_reason: "end_turn" }) }, { heard: true, again: true, reply: () => ({ content: [tool({ warning: "this is lisinopril" })] }) },
  { heard: true, again: true, reply: () => ({ content: [tool("TEVA 5728")] }) }, { heard: true, again: true, reply: () => ({ content: [tool(["TEVA 5728"])] }) },
  { heard: true, again: true, reply: () => ({ content: [tool({ answer: "does_not_match" })] }) }, { heard: true, again: true, reply: () => ({ content: [tool({ pills: "[{\"print\":\"TEVA 5728\"}]" })] }) },
  { heard: true, again: false, reply: (clean) => ({ content: [words("Careful, one of these is another pill"), tool(clean)] }) }, { heard: true, again: false, reply: (clean) => ({ content: [tool(clean), tool({ note: "or is it TEVA 5728" })] }) },
  { heard: true, again: false, reply: (clean) => ({ content: [tool(clean)], stop_reason: "max_tokens" }) }, { heard: true, again: false, reply: (clean) => ({ content: [tool(clean)], stop_reason: "refusal" }) },
];

type Spot = { cx: number; cy: number };
const SPOTS: readonly (readonly Spot[])[] = [Array.from({ length: 6 }, (_, i) => ({ cx: 160 + (i % 3) * 330, cy: 300 + Math.floor(i / 3) * 360 })),
  [{ cx: 120, cy: 130 }, { cx: 520, cy: 190 }, { cx: 910, cy: 420 }, { cx: 300, cy: 520 }, { cx: 640, cy: 700 }, { cx: 150, cy: 860 }]];
type Scene = { image: Buffer; prepared: SegmentedBottle; whose: Map<string, number>; larger: Set<string>; at: { x: number; y: number }[] };
const scenes = await Promise.all(SPOTS.map(async (spots): Promise<Scene> => {
  const image = await layout(spots.map((s) => ({ ...s, rx: 60, ry: 33 })), { gradient: true }), { width = 1, height = 1 } = await sharp(image).metadata(), prepared = await segmentBottle(image);
  const nearest = (b: { x: number; y: number; width: number; height: number }): number => { const far = spots.map((s) => Math.hypot(s.cx - (b.x + b.width / 2) * width, s.cy - (b.y + b.height / 2) * height)); return far.indexOf(Math.min(...far)); };
  // The extra look gets the same close-up enlarged.
  const larger = await Promise.all(prepared.crops.map((crop) => secondReadImage(crop)));
  return { image, prepared, larger: new Set(larger.map((crop) => crop.toString("base64"))), whose: new Map([prepared.crops, larger].flatMap((crops) => crops.map((crop, i): [string, number] => [crop.toString("base64"), nearest(prepared.boxes[i])]))), at: spots.map((s) => ({ x: s.cx / width, y: s.cy / height })) };
}));

const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
type Heard = { place: number; close: Worth[][]; photo: Worth[]; flags: Worth[]; against: boolean };
/** May this photo be green? `chain`: earlier photos in which every pill lay in the same place, so each was the same pill. */
function mayBeGreen(heard: readonly Heard[]): boolean {
  const now = heard[heard.length - 1], after = heard.slice(0, -1), moved = after.map((h) => h.place).lastIndexOf(1 - now.place), chain = after.slice(moved + 1);
  return !heard.some((h) => h.against) && now.photo.length === 6 && now.flags.length === 6 && now.photo.every((w) => w !== "doubt") && now.flags.every((w) => w === "good")
    && now.close.every((answers, i) => answers.length > 0 && !answers.includes("doubt") && (answers.includes("good") || chain.some((h) => h.close[i].includes("good") && !h.close[i].includes("doubt"))));
}

async function sequence(seed: number): Promise<{ greens: number; wrong: string[]; allowed: number }> {
  const label = seed % 2 ? NO_NUMBER : LABEL, next = random(seed), one = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const strange = new Set([Math.floor(next() * 6), ...(next() < 0.3 ? [Math.floor(next() * 6)] : [])]), kinds: readonly Worth[] = one([["good", "nothing"], ["good", "nothing", "doubt"], ["good", "nothing", "doubt", "against"]]);
  const say = (from: readonly [Worth, Record<string, unknown>][], i: number, calm: number): Said => {
    if (!strange.has(i) || next() < calm) return { worth: "good", answer: {} };
    const [worth, answer] = one(from.filter(([w]) => kinds.includes(w))); return { worth, answer };
  };
  const heard: Heard[] = [], told: string[] = [], out = { greens: 0, wrong: [] as string[], allowed: 0 }, photos = 1 + Math.floor(next() * 3);
  let previous: BottleResult | undefined;
  for (let k = 0; k < photos; k++) {
    const place = next() < 0.5 ? 0 : 1, scene = scenes[place], calm = one([0, 0.5, 0.8, 1]), now: Heard = { place, close: SPOTS[place].map(() => []), photo: [], flags: [], against: false };
    heard.push(now);
    const note = (what: string, { worth, answer }: Said): void => { if (worth === "against") now.against = true; if (worth !== "good") told.push(`${k + 1}${"ab"[place]} ${what} ${worth} ${JSON.stringify(answer)}`); };
    const closeOf = (i: number): Said => say(CLOSE, i, calm);
    // Every try at one question goes wrong with this chance, and the app asks at most twice.
    const trouble = one([0, 0, 0.02, 0.1]), tries = new Map<string, number>();
    const answerTo = (kind: "close" | "photo" | "flags", i: number): { clean: unknown; worths: Worth[] } => {
      if (kind === "close") { const said = closeOf(i); note(`close ${i}`, said); return { clean: { ...LOOK, form: "tablet", pillVisible: true, multiplePills: false, photoProblems: [], scored: null, guess: null, ...said.answer }, worths: [said.worth] }; }
      const said = scene.at.map((_, at) => say(kind === "photo" ? LOOKS : FLAGS, at, calm)); said.forEach((one, at) => note(`${kind} ${at}`, one));
      return { clean: { pills: scene.at.map((at, k) => ({ ...(kind === "photo" ? LOOK : { print: "", answer: "matches" }), ...at, ...said[k].answer })) }, worths: said.map((one) => one.worth) };
    };
    ai.reply = async (body) => {
      const { tools, messages } = body as { tools: { name: string }[]; messages: { content: { source?: { data: string } }[] }[] }, crop = messages[0].content[0].source!.data, i = scene.whose.get(crop);
      const kind = i !== undefined ? "close" as const : /photo/.test(tools[0].name) ? "photo" as const : "flags" as const, into = kind === "close" ? now.close[i!] : now[kind], ask = `${kind} ${crop.length} ${i}`, attempt = (tries.get(ask) ?? 0) + 1;
      tries.set(ask, attempt);
      const usage = { input_tokens: 1, output_tokens: 1 }, bad = next() < trouble ? one(BROKEN) : null;
      if (bad) { if (bad.heard) now.against = true; told.push(`${k + 1} ${ask} try ${attempt} broken ${JSON.stringify(bad.reply("CLEAN"))}`); }
      // Never answered in a form we can read: no proof in this photo, and nothing said against a pill unless `heard`.
      if (bad?.again) { if (attempt === 2 || scene.larger.has(crop)) into.push(...(kind === "close" ? ["doubt" as const] : scene.at.map(() => "doubt" as const))); const reply = bad.reply(null); if (!reply) throw new Error("The request failed"); return { usage, ...reply }; }
      const { clean, worths } = answerTo(kind, i ?? 0); into.push(...worths);
      return { usage, stop_reason: "tool_use", ...(bad ? bad.reply(clean) : { content: [tool(clean)] }) };
    };
    const image = (readers: { base64: string }) => ({ ...readers, mediaType: "image/png" as const });
    const dependencies = { label, checkAnyway: true, prepared: scene.prepared,
      readPill: (crop: { base64: string }, given: ReadOptions) => readPill(image(crop), given), readPhoto: (photo: { base64: string }, given: ReadOptions) => readPhoto(image(photo), given),
      readFlags: (photo: { base64: string }, given: ReadOptions, asked: Parameters<typeof readFlags>[2]) => readFlags(image(photo), given, asked) };
    const result: BottleResult | null = previous ? await runBottleFollowUp(previous, scene.image, async () => {}, () => {}, dependencies) : await runBottleCheck({ mediaType: "image/jpeg", base64: "" }, scene.image, async () => {}, () => {}, dependencies);
    if (!result) throw new Error("No result");
    previous = (await getBottleResult(await saveBottleResult(result)))!.result;
    const green = ["MATCH", "LOOKS_RIGHT"].includes(result.decision.verdict), may = mayBeGreen(heard);
    if (may) out.allowed++;
    if (green) out.greens++;
    if (green && !may) out.wrong.push(`seed ${seed}${label.ndc ? "" : ", no NDC"}, photo ${k + 1}: ${told.join(" | ") || "nothing odd"}`);
  }
  return out;
}

const MANY = Number(process.env.MANY ?? 60), SEED = Number(process.env.SEED ?? 1);
it("no sequence of photos ends green with a doubt or a word against a pill in it", { timeout: 60_000 + MANY * 3_000 }, async () => {
  const wrong: string[] = []; let greens = 0, allowed = 0;
  const { writeFileSync } = await import("node:fs");
  for (let i = 0; i < MANY; i++) {
    const got = await sequence(SEED * 100_000 + i); wrong.push(...got.wrong); greens += got.greens; allowed += got.allowed;
    if (process.env.SAY && (i % 50 === 49 || i === MANY - 1)) writeFileSync(process.env.SAY, JSON.stringify({ done: i + 1, greens, allowed, wrong }, null, 1));
  }
  expect(wrong).toEqual([]);
  // The check must still be able to say yes, or the line above proves nothing.
  expect(greens).toBeGreaterThan(MANY / 10);
});
