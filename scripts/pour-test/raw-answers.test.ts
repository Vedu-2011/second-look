// With the app's real reader and made-up answers in place of the network.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readPill } from "../../src/lib/ai/readers";
import { listenToAnswers } from "./raw-answers";

const image = { mediaType: "image/jpeg" as const, base64: "aGk=" };
const good = { imprintSides: ["A 10"], imprintConfidence: 0.9, colors: ["white"], colorConfidence: 0.9, shape: "round", shapeConfidence: 0.9, form: "tablet", pillVisible: true, multiplePills: false };
const reply = (content: object[], status = 200) => new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "tool_use", content, usage: { input_tokens: 1, output_tokens: 1 } }), { status, headers: { "content-type": "application/json", "request-id": "secret-header" } });
const tool = (input: unknown) => ({ type: "tool_use", id: "t", name: "read_pill", input });
let file = "", replies: (() => Response | Promise<Response>)[] = [], raw: ReturnType<typeof listenToAnswers>;
beforeEach(() => {
  file = path.join(mkdtempSync(path.join(tmpdir(), "raw-")), "failed-answers", "p1.jsonl"); replies = [];
  vi.stubEnv("ANTHROPIC_API_KEY", "made-up-key"); vi.stubGlobal("fetch", vi.fn(async () => replies.shift()!()));
  raw = listenToAnswers();
});
afterEach(() => { raw.stop(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const read = (to = file) => raw.during(to, "pill", () => readPill(image, { deadline: Date.now() + 60_000 }));
const lines = () => readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));

test("a clean first answer is kept, and not marked as failed", async () => {
  replies = [() => reply([tool(good)])];
  expect((await read()).imprintSides).toEqual(["A 10"]); expect(lines()).toHaveLength(1); expect(lines()[0].failed).toBeUndefined();
});
test("an answer that was thrown away is kept word for word, with the one that followed", async () => {
  replies = [() => reply([tool("very pink")]), () => reply([tool(good)])];
  await read();
  const [line] = lines(); expect(line).toMatchObject({ call: "pill", failed: true }); expect(line.answers).toHaveLength(2);
  expect(JSON.parse(line.answers[0].body).content[0].input).toBe("very pink");
  expect(readFileSync(file, "utf8")).not.toMatch(/made-up-key|secret-header/);
});
test("a half-broken answer the reader still took in can be looked up", async () => {
  replies = [() => reply([tool({ ...good, colors: "very pink" })]), () => reply([tool(good)])];
  await read(); expect(readFileSync(file, "utf8")).toContain("very pink");
});
test("words beside the reading, and a call that failed twice", async () => {
  replies = [() => reply([{ type: "text", text: "One pill looks different." }, tool(good)])]; await read();
  replies = [() => { throw new Error("dropped"); }, () => reply([{ type: "text", text: "I can't read this." }])]; await read().catch(() => {});
  const [words, failed] = lines(); expect([words.failed, failed.failed]).toEqual([true, true]); expect(words.answers[0].body).toContain("One pill looks different.");
  expect(failed.answers).toHaveLength(2); expect(failed.answers[0].noAnswer).toBeTruthy(); expect(failed.answers[1].body).toContain("I can't read this.");
});
test("calls at the same time each keep their own, and an answer the caller can't use is kept too", async () => {
  const other = path.join(path.dirname(file), "p2.jsonl");
  replies = [() => reply([tool({ ...good, imprintSides: ["ONE"] })]), () => reply([tool({ ...good, imprintSides: ["TWO"] })])];
  const [a, b] = await Promise.all([read(), read(other)]);
  for (const [at, one] of [[file, a], [other, b]] as const) { const text = readFileSync(at, "utf8"); expect(text.trim().split("\n")).toHaveLength(1); expect(text).toContain(one.imprintSides[0]); }
  replies = [() => reply([tool({ answer: 7 })])];
  await raw.during(other, "plain", async () => (await fetch("http://x")).json(), () => false);
  expect(JSON.parse(readFileSync(other, "utf8").trim().split("\n")[1])).toMatchObject({ call: "plain", failed: true });
});
