import { connection } from "next/server";
import { cleanPillReading } from "@/lib/ai/clean-pill";
import { proveOnePill } from "@/lib/bottle/green-gate";
import { bottleShelf, noteAnswer, onBottle, otherShelves, type BottleTry } from "@/lib/bottle/shared-notes";
import { runCheck, type CheckResult } from "@/lib/check-service";
import { friendlyFdaMessage } from "@/lib/fda/http";
import type { FlipTry } from "@/lib/flip-tries";
import { isPositive, withoutMatch } from "@/lib/no-match";
import { allowRecordLookup } from "@/lib/rate-limit";
import { BodyError, boundedJson, crossSite } from "@/lib/request-guard";
import { visitorKey } from "@/lib/visitor";
import { firstProblem, verifyInputSchema, type VerifyInput } from "@/lib/verify-schema";
import { recordedLead } from "@/lib/recorded-lead";
import type { PillReading } from "@/lib/verdict-engine";

/** A typed pill has no second photo to wait for. It only tells its bottle what was typed, and hears what the bottle's photos showed. */
const ALONE: FlipTry = { reads: async () => {}, settle: async (result) => result, asks: async () => null, lost: async () => {}, waits: () => false };
const readingOf = (pill: VerifyInput["pill"]) => cleanPillReading({ ...pill, pillVisible: true, multiplePills: false }) as PillReading;

/** The same proof a photographed pill needs. What somebody left out isn't proof, so we ask for it. */
function provenTyped(result: CheckResult, pill: VerifyInput["pill"]): CheckResult {
  if (isPositive(result) && !(pill.colors.length && pill.shape)) return withoutMatch(result, "The print fits, but that alone isn't enough. Add the pill's color and shape too, then check again.");
  // The form offers plain words only. Anything else ("not white") says something we would otherwise drop.
  return proveOnePill(result, [readingOf(pill)]);
}

// POST { label, pill } → full, FDA-backed result. Phase 2 sends what Claude read off the photos; /dev/check sends typed values.
export async function POST(request: Request) {
  await connection();
  const refused = crossSite(request);
  if (refused) return refused;
  let body: unknown;
  try {
    // Every field together is well under this.
    body = await boundedJson(request, 8_000);
  } catch (error) {
    if (error instanceof BodyError && error.status === 413) return Response.json({ error: "That is more than this form can hold. Please shorten it." }, { status: 413 });
    return Response.json({ error: "We couldn't read that request. Please send JSON." }, { status: 400 });
  }
  const parsed = verifyInputSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: firstProblem(parsed.error) }, { status: 400 });
  if (!(await allowRecordLookup(visitorKey(request)))) return Response.json({ error: "That's a lot of checks. Please wait a minute and try again." }, { status: 429, headers: { "cache-control": "no-store" } });

  let bottle: BottleTry | null = null;
  try {
    const { pill, sameBottles = [], bottleId = sameBottles[0], foundRed, unread, checkId } = parsed.data;
    if (bottleId) { bottle = await onBottle(bottleId, foundRed === true, Promise.resolve(ALONE), sameBottles, { said: unread, by: checkId }); await bottle.reads(readingOf(pill)); }
    const result = await runCheck(parsed.data.label, { ...pill, guess: pill.guess ?? recordedLead(pill) });
    const proven = provenTyped(result, pill);
    const answer = bottle ? await bottle.settle(proven) : proven;
    if (bottleId && !isPositive(answer)) await noteAnswer(bottleShelf(bottleId), otherShelves(bottleShelf(bottleId), sameBottles), answer.verdict === "MISMATCH" ? "red" : "unsure");
    const open = bottle?.unread();
    return Response.json({ ...answer, ...(!isPositive(answer) && bottle?.held() ? { held: true } : {}), ...(open?.mine || open?.others.length ? { unread: open } : {}) }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    await bottle?.lost();
    return Response.json({ error: friendlyFdaMessage(err) }, { status: 502 });
  }
}
