import type { UnreadNow } from "./unread";
import type { CheckResult } from "@/lib/check-service";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";

/** Fractions of the EXIF-oriented original; independent of display size. */
export type NormalizedBox = { x: number; y: number; width: number; height: number };
/** Measured from the pill's silhouette (no AI). Lengths are working-image pixels; compare pills only within a photo. */
/**
 * Where the pill itself is, for drawing a ring ON it: center (fractions of the photo), long-axis angle (radians,
 * y down) and length/width as fractions of the photo's WIDTH (the overlay keeps the photo's aspect ratio).
 */
export type PillOutline = { cx: number; cy: number; angle: number; length: number; width: number };
export type PillFeatures = { length: number; width: number; aspect: number; area: number; relativeArea: number; lab: [number, number, number] };
/** Something we circle but don't read: pills touching each other, or a pill cut off at the photo's edge. */
export type BottleClump = {
  kind: "touching" | "cutoff"; box: NormalizedBox;
  /** Touching pills read together by the pile reader. Absent = never read (a dashed "Not read" circle). */
  pile?: BottlePile;
  /** Cutoff only: small and much darker than every pill, mostly outside the photo. Shown as a note, still never green. */
  minor?: boolean;
  /** Touching only: the region's area divided by a typical separate pill's area. */
  relativeArea?: number;
  /** A "touching" region about one pill in size that the single-pill reader read as ONE pill (it is that pill now). */
  readAsOne?: boolean;
  /** The app looked at this spot closely, every look came back, and none saw a pill in it: a packet or a thread, maybe (no-pill.ts). */
  noPill?: true;
};
/** What the pile reader saw in one touching region. `read` pills became numbered pills (fromPile). */
export type BottlePile = { read: number; count: number; countConfidence: number; mayBeHidden: boolean };
/** Every close-up answer about one pill, and how many never came back. Kept only while a check runs. */
export type Heard = { readings: PillReading[]; failed: number };
export type BottlePill = {
  number: number; box: NormalizedBox; result: CheckResult; appearanceWarning?: string;
  features?: PillFeatures;
  /** What green-gate.ts proves a match from. Never in a finished result. */
  heard?: Heard;
  /** The pill's own measured silhouette (separate pills only). Older results don't have it. */
  outline?: PillOutline;
  /** A "touching" region about one pill in size, read as one pill by the single-pill reader. */
  fromRegion?: boolean;
  /** It got a number, but every look the app took at it came back and none saw a pill (no-pill.ts). */
  noPill?: true;
  /** Pile pills: the group reader's box couldn't be trusted, so we don't draw a mark on a guessed spot. */
  boxGuessed?: boolean;
  /** Unlike the main group in this photo, e.g. "a different shape and size". */
  odd?: string;
  /** Some look at this pill saw a print, a color or a shape that isn't the label's medicine's, and the pill ended up unsure. */
  openPrint?: true;
  /** Its print was only ever seen in parts, in more than one photo. A pour can't settle that, "Check one pill" can. */
  halves?: true;
  /** Everything fits, but this photo shows only a part of the print. */
  partPrint?: true;
  /** Red because the AI picked this pill out of the photo, not because we read a print. */
  aiFlag?: true;
  /** Held at "can't tell" because the AI's answer and our reading speak against each other, or because two looks read another print. No later photo makes it fine. */
  softened?: true;
  /** Blank face up, label medicine has writing, and it looks like the imprint-confirmed pills. Not confirmed. */
  faceDown?: boolean;
  /** Re-read after "Flip and snap again". */
  reread?: boolean;
  /** History only: position matching cannot confirm the current pill. */
  carried?: boolean;
  /** Display provenance only; never current confirmation. */
  previousVerdict?: CheckResult["verdict"];
  consensus?: { confirmedNumbers: number[]; partialConsistent: boolean };
  /** Read by the pile reader from a crop of touching pills (no silhouette features). */
  fromPile?: boolean;
  /** Imprint confirmed; only its 2-D shape looked different (a tilted capsule). A note, not a warning. */
  shapeNote?: boolean;
  doubleRead?: { agreed: boolean; partial?: boolean; failed?: boolean; firstConfidence: number; secondConfidence: number; firstImprint: string[]; secondImprint: string[] };
};
export type BottleDecision = {
  /** FACE_DOWN: the only open question is pills with their writing face-down (calm, not a warning). */
  verdict: "MATCH" | "MISMATCH" | "WARNING" | "UNSURE" | "FACE_DOWN" | "LOOKS_RIGHT";
  title: string;
  instruction: string;
  matched: number;
  unreadable: number;
  flagged: number[];
  /** Pills we ask to flip where they are (never more than 3). */
  asks?: number[];
  /** What the next photo is for: flip circled pills, nudge clumps apart, or pour again. */
  next?: "flip" | "nudge" | "flip_and_nudge" | "pour_again";
};
/**
 * `red`: a pill there did not match. `question`: a print or a look there is unexplained; `pills` must all match to close it.
 * `unread`: a pill there was never confirmed; a photo with at least `pills` pills must come out fine to close it.
 * `held`: a pill there was held at "can't tell" against something that spoke for red; no later photo closes that, only a new check.
 */
export type EarlierPhoto = { red: boolean; question: boolean; unread?: true; held?: true; pills: number;
  /** How many pills nobody could read (unread.ts). A pill of which only a part was read is one of those when another pill of the same photo was read fully (earlier-photo.ts). */
  blank?: number;
  /** The same two counts without the things no look saw a pill in. Only there when that makes fewer unread ones: then the person may say that those were no pills. */
  without?: { blank: number; pills: number } };
/** What one look at a pill said, kept for as long as the bottle is checked (seen-looks.ts). */
export type SeenLook = Pick<PillReading, "imprintSides" | "imprintConfidence" | "colors" | "shape" | "guess" | "odd">;
export type BottleResult = {
  kind: "bottle";
  label: LabelReading;
  pills: BottlePill[];
  clumps?: BottleClump[];
  decision: BottleDecision;
  /** Present after "Flip and snap again": what was re-read and what was kept. */
  followUp?: { mode: "reread" | "fresh"; reread: number[]; reused: number; note: string };
  /** Highest pill number used so far in this check (follow-ups), so a removed pill's number is never given out again. */
  highestNumber?: number;
  /** Earlier photos of other pills from the same bottle (their result ids, oldest first). */
  photos?: string[];
  image: { width: number; height: number };
  checkedAt: string;
  elapsedMs: number;
  unresolvedRegions?: number;
  /** The whole-photo look read a print that is on no numbered pill and not on the label's medicine. Never green. */
  strayPrint?: true;
  /** What an earlier photo of this bottle left open; a later photo may not quietly undo it. */
  earlier?: EarlierPhoto;
  /** The person took a pill that nobody could read out of this bottle. */
  tookOut?: true;
  /** Every different look at a pill of this bottle so far, this photo's and those of the photos it follows. */
  looks?: SeenLook[];
  usage: { model: string; inputTokens: number; outputTokens: number; estimatedUsd: number | null }[];
};
export type BottleEvent =
  | { type: "coaching"; tips: string[] }
  | { type: "step"; step: 0 | 1 | 2 | 3; state: "working" | "done" | "failed" }
  | { type: "segmented"; boxes: NormalizedBox[]; image: { width: number; height: number } }
  | { type: "progress"; completed: number; total: number }
  | { type: "retake"; message: string; code: string }
  /** retryable: our side failed (not the photo): the browser retries the SAME photos once, then offers "Try again". */
  /** doubt: before it stopped, something was read that doesn't fit the label. The browser says so and sends it on. */
  | { type: "error"; message: string; retryable?: boolean; doubt?: true }
  /** After the answer: something seen on this bottle, in this photo or another, is still open. */
  | { type: "held" }
  /** Before the answer: pills of this bottle that nobody could read, and that nobody has spoken for. */
  | { type: "unread"; unread: UnreadNow }
  | { type: "result"; result: BottleResult; shareId: string; continuationToken?: string;
      /** The answer waits for another try of this check: the next photo still has to ask what that one saw. */
      waits?: true };
