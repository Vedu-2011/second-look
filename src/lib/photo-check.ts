import { readLabel, readPill } from "@/lib/ai/readers";
import type { ImageInput } from "@/lib/ai/client";
import { explain } from "@/lib/ai/explain";
import { earlyExit, type CheckEvent } from "@/lib/check-input";
import { runCheck } from "@/lib/check-service";
import type { CheckResult } from "./check-service";
import type { FlipTry } from "./flip-tries";
import { isPositive, withoutMatch } from "./no-match";
import { judgeOnePhoto, type Judge } from "./one-pill-judge";
import { proveOnePill } from "./bottle/green-gate";
import { flipReason, mergePillViews } from "./pill-views";

export type PhotoCheckDependencies = Partial<{ readLabel: typeof readLabel; readPill: typeof readPill; explain: typeof explain }>;

/** A label we ask for again says nothing about any photo. */
const notByThisLabel: Judge = async () => "later";

/** Shared by uploaded checks and the real-photo sample recorder. AI reads; runCheck decides. */
export async function runPhotoCheck(
  labelImage: ImageInput,
  pillImage: ImageInput,
  send: (event: CheckEvent) => void = () => {},
  askFlip = false,
  deps: PhotoCheckDependencies = {},
  /** The other tries at this check (flip-tries.ts): heard before this one says anything. */
  attempt?: Pick<FlipTry, "reads" | "settle" | "asks">,
) {
  const started = performance.now();
  send({ type: "step", step: 0, state: "working" });
  send({ type: "step", step: 1, state: "working" });
  // What the pill's photo showed is noted the moment it is read: the label, the FDA or the connection may still fail.
  const [labelRead, pillRead] = await Promise.allSettled([
    (deps.readLabel ?? readLabel)(labelImage),
    (deps.readPill ?? readPill)(pillImage).then(async (read) => { await attempt?.reads(read); return read; }),
  ]);
  if (labelRead.status === "rejected") throw labelRead.reason;
  if (pillRead.status === "rejected") throw pillRead.reason;
  const label = labelRead.value, pill = pillRead.value, judge: Judge = (read) => judgeOnePhoto(label, read);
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
    // The photo is asked for again, but a print that isn't the label's was already read on it: that is an answer.
    const judged = exit.kind === "pill" ? await judge(pill) : null, wrong = judged && typeof judged === "object" ? judged.red : null;
    const red = wrong ? await (attempt?.settle(wrong, judge) ?? wrong) : await attempt?.asks(exit.kind === "label" ? notByThisLabel : judge);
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
    const red = await attempt?.asks(judge);
    return red ? say(red) : { ok: false as const, flip: result, reason };
  }
  return say(await (attempt?.settle(result, judge) ?? result));
}

export async function finishPhotoCheck(
  previous: CheckResult,
  otherImage: ImageInput | null,
  send: (event: CheckEvent) => void = () => {},
  deps: PhotoCheckDependencies = {},
  /** Weighs this answer against the other tries at the same first photo (flip-tries.ts), before anything is said about it. */
  attempt?: Pick<FlipTry, "reads" | "settle">,
) {
  const judge: Judge = (read) => judgeOnePhoto(previous.label, read);
  let result = proveOnePill(previous, [previous.pill]);
  if (otherImage) {
    send({ type: "step", step: 1, state: "working" });
    const other = await (deps.readPill ?? readPill)(otherImage);
    await attempt?.reads(other);
    const pill = mergePillViews([previous.pill, other]);
    send({ type: "reading", kind: "pill", value: pill });
    send({ type: "step", step: 1, state: "done" });
    send({ type: "step", step: 2, state: "working" });
    const both = proveOnePill(await runCheck(previous.label, pill), [previous.pill, other]);
    // Each photo also speaks for itself: a clear wrong print isn't softened by an unclear one, and a red stays red.
    const judged = await judge(other);
    result = both.verdict === "MISMATCH" ? both : previous.verdict === "MISMATCH" ? previous
      : judged === "doubt" ? (isPositive(both) ? withoutMatch(both, "The photo of the other side left a doubt, so we can't be sure of this pill.") : both) : judged && typeof judged === "object" ? judged.red : both;
    send({ type: "step", step: 2, state: "done" });
  }
  result = await (attempt?.settle(result, judge) ?? result);
  send({ type: "step", step: 3, state: "working" });
  return {
    ok: true as const,
    result,
    explanation: await (deps.explain ?? explain)(result),
    timings: result.timings,
  };
}
