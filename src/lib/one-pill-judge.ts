// What one photo of "Check one pill" says about the label, all by itself. The first side, the other side and the photo of a
// try whose answer never arrived are all judged by this one rule.
import type { CheckResult } from "./check-service";
import { runCheck } from "./check-service";
import { foldConfusables, recordPieces, tokenizeImprint } from "./match/imprint";
import type { LabelReading, PillReading } from "./verdict-engine";
import { IMPRINT_MIN_CONFIDENCE } from "./verdict-engine";

/** `red`: a print that isn't the label's. "doubt": something no other photo may hide. null: nothing against the pill. */
export type Judged = { red: CheckResult } | "doubt" | null;
export type Judge = (pill: PillReading) => Promise<Judged>;

/** "(x2)" is the reader counting pills, not a print. */
const TIMES = /[([]?\s*(?:\b[x×]\s*\d|\b\d\s*[x×](?![a-z0-9]))\s*[)\]]?/gi;
/** "G12G12" is "G12" on two pills. A single character twice ("11") can be a print of its own. */
const unrepeat = (token: string): string => /^(.{2,}?)\1+$/.exec(token)?.[1] ?? token;
/** The word is made of whole pieces of the record, each as often as it likes. */
const madeOf = (word: string, pieces: readonly string[]): boolean => !word || pieces.some((piece) => piece && word.startsWith(piece) && madeOf(word.slice(piece.length), pieces));
/** A part of one piece, or one that lies upside down: "1" or "ZI" beside a whole "12". "13" is neither. */
function partOf(word: string, pieces: readonly string[]): boolean {
  const seen = foldConfusables(word);
  return pieces.map(foldConfusables).some((piece) => piece.includes(seen) || [...piece].reverse().join("").includes(seen));
}

/** With more than one pill in the photo, or none that was clearly seen, all letters come as one reading. */
async function judgeTogether(label: LabelReading, pill: PillReading): Promise<Judged> {
  const one = { ...pill, imprintSides: pill.imprintSides.map((side) => side.replace(TIMES, " ")), pillVisible: true, multiplePills: false };
  const read = tokenizeImprint(one.imprintSides);
  if (!read.length) return null;
  const result = await runCheck(label, one);
  if (result.verdict !== "MISMATCH") return null;
  if ((await runCheck(label, { ...one, imprintSides: [...new Set(read.map(unrepeat))] })).verdict !== "MISMATCH") return null;
  const pieces = recordPieces(result.expected?.imprintRaw), all = read.join(" ");
  if (pieces.length && pieces.every((piece) => all.includes(piece))) {
    const over = read.filter((word) => !madeOf(word, pieces));
    if (over.every((word) => partOf(word, pieces))) return over.length ? "doubt" : null;
  }
  // Letters without a pill may be the label's own.
  return pill.pillVisible === false ? "doubt" : { red: result };
}

export async function judgeOnePhoto(label: LabelReading, pill: PillReading): Promise<Judged> {
  if (!tokenizeImprint(pill.imprintSides).length) return null;
  if (pill.multiplePills || pill.pillVisible === false) return judgeTogether(label, pill);
  const result = await runCheck(label, pill);
  if (result.verdict === "MISMATCH") return { red: result };
  // Half a print or a faint one is what the other side is asked for. A clear print on a pill that looks different is a doubt.
  return pill.imprintConfidence >= IMPRINT_MIN_CONFIDENCE && result.features.some((row) => row.result === "mismatch") ? "doubt" : null;
}
