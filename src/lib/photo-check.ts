import { readLabel, readPill } from "@/lib/ai/readers";
import type { ImageInput } from "@/lib/ai/client";
import { explain } from "@/lib/ai/explain";
import { earlyExit, type CheckEvent } from "@/lib/check-input";
import { runCheck } from "@/lib/check-service";
import type { CheckResult } from "./check-service";
import type { FlipTry } from "./flip-tries";
import { tokenizeImprint } from "./match/imprint";
import type { LabelReading, PillReading } from "./verdict-engine";
import { proveOnePill } from "./bottle/green-gate";
import { flipReason, mergePillViews } from "./pill-views";

export type PhotoCheckDependencies = Partial<{ readLabel: typeof readLabel; readPill: typeof readPill; explain: typeof explain }>;

/**
 * The photo is asked for again, but a print was already read on it. With two pills in one photo the letters of both come as
 * one reading, so each is looked up once more without its repeats, and only then does it speak against the label.
 */
async function wrongPrint(label: LabelReading, pill: PillReading): Promise<CheckResult | null> {
  const once = [...new Set(tokenizeImprint(pill.imprintSides))];
  if (!once.length) return null;
  const one = { ...pill, pillVisible: true, multiplePills: false }, result = await runCheck(label, one);
  return result.verdict === "MISMATCH" && (await runCheck(label, { ...one, imprintSides: once })).verdict === "MISMATCH" ? result : null;
}

/** Shared by uploaded checks and the real-photo sample recorder. AI reads; runCheck decides. */
export async function runPhotoCheck(
  labelImage: ImageInput,
  pillImage: ImageInput,
  send: (event: CheckEvent) => void = () => {},
  askFlip = false,
  deps: PhotoCheckDependencies = {},
  /** The other tries at this check (flip-tries.ts): heard before this one says anything. */
  attempt?: Pick<FlipTry, "settle" | "asks">,
) {
  const started = performance.now();
  send({ type: "step", step: 0, state: "working" });
  send({ type: "step", step: 1, state: "working" });
  const [label, pill] = await Promise.all([
    (deps.readLabel ?? readLabel)(labelImage),
    (deps.readPill ?? readPill)(pillImage),
  ]);
  send({ type: "reading", kind: "label", value: label });
  send({ type: "reading", kind: "pill", value: pill });
  send({ type: "step", step: 0, state: "done" });
  send({ type: "step", step: 1, state: "done" });
  const exit = earlyExit(label, pill);
  const say = async (result: CheckResult) => {
    send({ type: "step", step: 3, state: "working" });
    const explanation = await (deps.explain ?? explain)(result);
    return {
      ok: true as const,
      result,
      explanation,
      timings: { ...result.timings, ai: Math.round(performance.now() - started) },
    };
  };
  if (exit && !(askFlip && exit.code === "imprint_down")) {
    const wrong = exit.kind === "pill" ? await wrongPrint(label, pill) : null;
    // More than one pill, and one of them is not the label's: that is an answer. Letters without a pill may be the label itself, so those are only a doubt.
    const red = wrong && exit.code === "multiple_pills" ? await (attempt?.settle(wrong) ?? wrong) : await attempt?.asks(Boolean(wrong));
    if (red) {
      send({ type: "step", step: 2, state: "done" });
      return say(red);
    }
    send({
      type: "step",
      step: exit.kind === "label" ? 0 : 1,
      state: "failed",
    });
    send({ type: "early_exit", ...exit });
    return { ok: false as const, exit };
  }
  send({ type: "step", step: 2, state: "working" });
  const result = proveOnePill(await runCheck(label, pill), [pill]);
  send({ type: "step", step: 2, state: "done" });
  // A side that already shows another print is told at once. The other side couldn't undo it, and a photo that fails would hide it.
  const reason = askFlip && result.verdict !== "MISMATCH" ? flipReason(pill, result.expected) : null;
  if (reason) {
    const red = await attempt?.asks();
    return red ? say(red) : { ok: false as const, flip: result, reason };
  }
  return say(await (attempt?.settle(result) ?? result));
}

export async function finishPhotoCheck(
  previous: CheckResult,
  otherImage: ImageInput | null,
  send: (event: CheckEvent) => void = () => {},
  deps: PhotoCheckDependencies = {},
  /** Weighs this answer against the other tries at the same first photo (flip-tries.ts), before anything is said about it. */
  settle: (result: CheckResult) => Promise<CheckResult> = async (result) => result,
) {
  let result = proveOnePill(previous, [previous.pill]);
  if (otherImage) {
    send({ type: "step", step: 1, state: "working" });
    const other = await (deps.readPill ?? readPill)(otherImage);
    const pill = mergePillViews([previous.pill, other]);
    send({ type: "reading", kind: "pill", value: pill });
    send({ type: "step", step: 1, state: "done" });
    send({ type: "step", step: 2, state: "working" });
    const both = proveOnePill(await runCheck(previous.label, pill), [previous.pill, other]);
    // A red stays red: the other side of the pill can't undo what the first photo showed.
    result = previous.verdict === "MISMATCH" && both.verdict !== "MISMATCH" ? previous : both;
    send({ type: "step", step: 2, state: "done" });
  }
  result = await settle(result);
  send({ type: "step", step: 3, state: "working" });
  return {
    ok: true as const,
    result,
    explanation: await (deps.explain ?? explain)(result),
    timings: result.timings,
  };
}
