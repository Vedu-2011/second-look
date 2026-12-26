// Some FDA records leave out letters that are really on the pill ("112" for a pill that says "PAD 112"). A red mark for
// that is unfair, but it is no proof either: the only thing this can do is turn a red into "can't tell".
import { displayImprint, hasExtraLettersOnly } from "@/lib/match/imprint";
import { runResolvedCheck, type CheckResult, type ResolvedLabelData } from "@/lib/check-service";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";
import { withoutNearlyMatches } from "./print-proof";

export function withoutUnfairRed(result: CheckResult, data?: ResolvedLabelData["data"]): CheckResult {
  // A red that names another FDA medicine for this print has its own proof and stays.
  if (result.verdict !== "MISMATCH" || result.identifiedAs) return result;
  const versions = [data?.labelProduct, ...(data?.sameDrugProducts ?? [])];
  const near = versions.find((p) => hasExtraLettersOnly(p?.imprintRaw, result.pill.imprintSides));
  if (!near) return result;
  return { ...result, verdict: "UNSURE", matchedProduct: null, highlight: undefined, reasons: [
    `The FDA lists ${displayImprint(near.imprintRaw)} for your medicine. This pill shows that and more letters, so we can't confirm it or rule it out. Ask your pharmacist.`, ...result.reasons,
  ] };
}

/** The same engine as a single pill, plus the rule above and the one in print-proof.ts. */
export async function checkBottlePill(label: LabelReading, pill: PillReading, resolved: ResolvedLabelData): Promise<CheckResult> {
  return withoutNearlyMatches(withoutUnfairRed(await runResolvedCheck(label, pill, resolved), resolved.data));
}
