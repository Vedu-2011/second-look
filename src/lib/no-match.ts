// Taking a green answer away from one pill, with every trace of it: the record it matched, its listings and its reasons.
import type { CheckResult } from "./check-service";

const POSITIVE: ReadonlySet<CheckResult["verdict"]> = new Set(["MATCH", "SAME_MEDICINE_DIFFERENT_MAKER"]);
export const isPositive = (result: CheckResult): boolean => POSITIVE.has(result.verdict);

export function withoutMatch(result: CheckResult, reason: string, imprintUnsure = false): CheckResult {
  return {
    ...result,
    verdict: "UNSURE",
    matchedProduct: null,
    matchingListings: null,
    features: imprintUnsure ? result.features.map((f) => (f.name === "Imprint" ? { ...f, result: "unsure" as const } : f)) : result.features,
    evidence: result.evidence.filter((e) => e.role !== "matched"),
    reasons: [reason, ...result.reasons.filter((r) => !/match/i.test(r))],
  };
}
