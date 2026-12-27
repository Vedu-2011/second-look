import { connection } from "next/server";
import { proveOnePill } from "@/lib/bottle/green-gate";
import { runCheck, type CheckResult } from "@/lib/check-service";
import { friendlyFdaMessage } from "@/lib/fda/http";
import { isPositive, withoutMatch } from "@/lib/no-match";
import { allowRecordLookup } from "@/lib/rate-limit";
import { BodyError, boundedJson, crossSite } from "@/lib/request-guard";
import { visitorKey } from "@/lib/visitor";
import { firstProblem, verifyInputSchema, type VerifyInput } from "@/lib/verify-schema";
import { recordedLead } from "@/lib/recorded-lead";

/** The same proof a photographed pill needs. What somebody left out isn't proof, so we ask for it. */
function provenTyped(result: CheckResult, pill: VerifyInput["pill"]): CheckResult {
  if (isPositive(result) && !(pill.colors.length && pill.shape)) return withoutMatch(result, "The print fits, but that alone isn't enough. Add the pill's color and shape too, then check again.");
  return proveOnePill(result, [{ ...pill, pillVisible: true, multiplePills: false }]);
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

  try {
    const pill = parsed.data.pill;
    const result = await runCheck(parsed.data.label, { ...pill, guess: pill.guess ?? recordedLead(pill) });
    return Response.json(provenTyped(result, pill), { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return Response.json({ error: friendlyFdaMessage(err) }, { status: 502 });
  }
}
