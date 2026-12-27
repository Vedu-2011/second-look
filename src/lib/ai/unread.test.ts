// An answer we couldn't take in may have held a word against a pill. It is heard all the same, also when asking again gives a clean one.
import { beforeEach, describe, expect, it, vi } from "vitest";
import real from "@/lib/fda/__fixtures__/real-demo.json";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
process.env.ANTHROPIC_API_KEY = "test";
const { readFlags, readLabel, readPhoto, readPill, readPillGroup } = await import("./readers");
const { AiUnavailableError } = await import("./client");
const { isDoubtful } = await import("./clean-pill");
const { parsePill } = await import("./salvage");
const { speaksAgainstAll } = await import("@/lib/bottle/green-gate");

const IMAGE = { mediaType: "image/png" as const, base64: "test" }, usage = { input_tokens: 1, output_tokens: 1 };
const tool = (input: unknown) => ({ type: "tool_use", input }), words = (text: string) => ({ type: "text", text });
const replies = (...all: unknown[][]): void => all.forEach((content) => create.mockResolvedValueOnce({ usage, content }));
const SURE = { imprintSides: ["G", "12"], imprintConfidence: 0.9, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9 };
const PILL = { ...SURE, form: "tablet", pillVisible: true, multiplePills: false, photoProblems: [], scored: null, guess: null };
const LABEL = { drugName: "Metformin", strength: "1000 mg", dosageForm: "tablet", ndc: null, pharmacyName: null, directions: null, isPrescriptionLabel: true, confidence: { drugName: 0.9, strength: 0.9, ndc: 0, dosageForm: 0.9 } };
const FLAGS = { pills: [{ x: 0.2, y: 0.2, print: "", answer: "matches" }] }, PHOTO = { pills: [{ x: 0.2, y: 0.2, ...SURE }] };
const GROUP = { pills: [], pileCount: 0, countConfidence: 0.9, somePillsMayBeHidden: false };
const READERS = [
  ["close-up", () => readPill(IMAGE), PILL, { odd: true, unclear: true }], ["whole photo", () => readPhoto(IMAGE), PHOTO, { lost: true }],
  ["question", () => readFlags(IMAGE, {}, { name: "Metformin", ndc: "" }), FLAGS, { lost: true }], ["pile", () => readPillGroup(IMAGE), GROUP, { lost: true }],
] as const;
/** None of these can be taken in, and each of them says something. */
const SAID: [string, unknown[]][] = [["words", [words("One is TEVA 5728")]], ["text for a tool answer", [tool("TEVA 5728")]], ["a list", [tool(["TEVA 5728"])]], ["other fields", [tool({ warning: "lisinopril" })]], ["a list sent as text", [tool({ pills: "[{\"print\":\"TEVA 5728\"}]" })]]];
const NOTHING: [string, unknown[]][] = [["no content", []], ["an empty tool answer", [tool({})]], ["blank words", [words(" ")]]];
beforeEach(() => { create.mockReset(); });

describe.each(READERS)("%s", (_, read, clean, held) => {
  it.each(SAID)("%s, then a clean answer: kept, and held", async (_, said) => { replies(said, [tool(clean)]); expect(await read()).toMatchObject(held); });
  it.each(SAID)("%s twice: an answer that is held, not a failure", async (_, said) => { replies(said, said); expect(await read()).toMatchObject(held); });
  it.each(SAID)("%s, then no more tries: still held", async (_, said) => { replies(said); create.mockRejectedValue(new Error("timed out")); expect(await read()).toMatchObject(held); });
  it.each(SAID)("%s, then today's readings used up: still held", async (_, said) => { replies(said); create.mockRejectedValue(new AiUnavailableError()); expect(await read()).toMatchObject(held); });
  it.each(NOTHING)("%s says nothing: a clean answer after it counts in full", async (_, said) => { replies(said, [tool(clean)]); const got = await read(); expect(got).not.toHaveProperty("odd"); expect(got).not.toHaveProperty("lost"); });
  it.each(NOTHING)("%s twice is a failed reading", async (_, said) => { replies(said, said); await expect(read()).rejects.toThrow("not valid after one retry"); });
  it("words, or a second answer, beside a clean one are heard", async () => {
    replies([words("Careful: lisinopril"), tool(clean)], [tool(clean), tool({ note: "or TEVA" })]);
    expect(await read()).toMatchObject(held); expect(await read()).toMatchObject(held); expect(create).toHaveBeenCalledTimes(2);
  });
  it.each(["max_tokens", "refusal"])("an answer that ended with %s is not the whole answer", async (stop_reason) => { create.mockResolvedValueOnce({ usage, stop_reason, content: [tool(clean)] }); expect(await read()).toMatchObject(held); });
  it("a clean answer is left alone", async () => { create.mockResolvedValueOnce({ usage, stop_reason: "tool_use", content: [tool(clean)] }); const got = await read(); expect(got).not.toHaveProperty("odd"); expect(got).not.toHaveProperty("lost"); });
});

it("the one extra look is asked only once, and what it said is kept", async () => {
  let asked = 0; replies([tool({ imprint: "TEVA 5728" })]);
  expect(await readPill(IMAGE, { beforeAttempt: async () => { if (++asked > 1) throw new Error("Only once"); } })).toMatchObject({ odd: true });
  expect(create).toHaveBeenCalledTimes(1);
});
it("a label that was first read in a way we can't take in is in doubt; never read, it is no label", async () => {
  replies([tool({ ...LABEL, drugName: ["Metformin", "Lisinopril"] })], [tool(LABEL)]); expect(await readLabel(IMAGE)).toMatchObject({ drugName: "Metformin", unclear: true });
  replies([tool({ drugName: 5 })], [tool({ drugName: 5 })]); await expect(readLabel(IMAGE)).rejects.toThrow();
  replies([tool(LABEL)]); expect(await readLabel(IMAGE)).not.toHaveProperty("unclear");
});
it("a close-up that only left a field out is no proof, and says nothing against the pill", () => {
  const { shape: _shape, ...without } = PILL; void _shape;
  for (const short of [without, { ...PILL, imprintConfidence: null }, { imprintSides: ["G", "12"] }]) { const got = parsePill(short); expect(got).toMatchObject({ unclear: true }); expect(got).not.toHaveProperty("odd"); }
  expect(parsePill({ ...without, imprintConfidence: "low" })).toMatchObject({ odd: true });
  expect(parsePill({ ...without, warning: "lisinopril" })).toMatchObject({ odd: true });
  expect(parsePill({ ...without, imprintSides: ["TEVA"] }).imprintSides).toEqual(["TEVA"]);
});
it("a note in brackets that doubts the print is a doubt, one about a drawing isn't", () => {
  for (const print of ["G 12 (maybe not)", "G 12 (unclear)", "G 12 (partly hidden)", "G 12 (not legible)", "G 12 (blue)", "G (faint) 12", "G 12 (half)", "G 12 (other)", "G 12 (Not Seen)", "G 12 (dark)", "G 12 (my guess: 72)", "G (12 not legible)", "G 12 (unclear, TEVA)"]) expect(isDoubtful(print), print).toBe(true);
  for (const print of ["G 12", "LASIX (logo)", "logo (rounded rectangle)", "(teva)", "G 12 (upside down)", "G (score line) 12"]) expect(isDoubtful(print), print).toBe(false);
});
it("a pill of a color and shape the medicine doesn't come in is remembered, also when some records have neither on file", () => {
  const { groups } = real as unknown as { groups: Record<string, { products: Product[] }> }, versions = groups["861004"].products;
  const seen = (colors: string[], shape: string) => ({ ...PILL, imprintSides: [], imprintConfidence: 0.2, colors, shape }) as unknown as PillReading;
  expect(versions.some((p) => !p.shapeCode)).toBe(true);
  for (const [colors, shape] of [[["blue"], "round"], [["blue"], ""], [["purple"], "hexagon"]] as const) expect(speaksAgainstAll(seen([...colors], shape), versions, "Metformin"), `${colors} ${shape}`).toBe(true);
  expect(speaksAgainstAll(seen(["white"], "oval"), versions, "Metformin")).toBe(false);
  expect(speaksAgainstAll(seen([], ""), versions, "Metformin")).toBe(false);
});
