// What an earlier photo of the same bottle left open. A second photo can show less than the first (a pill lands blank side
// up, or outside the picture), so it may never quietly undo a red or an open question. A red stays red until a new check.
// A pill nobody could read isn't forgotten either: a later photo must show at least as many pills before it can be fine.
// An open question closes only when every pill, and at least as many as before, shows the label's own print.
// A pill held at "can't tell" by the AI's answer never closes: that takes a new check.
// This can only ever take a green answer away.
import type { PillReading } from "@/lib/verdict-engine";
import { isConfirmed } from "./decide-bottle";
import { hasPrint, listed } from "./two-readings";
import type { BottleDecision, BottlePill, BottleResult, EarlierPhoto } from "./types";

const GREEN: ReadonlySet<BottleDecision["verdict"]> = new Set(["MATCH", "LOOKS_RIGHT"]);

const wasRed = (p: BottlePill): boolean => p.result.verdict === "MISMATCH" || p.previousVerdict === "MISMATCH";
/** Somebody read a print on this pill that is on no version of the label's medicine, and nothing settled it. */
function hasOpenPrint(pill: BottlePill, versions: readonly string[]): boolean {
  if (pill.result.verdict !== "UNSURE") return false;
  if (pill.openPrint) return true;
  const prints = [pill.result.pill.imprintSides, pill.doubleRead?.firstImprint, pill.doubleRead?.secondImprint].flatMap((sides) => (sides ? [sides] : []));
  return prints.some((imprintSides) => {
    const reading: PillReading = { ...pill.result.pill, imprintSides, pillVisible: true, multiplePills: false };
    return hasPrint(reading) && !listed(reading, versions);
  });
}

export function leftOpen(previous: BottleResult, versions: readonly string[]): EarlierPhoto | null {
  const { earlier, pills, decision, strayPrint } = previous;
  const red = earlier?.red === true || decision.verdict === "MISMATCH" || pills.some(wasRed);
  const question = earlier?.question === true || strayPrint === true || decision.verdict === "WARNING" || pills.some((p) => hasOpenPrint(p, versions));
  const unread = earlier?.unread === true || pills.some((p) => !isConfirmed(p));
  const held = earlier?.held === true || pills.some((p) => p.softened);
  return red || question || unread || held ? { red, question, ...(unread ? { unread: true as const } : {}), ...(held ? { held: true as const } : {}), pills: Math.max(earlier?.pills ?? 0, pills.length + (strayPrint ? 1 : 0)) } : null;
}

/** The new photo's answer, with what the earlier one left open. `earlier` is null once nothing is open any more. */
export function withEarlierPhoto(decision: BottleDecision, earlier: EarlierPhoto | null, pills: number): { decision: BottleDecision; earlier: EarlierPhoto | null } {
  if (!earlier) return { decision, earlier };
  if (earlier.red) {
    return { earlier, decision: decision.verdict === "MISMATCH" ? decision : { ...decision, verdict: "MISMATCH", title: "A pill in your earlier photo doesn't match your label.",
      instruction: "This photo can't undo that. Don't take any pills from this bottle; call your pharmacy.", asks: [], next: undefined } };
  }
  const settles = earlier.question ? decision.verdict === "MATCH" : GREEN.has(decision.verdict);
  if (settles && !earlier.held && pills >= earlier.pills) return { decision, earlier: null };
  if (!GREEN.has(decision.verdict)) return { decision, earlier };
  if (!earlier.question && !earlier.held) return { earlier, decision: { ...decision, verdict: "UNSURE", title: "Your earlier photo had more pills.",
    instruction: `We couldn't read every pill there, and this photo shows fewer. Put all ${earlier.pills} back in view, spread them out, and snap again.`, asks: [], next: "pour_again" } };
  return { earlier, decision: { ...decision, verdict: "UNSURE", title: "Something in your earlier photo is still open.",
    instruction: "A pill there had a print or a look that isn't your label's medicine, and this photo doesn't settle it. Show the pills to your pharmacist, or start a new check.", asks: [], next: undefined } };
}
