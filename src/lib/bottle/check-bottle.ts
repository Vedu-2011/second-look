import { captureCoaching } from "./coaching";
import { askForFlags, FLAG_READ_UNITS, flagLabel, printsHere, stillSoftened, withFlags, type FlagReader } from "./ai-flag";
import { agreeReadings, borderline, expectedFragment, MAX_EXTRA_READS, nearMissSide, secondReadImage, spacedImprint } from "./double-read";
import { mergePillViews } from "@/lib/pill-views";
import { isPositive, withoutMatch } from "@/lib/no-match";
import { normalizeToken } from "@/lib/match/imprint";
import { AiUnavailableError, DEFAULT_VISION_MODEL, type ImageInput, type ReadOptions } from "@/lib/ai/client";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import * as readers from "@/lib/ai/readers";
import { readLabel, readPill, readPillGroup } from "@/lib/ai/readers";
import { earlyExit } from "@/lib/check-input";
import { resolveLabelData, type CheckResult, type ResolvedLabelData } from "@/lib/check-service";
import { withLabelDoubt } from "@/lib/label-agreement";
import { IMPRINT_MIN_CONFIDENCE, type LabelReading, type PillReading } from "@/lib/verdict-engine";
import { annotatePills, appearanceWarning, decideBottle } from "./decide-bottle";
import { checkBottlePill } from "./extra-letters";
import { looksUnlike, productsIn, withLookDoubt, withPeerDoubt } from "./look-differs";
import { keepNumbers, planFollowUp } from "./match-positions";
import { oneRegionsToRead, pileCrop, pilePills, pillsInRegion, pilesToRead, PILE_READ_UNITS, readingOrder, type PilePill, type PileReader } from "./pile";
import { oddOnesOut } from "./lookalike";
import { emptyHanded, markNoPill } from "./no-pill";
import { everyReading, lookAtPhoto, pairPhotoReadings, PHOTO_READ_UNITS, placeReadings, readingsInside, readingsOutside, type PhotoReader } from "./photo-look";
import { againstMatched, looksIn, matchedIn } from "./seen-looks";
import { hearDoubts, type Hearing } from "./stopped";
import { hasStrayPrint, missedPill, strayReading, withStrayPrint } from "./stray-print";
import { leftOpen, standsIn, tooManyBottles, waitsForOther, withEarlierPhoto, withOtherPhotos } from "./earlier-photo";
import { holdsUnread } from "./unread";
import { hearing, hears, missingForBottle, nowAgainst, onlyOnProof, readsWholePrint, provePills, stillHeld, type BottleMissing, type Proof } from "./green-gate";
import { neighbourSupport } from "./neighbours";
import { withoutMakerOnlyMatches } from "./maker-mark";
import { disagrees, hasPrint, listed, needsSecondLook, settleThree, settleTwo, sureTogether, withUncertainPrint } from "./two-readings";
import { MAX_BOTTLE_PILLS, segmentBottle, SegmentationError, type SegmentedBottle } from "./segment";
import type { BottleClump, BottleEvent, BottlePill, BottleResult, EarlierPhoto, SeenLook } from "./types";

export class BottleQuotaError extends Error {}
/** A used-up limit or no AI at all ends the whole check; one failed reading only leaves that pill unread. */
const stops = (error: unknown) => error instanceof BottleQuotaError || error instanceof AiUnavailableError;
export const unreadablePill = (): PillReading => ({ imprintSides: [], imprintConfidence: 0, colors: [], colorConfidence: 0, shape: "unknown", shapeConfidence: 0, pillVisible: false });

/** At most five in-flight Sonnet readers. Each request has its own accounting callback. */
export async function mapFive<T, R>(items: readonly T[], work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  let cursor = 0;
  const out: R[] = new Array(items.length);
  let failed = false, failure: unknown;
  await Promise.all(Array.from({ length: Math.min(5, items.length) }, async () => {
    while (cursor < items.length && !failed) { const i = cursor++; try { out[i] = await work(items[i], i); } catch (error) { failed = true; failure = error; } }
  }));
  // Drain already-started requests before the API closes its stream; start none after quota failure.
  if (failed) throw failure;
  return out;
}

type Send = (event: BottleEvent) => void;
export type BottleDependencies = {
  readPill?: (image: ImageInput, options: ReadOptions) => Promise<PillReading>;
  /** Pile reader for touching pills (bottle mode only). */
  readPillGroup?: PileReader;
  /** The whole photo in one look: a second reading of every pill. If it fails, each pill stands on its close-up alone. */
  readPhoto?: PhotoReader;
  /** Which pills the AI says don't belong to the label's medicine. If it fails, the check goes on without it. */
  readFlags?: FlagReader;
  /** The label reader; the API passes a cached one so a retry of the same photos doesn't pay twice. */
  readLabel?: (image: ImageInput, options: ReadOptions) => Promise<LabelReading>;
  /** A label already read: by the server before the pills (phase 12), or a declared one in development smokes. Never a reading the browser sent. */
  label?: LabelReading;
  onUsage?: ReadOptions["onUsage"];
  prepared?: SegmentedBottle;
  checkAnyway?: boolean;
  /** Notes what this photo leaves open and what it saw, and returns the same of the other photos of the bottle. `versions`: every listed print of the label's medicine. `standsIn`: it may stand in for unread pills of other photos. */
  sameBottle?: (open: EarlierPhoto | null, versions: readonly string[], looks: readonly SeenLook[], pills: number, standsIn: boolean) => Promise<OtherPhotos>;
  /** Called once, the moment any answer doesn't fit the label's medicine, so a check that stops can't hide it. */
  onDoubt?: () => void;
  /** Called when a check stops with an error, with every look it still got. */
  onStopped?: (looks: readonly SeenLook[]) => void;
  /** What each pill and the bottle still lacked for a green answer, for measuring what each rule costs. */
  onProof?: (pills: readonly Proof[], bottle: readonly BottleMissing[]) => void;
};
/**
 * What the other photos of the bottle left open, every look they had, and whether one of them hasn't ended yet. `unread`: pills of
 * other photos nobody could read, still open. `needs`: the person says one is in this photo, but the photo shows fewer than this many
 * pills. `tookOut`: they said they took one out. `many`: more bottles count as this one than can be right.
 */
export type OtherPhotos = { open: EarlierPhoto[]; looks?: readonly SeenLook[]; running: boolean; unread?: readonly string[]; needs?: number; tookOut?: boolean; many?: boolean };
/** The finished answer, with what every other photo of the same bottle left open. */
async function withSameBottle(result: BottleResult, versions: readonly string[], sameBottle: BottleDependencies["sameBottle"]): Promise<BottleResult> {
  const others = await sameBottle?.(leftOpen(result, versions), versions, looksIn(result), result.pills.length, standsIn(result));
  if (!others) return result;
  const against = againstMatched(others.looks ?? [], matchedIn(result.pills), result.label.drugName), pills = result.pills.length;
  const { decision, earlier } = withOtherPhotos({ decision: against ? nowAgainst(result.decision) : result.decision, earlier: stillHeld(result.earlier, against, pills) }, others.open, pills);
  const ended = others.running ? waitsForOther(decision) : others.many ? tooManyBottles(decision) : decision;
  return { ...result, decision: others.unread?.length ? holdsUnread(ended, others.needs) : ended, ...(earlier ? { earlier } : {}), ...(others.tookOut ? { tookOut: true as const } : {}) };
}
export function runBottleCheck(
  labelImage: ImageInput,
  bottleImage: Buffer,
  reserveRemaining: (pillCount: number) => Promise<void>,
  send: Send = () => {},
  dependencies: BottleDependencies = {},
): Promise<BottleResult | null> {
  return hearDoubts(dependencies, (listening, hearing) => checkBottle(labelImage, bottleImage, reserveRemaining, send, listening, hearing));
}
async function checkBottle(labelImage: ImageInput, bottleImage: Buffer, reserveRemaining: (pillCount: number) => Promise<void>, send: Send, dependencies: BottleDependencies, heard: Hearing): Promise<BottleResult | null> {
  const started = performance.now();
  const usage: BottleResult["usage"] = [];
  const onUsage: ReadOptions["onUsage"] = (model, inputTokens, outputTokens) => {
    usage.push({ model, inputTokens, outputTokens, estimatedUsd: model === DEFAULT_VISION_MODEL ? (inputTokens * 2 + outputTokens * 10) / 1e6 : null });
    dependencies.onUsage?.(model, inputTokens, outputTokens);
  };
  // Segment BEFORE any pill AI; a rejected photo never reads a crop.
  send({ type: "step", step: 1, state: "working" });
  let segmented: SegmentedBottle;
  try { segmented = dependencies.prepared ?? await segmentBottle(bottleImage); } catch (error) {
    if (!(error instanceof SegmentationError)) throw error;
    send({ type: "step", step: 1, state: "failed" });
    send({ type: "retake", code: error.code, message: error.message });
    return null;
  }
  send({ type: "step", step: 1, state: "done" });
  send({ type: "segmented", boxes: segmented.boxes, image: segmented.image });
  const tips = captureCoaching(segmented);
  if (tips.length && !dependencies.checkAnyway) { send({ type: "coaching", tips }); return null; }
  send({ type: "step", step: 0, state: "working" });
  const label = dependencies.label ?? await (dependencies.readLabel ?? readLabel)(labelImage, { model: DEFAULT_VISION_MODEL, onUsage });
  const exit = earlyExit(label, { ...unreadablePill(), pillVisible: true });
  if (exit?.kind === "label") {
    send({ type: "step", step: 0, state: "failed" });
    send({ type: "retake", message: exit.message, code: exit.code });
    return null;
  }
  send({ type: "step", step: 0, state: "done" });
  // Initial quota was reserved by the API. Reserve all remaining units before ANY crop reads.
  const planned = plannedReads(segmented, segmented.crops.length, true, label);
  await reserveRemaining(planned);
  // Fetch expected records ONCE, and deduplicate simultaneous mismatch leads/DailyMed requests.
  const resolved = await resolveLabelData(label);
  heard.known(resolved, label.drugName);
  const budget = readingBudget(planned, reserveRemaining);
  const look = lookOnce(bottleImage, segmented, printsOf(resolved), dependencies, onUsage, label);
  const separate = await readAndCheck(label, segmented, segmented.crops.map((_, i) => i), new Map(), resolved, send, dependencies, onUsage, budget, look);
  const closer: Closer = new Map(), regions = await readOneRegions(label, segmented, separate.length, resolved, dependencies, onUsage, budget, look, closer);
  const piled = await readPiles(bottleImage, label, regions.segmented, separate.length + regions.pills.length, resolved, dependencies, onUsage, budget, look, closer);
  const settled = annotatePills(withoutMakerOnlyMatches([...separate, ...regions.pills, ...piled.pills]));
  const flagged = await flagsOn(withPeerDoubt(settled, await looksAt(look)), look, segmented.image, printsOf(resolved));
  const stray = piled.stray || flagged.loose || await sawStray(look, piled.clumps, printsOf(resolved), flagged.pills);
  const asked = await look.asked(), marked = markNoPill(flagged.pills, piled.clumps, asked, closer, segmented.image), clumps = marked.clumps;
  const { pills, proofs } = provePills(marked.pills, asked, segmented.image), spoke = heard.against(flagged.pills) || proofs.some((p) => p.against);
  const missing = missingForBottle({ ...asked, proofs, clumps, stray, unresolved: 0, labelDoubt: Boolean(resolved.labelConflict), against: spoke });
  dependencies.onProof?.(proofs, missing);
  const decision = onlyOnProof(withLabelDoubt(withStrayPrint(decideBottle(pills, clumps), stray), resolved.labelConflict), missing), earlier = stillHeld(null, spoke, pills.length);
  return withSameBottle({ kind: "bottle", label, pills, clumps, decision, ...(earlier ? { earlier } : {}), looks: heard.looks(), ...(stray ? { strayPrint: true as const } : {}), image: segmented.image, checkedAt: new Date().toISOString(), elapsedMs: Math.round(performance.now() - started), usage }, printsOf(resolved), dependencies.sameBottle);
}

/**
 * What a check may ask for before the extra looks, in single-pill reads. A pile and the whole-photo look are bigger
 * answers and count as several. The look is only taken, and only counted, when it has a pill to be a second reading of.
 */
function plannedReads(segmented: SegmentedBottle, singles: number, wholePhoto: boolean, label: LabelReading): number {
  const regions = wholePhoto ? oneRegionsToRead(segmented.clumps, singles).length : 0, piles = wholePhoto ? pilesToRead(segmented.clumps).length : 0;
  return singles + regions + PILE_READ_UNITS * piles + (singles + regions ? wholePhotoUnits(label) : 0);
}

/** The look at the whole photo and, when the label names a medicine, the question about it. */
const wholePhotoUnits = (label: LabelReading): number => PHOTO_READ_UNITS + (flagLabel(label) ? FLAG_READ_UNITS : 0);

type ReadingBudget = { planned: number; extras: number; reserve: (total: number) => Promise<void> };
function readingBudget(planned: number, reserve: (n: number) => Promise<void>): ReadingBudget {
  let queue = Promise.resolve();
  return { planned, extras: 0, reserve(total) { const next = queue.then(() => reserve(total)); queue = next; return next; } };
}

/** The whole-photo reading of each separate pill and of each touching region, by position. Null where it has none. */
type Look = Promise<{ pills: (PillReading | null)[]; regions: (PillReading | null)[]; inRegion: PillReading[][]; outside: PillReading[]; loose: PillReading[]; extra: PillReading[]; count: number; stray: boolean }>;
/** The look starts the first time a reading needs it, and there is never a second one in a check. */
type Looker = { started: boolean; take: () => Look; asked: () => Promise<Asked> };
type Asked = { flags: AiFlags | null; look: AiPhotoReading | null };
function lookOnce(photo: Buffer, segmented: SegmentedBottle, versions: readonly string[], dependencies: BottleDependencies, onUsage: ReadOptions["onUsage"], label: LabelReading): Looker {
  let taken: { look: Look; asked: Promise<Asked> } | undefined;
  const start = () => (taken ??= startLook(photo, segmented, versions, dependencies, onUsage, label));
  return { get started() { return taken !== undefined; }, take: () => start().look, asked: () => (taken ? taken.asked : Promise.resolve({ flags: null, look: null })) };
}
/** Both questions about the whole photo go out together, so the second one adds no waiting of its own. */
function startLook(photo: Buffer, segmented: SegmentedBottle, versions: readonly string[], dependencies: BottleDependencies, onUsage: ReadOptions["onUsage"], label: LabelReading): { look: Look; asked: Promise<Asked> } {
  const reader: PhotoReader = (image, options) => (dependencies.readPhoto ?? readers.readPhoto)(image, options), about = flagLabel(label);
  const flagReader: FlagReader = (image, options, asked) => (dependencies.readFlags ?? readers.readFlags)(image, options, asked);
  const touching = segmented.clumps.filter((c) => c.kind === "touching").map((c) => c.box);
  const raw = lookAtPhoto(photo, reader, onUsage), flags = about ? askForFlags(photo, about, flagReader, onUsage) : Promise.resolve(null);
  const look = raw.then((look) => {
    const boxes = [...segmented.boxes, ...touching], found = pairPhotoReadings(look, boxes, segmented.image), next = found.slice(segmented.boxes.length);
    const placed = placeReadings(look, boxes, segmented.image).flatMap((at) => (at === null ? [] : [at])), seen = everyReading(look);
    return { pills: found.slice(0, segmented.boxes.length), regions: segmented.clumps.map((c) => (c.kind === "touching" ? next.shift() ?? null : null)),
      inRegion: readingsInside(look, segmented.clumps.map((c) => c.box), boxes, segmented.image),
      outside: readingsOutside(look, boxes, segmented.clumps.filter((c) => c.kind === "cutoff").map((c) => c.box), segmented.image),
      loose: placed.length ? [] : seen, extra: seen.filter((_, i) => !placed.includes(i)), count: seen.length, stray: hasStrayPrint(look, new Set(placed), versions) };
  });
  return { look, asked: Promise.all([flags, raw]).then(([flags, look]) => ({ flags, look })) };
}
/** The AI's flags, checked against the FDA record. Never asked just for a pile, like the look itself. */
const flagsOn = async (pills: readonly BottlePill[], look: Looker, image: { width: number; height: number }, versions: readonly string[], earlierRed?: ReadonlySet<number>) =>
  withFlags(pills, { ...await look.asked(), image }, versions, earlierRed);
/** The look's reading of each separate pill, or none when no look was taken. */
const looksAt = async (look: Looker): Promise<(PillReading | null)[]> => (look.started ? (await look.take()).pills : []);
/**
 * The look saw a pill that no number answers for: a foreign print on no pill, any pill where none was found, more pills
 * than have a number, or a foreign print, color or shape in a touching region or in a look that doesn't line up at all.
 */
async function sawStray(look: Looker, clumps: readonly BottleClump[], versions: readonly string[], pills: readonly BottlePill[]): Promise<boolean> {
  if (!look.started) return false;
  const { stray, regions, inRegion, outside, loose, extra, count } = await look.take(), products = productsIn(pills);
  if (stray || outside.some((r) => missedPill(r, versions, products))) return true;
  // On no numbered pill, and not the print of the pills we matched here: another maker's print is no reason to let it go.
  if (extra.some((r) => hasPrint(r) && !listed(r, printsHere(pills, versions)))) return true;
  // More pills than numbers. In a look that lines up, an extra look at the label's own print can be let go; else nobody knows which one is extra.
  if (count > pills.length && clumps.every((c) => c.readAsOne || c.pile) && (loose.length || extra.some((r) => missedPill(r, versions, products)))) return true;
  if ([...loose, ...inRegion.flat()].some((r) => looksUnlike(r, products))) return true;
  return clumps.some((c, i) => { const reading = regions[i]; return !c.readAsOne && Boolean(reading) && strayReading(reading!, versions); });
}
/**
 * Marks a pill that stayed unsure although one of the looks at it read a print that is on no version of the label's medicine.
 * One look can slip. When two looks did, a later clean photo can't settle it either: that takes a new check.
 */
function withOpenPrint(pill: BottlePill, looks: readonly (PillReading | null | undefined)[], evidence: DoubleRead | undefined, versions: readonly string[], before = false): BottlePill {
  if (pill.result.verdict !== "UNSURE") return pill;
  const isForeign = (imprintSides: string[] | undefined): boolean => { const r: PillReading = { ...unreadablePill(), pillVisible: true, imprintSides: imprintSides ?? [] }; return hasPrint(r) && !listed(r, versions); };
  // The evidence repeats the looks it was made from, so each reading counts once.
  const own = new Set([...looks.map((r) => r?.imprintSides), evidence?.firstImprint, evidence?.secondImprint]), foreign = [...own].filter(isForeign).length;
  const either = foreign > 0 || [pill.doubleRead?.firstImprint, pill.doubleRead?.secondImprint].some(isForeign);
  const twice = foreign > 1 || (isForeign(pill.doubleRead?.firstImprint) && isForeign(pill.doubleRead?.secondImprint));
  return before || either ? { ...pill, openPrint: true, ...(twice ? { softened: true as const } : {}) } : pill;
}
/** Every FDA print of the labelled medicine, all makers. */
const printsOf = (resolved: ResolvedLabelData): string[] => [resolved.data?.labelProduct, ...(resolved.data?.sameDrugProducts ?? [])].flatMap((p) => (p?.imprintRaw ? [p.imprintRaw] : []));

const HALVES = "This photo shows only part of the print, and we can't be sure this is the same pill as in your earlier photo. Check it by itself under “Check one pill”.";
const FLAG_STANDS = "In an earlier photo the AI picked this pill out as another medicine. That still stands, so show it to your pharmacist.";
/** Reads only the crops in `read`; every other pill keeps the reading it had in the first photo. */
async function readAndCheck(label: LabelReading, segmented: SegmentedBottle, read: number[], reused: Map<number, BottlePill>, resolved: ResolvedLabelData, send: Send, dependencies: BottleDependencies, onUsage: ReadOptions["onUsage"], budget: ReadingBudget, look: Looker, followUp = false, prior = new Map<number, BottlePill>()) {
  send({ type: "step", step: 2, state: "working" });
  let completed = 0;
  send({ type: "progress", completed, total: read.length });
  const heard = new Map(read.map((i) => [i, hears()])), readerOf = (i: number) => hearing(dependencies.readPill ?? readPill, heard.get(i) ?? hears()), seen = read.length ? look.take() : null;
  const closeUps = await mapFive(read, async (i): Promise<PillReading> => {
    let reading: PillReading;
    try { reading = await readerOf(i)({ mediaType: "image/png", base64: segmented.crops[i].toString("base64") }, { model: DEFAULT_VISION_MODEL, onUsage, turns: "quarters" }); }
    catch (error) { if (stops(error)) throw error; reading = unreadablePill(); } // A failed reader abstains; never turns a partial bottle green.
    send({ type: "progress", completed: ++completed, total: read.length });
    return reading;
  });
  const fromPhoto = (await seen)?.pills ?? [];
  // Extra readings are few, so the pills that look unlike the rest get them first.
  const odd = oddOnesOut(segmented.features)?.odd, first = read.map((_, n) => n).sort((a, b) => Number(odd?.has(read[b]) ?? false) - Number(odd?.has(read[a]) ?? false));
  const settled = new Map(await mapFive(first, async (n): Promise<[number, OneSettled]> => [n, await settle(closeUps[n], fromPhoto[read[n]] ?? null, segmented.crops[read[n]], readerOf(read[n]), budget, resolved, onUsage, odd?.has(read[n]) ?? false)]));
  const supported = neighbourSupport(read.map((i, n) => ({ ...settled.get(n)!, features: segmented.features[i], photo: fromPhoto[i] ?? null })), printsOf(resolved));
  const looks = new Map(read.map((i, n) => [i, { all: [closeUps[n], fromPhoto[i]], evidence: settled.get(n)?.evidence }])), versions = printsOf(resolved);
  const readings = new Map(read.map((i, n) => [i, supported[n].reading])), notes = new Map(read.map((i, n) => [i, supported[n]]));
  send({ type: "step", step: 2, state: "done" });
  send({ type: "step", step: 3, state: "working" });
  const pills = await mapFive(segmented.boxes, async (box, i): Promise<BottlePill> => {
    const kept = reused.get(i), reading = readings.get(i), before = prior.get(i);
    const combined = reading && before && followUp ? mergePillViews([before.result.pill, reading]) : reading;
    let result = kept && !reading ? { ...kept.result, verdict: "UNSURE" as const, matchedProduct: null, identifiedAs: null,
      reasons: ["Earlier photo only. Position cannot confirm the pill in this photo; a new green result requires reading it again."] }
      : await checkBottlePill(label, combined ?? unreadablePill(), resolved);
    // Two photos together can turn a pill red, never green: a pill in a pour may have changed places with another one that looks
    // the same, and then the two halves of a print come from two pills. So this photo has to prove the pill by itself.
    let halves = Boolean(kept?.halves);
    if (reading && combined && combined !== reading && isPositive(result)) {
      const names = (r: CheckResult, of: PillReading): boolean => isPositive(r) && readsWholePrint(r.matchedProduct?.imprintRaw ?? "", of.imprintSides), joined = names(result, combined);
      result = await checkBottlePill(label, reading, resolved);
      halves = result.verdict !== "MISMATCH" && joined && !names(result, reading);
      if (halves) result = withoutMatch(result, HALVES);
    } else if (before?.halves && result.verdict === "UNSURE") halves = true;
    // One doubtful look among the close-ups is remembered with the pill, whichever of them its print came from.
    const doubts = heard.get(i)?.readings ?? [];
    if (doubts.some((r) => r.unclear)) result = { ...result, pill: { ...result.pill, unclear: true, ...(doubts.some((r) => r.odd) ? { odd: true as const } : {}) } };
    // A reverse view cannot erase an already confident mismatch (including an unreadable/conflicting reverse).
    if (before?.result.verdict === "MISMATCH" && result.verdict !== "MISMATCH") result = { ...result, verdict: "MISMATCH", identifiedAs: null, reasons: [before.aiFlag ? FLAG_STANDS : "The first view already showed an imprint that does not match your label. That mismatch still stands.", ...result.reasons] };
    const pill: BottlePill = { number: i + 1, box, result, ...(halves ? { halves: true as const } : {}), ...(heard.has(i) ? { heard: heard.get(i)! } : {}), ...(before?.aiFlag && result.verdict === "MISMATCH" && !result.identifiedAs ? { aiFlag: true as const } : {}), features: segmented.features[i], ...(segmented.outlines?.[i] ? { outline: segmented.outlines[i] } : {}), ...(reading && followUp ? { reread: true } : {}), ...(kept && !reading ? { carried: true, previousVerdict: kept.previousVerdict ?? kept.result.verdict } : {}) };
    const checked = withDoubleRead(pill, notes.get(i)?.evidence, notes.get(i)?.note);
    // A mismatch carried from the first photo stands; only a fresh reading gets the near-miss second opinion.
    const final = reading && before?.result.verdict !== "MISMATCH" ? await confirmNearMiss(checked, async () => segmented.crops[i], readerOf(i), budget, onUsage) : checked;
    return withOpenPrint(reading ? withLookDoubt(final, fromPhoto[i]) : final, looks.get(i)?.all ?? [fromPhoto[i]], looks.get(i)?.evidence, versions, Boolean(kept?.openPrint ?? before?.openPrint));
  });
  send({ type: "step", step: 3, state: "done" });
  return annotatePills(pills);
}

type DoubleRead = NonNullable<BottlePill["doubleRead"]>;
/** Below this no reading is clear enough for a third one to be worth asking for. */
const WORTH_ANOTHER_LOOK = 0.5;
type OneSettled = { reading: PillReading; evidence?: DoubleRead; note?: string };
/**
 * The close-up and the whole photo, put together. When they leave it open, one more close-up reading decides (within the
 * extra-read cap). With no photo reading this is exactly the older rule: a borderline close-up is read twice.
 */
async function settle(close: PillReading, photo: PillReading | null, crop: Buffer, reader: NonNullable<BottleDependencies["readPill"]>, budget: ReadingBudget, resolved: ResolvedLabelData, onUsage: ReadOptions["onUsage"], odd = false): Promise<OneSettled> {
  const versions = printsOf(resolved), onePill = close.pillVisible !== false && !close.multiplePills;
  // A sure look at a print one slip from the label is still one look: red needs a second sure one that says the same.
  const nearMiss = onePill && close.imprintConfidence >= IMPRINT_MIN_CONFIDENCE && needsSecondLook(close, versions);
  if (nearMiss && !hasPrint(photo)) return confirmPrint(close, crop, reader, budget, versions, onUsage, odd);
  // A blank close-up, and a poor look at a print the label doesn't have: too little to ask again, too much to call the pill fine.
  if (hasPrint(photo) && !hasPrint(close) && photo.imprintConfidence < WORTH_ANOTHER_LOOK && !listed(photo, versions)) return withUncertainPrint(close, photo);
  if (!hasPrint(photo) || (!hasPrint(close) && photo.imprintConfidence < WORTH_ANOTHER_LOOK)) {
    const second = await secondRead(close, crop, reader, budget, resolved, onUsage);
    return second ?? { reading: close };
  }
  if (!hasPrint(close)) {
    // Only the whole photo shows a print. Read the close-up again; until a close-up shows it too, nothing is settled.
    const third = onePill ? await readAgain(crop, reader, budget, onUsage) : null;
    // A print beside "several pills" or "no pill" is still something that was read, and it can speak against this pill.
    const beside = third && third !== "failed" ? { ...third, pillVisible: true, multiplePills: false } : null;
    if (third !== "failed" && hasPrint(third)) return settleThree(close, photo, third, versions, odd);
    if (beside && hasPrint(beside) && !listed(beside, versions)) return withUncertainPrint(close, beside);
    return listed(photo, versions) ? { reading: close } : withUncertainPrint(close, photo);
  }
  const two = settleTwo(close, photo, versions, odd);
  if (two) return two;
  const against = disagrees(close, photo, versions);
  if (!against && !nearMiss && close.imprintConfidence >= IMPRINT_MIN_CONFIDENCE) return { reading: close };
  if (Math.max(close.imprintConfidence, photo.imprintConfidence) < WORTH_ANOTHER_LOOK) return withUncertainPrint(close, photo);
  const third = await readAgain(crop, reader, budget, onUsage);
  return third && third !== "failed" ? settleThree(close, photo, third, versions, odd) : withUncertainPrint(close, photo, third === "failed");
}
/** The photo shows no print, so the enlarged close-up is the only second look a near miss can get. */
async function confirmPrint(close: PillReading, crop: Buffer, reader: NonNullable<BottleDependencies["readPill"]>, budget: ReadingBudget, versions: readonly string[], onUsage: ReadOptions["onUsage"], odd: boolean): Promise<OneSettled> {
  const again = await readAgain(crop, reader, budget, onUsage);
  if (!again || again === "failed") return withUncertainPrint(close, unreadablePill(), again === "failed");
  return settleTwo(close, again, versions, odd) ?? withUncertainPrint(close, again);
}
/** An independent reading of the same close-up, enlarged. One attempt only. */
async function enlargedRead(crop: Buffer, reader: NonNullable<BottleDependencies["readPill"]>, onUsage: ReadOptions["onUsage"]): Promise<PillReading> {
  let attempt = 0;
  const transformed = await secondReadImage(crop);
  return reader({ mediaType: "image/png", base64: transformed.toString("base64") }, { model: DEFAULT_VISION_MODEL, onUsage, maxRetries: 0, turns: "between", beforeAttempt: async () => { if (++attempt > 1) throw new Error("One independent second read only"); } });
}
/** A third reading, when the close-up and the whole photo leave a print open. Null when the extra looks are used up. */
async function readAgain(crop: Buffer, reader: NonNullable<BottleDependencies["readPill"]>, budget: ReadingBudget, onUsage: ReadOptions["onUsage"]): Promise<PillReading | "failed" | null> {
  if (budget.extras >= MAX_EXTRA_READS) return null;
  budget.extras++;
  await budget.reserve(budget.planned + budget.extras);
  try { return await enlargedRead(crop, reader, onUsage); }
  catch (error) { if (stops(error)) throw error; return "failed"; }
}
/** One independent second reading of a borderline crop (2x upscale), within the per-request extra-read cap. */
async function secondRead(reading: PillReading, crop: Buffer, reader: NonNullable<BottleDependencies["readPill"]>, budget: ReadingBudget, resolved: ResolvedLabelData, onUsage: ReadOptions["onUsage"]): Promise<{ reading: PillReading; evidence: DoubleRead } | null> {
  if (!borderline(reading) || budget.extras >= MAX_EXTRA_READS) return null;
  budget.extras++;
  await budget.reserve(budget.planned + budget.extras);
  try {
    const second = await enlargedRead(crop, reader, onUsage);
    const agreed = agreeReadings(reading, second), versions = printsOf(resolved);
    // Two poor looks at half a print, or at one character, are the same evidence here as in settleTwo: not enough.
    if (agreed.evidence.agreed && listed(reading, versions) && !sureTogether(reading, second, versions, false)) return { reading: { ...agreed.reading, imprintConfidence: reading.imprintConfidence }, evidence: { ...agreed.evidence, partial: true } };
    if (agreed.evidence.agreed && expectedFragment(reading, resolved.data?.labelProduct)) { agreed.reading.imprintConfidence = reading.imprintConfidence; agreed.evidence.partial = true; }
    return agreed;
  } catch (error) {
    if (stops(error)) throw error;
    // A refused or failed second read never confirms: capped below the engine's bar, and said plainly.
    return { reading: { ...reading, imprintConfidence: Math.min(reading.imprintConfidence, .69) }, evidence: { agreed: false, failed: true, firstConfidence: reading.imprintConfidence, secondConfidence: 0, firstImprint: reading.imprintSides, secondImprint: [] } };
  }
}
function withDoubleRead(pill: BottlePill, doubleRead?: DoubleRead, note?: string): BottlePill {
  if (doubleRead) {
    pill.doubleRead = doubleRead;
    pill.result = { ...pill.result, reasons: [...pill.result.reasons, note ? note : doubleRead.failed ? "We tried to read it a second time but couldn't, so this pill isn't confirmed." : doubleRead.partial ? "Read twice, same expected fragment; this is not a complete imprint confirmation." : doubleRead.agreed ? "Read twice, same normalized imprint. The independent readings agreed." : "The independent second reading did not agree clearly enough; the imprint remains uncertain."] };
  }
  pill.appearanceWarning = appearanceWarning(pill);
  return pill;
}

/**
 * Phase 11d: a MISMATCH whose print is one character off the label's own imprint (TB 200 for IB 200) is most likely a
 * misread. It stays red only if an independent second read (2x upscale of the pill's own crop) says the same thing.
 * A second read that says the label imprint, says something else, fails, or can't run (extra-read budget used up)
 * makes it UNSURE: never MATCH from this path. Prints clearly different from the label (93, TYLENOL 500) are untouched.
 * A near-miss print that is already UNSURE (low or borderline confidence) gets the same "might say" line, no extra read.
 */
async function confirmNearMiss(pill: BottlePill, crop: () => Promise<Buffer>, reader: NonNullable<BottleDependencies["readPill"]>, budget: ReadingBudget, onUsage: ReadOptions["onUsage"]): Promise<BottlePill> {
  const { result } = pill, expectedRaw = result.expected?.imprintRaw;
  const side = nearMissSide(result.pill, expectedRaw);
  // A red pill whose borderline reread already agreed has had its second opinion.
  if (!side || !expectedRaw || !["MISMATCH", "UNSURE"].includes(result.verdict) || (result.verdict === "MISMATCH" && pill.doubleRead?.agreed)) return pill;
  const might = `This might say ${spacedImprint(expectedRaw)}, but we couldn't read it clearly. Check it with your pharmacist.`;
  // Already unsure (e.g. a borderline read whose reread disagreed or failed): just say what it might be. No extra read.
  if (result.verdict === "UNSURE") return { ...pill, result: { ...result, reasons: [might, ...result.reasons] } };
  const first = { firstConfidence: result.pill.imprintConfidence, firstImprint: result.pill.imprintSides };
  const unsure = (why: string, doubleRead?: DoubleRead): BottlePill => ({ ...pill, ...(doubleRead ? { doubleRead } : {}),
    result: { ...result, verdict: "UNSURE", identifiedAs: null, matchedProduct: null, reasons: [might, ...result.reasons, why] } });
  if (budget.extras >= MAX_EXTRA_READS) return unsure("We couldn't double-check this print, so it isn't marked as wrong.");
  budget.extras++;
  await budget.reserve(budget.planned + budget.extras);
  let second: PillReading;
  try { second = await enlargedRead(await crop(), reader, onUsage); }
  catch (error) {
    if (stops(error)) throw error;
    return unsure("We tried to read it a second time but couldn't, so it isn't marked as wrong.", { agreed: false, failed: true, ...first, secondConfidence: 0, secondImprint: [] });
  }
  const evidence = { ...first, secondConfidence: second.imprintConfidence, secondImprint: second.imprintSides };
  if (second.imprintConfidence >= .5 && second.imprintSides.some((s) => normalizeToken(s) === normalizeToken(side)))
    return { ...pill, doubleRead: { agreed: true, ...evidence }, result: { ...result, reasons: [...result.reasons, `Read twice: both reads say ${side}.`] } };
  return unsure(`A second read said ${second.imprintSides.join(" / ") || "nothing clear"}.`, { agreed: false, ...evidence });
}

/** The regions a closer look was taken at, and whether each look there came back and saw no pill. */
type Closer = Map<number, boolean>;
const lookedAt = (closer: Closer, region: number, empty: boolean): void => void closer.set(region, empty && closer.get(region) !== false);

/**
 * A "touching" region about one pill in size (0.5–1.3 typical pills) is read with the single-pill reader,
 * 1 unit, like any separate pill (borderline double-read and the near-miss rule included). If the reader says it sees
 * several pills or no pill, or the read fails, the region stays "Not read". Returns the photo with those regions
 * marked as read and their boxes taken, so the pile reader skips them. `closer` hears of every region looked at, and whether that look saw no pill.
 */
async function readOneRegions(label: LabelReading, segmented: SegmentedBottle, firstNumber: number, resolved: ResolvedLabelData, dependencies: BottleDependencies, onUsage: ReadOptions["onUsage"], budget: ReadingBudget, look: Looker, closer: Closer): Promise<{ pills: BottlePill[]; segmented: SegmentedBottle }> {
  const clumps = segmented.clumps.map((c) => ({ ...c }));
  const toRead = oneRegionsToRead(clumps, firstNumber), seen = toRead.length ? look.take() : null;
  const read = await mapFive(toRead, async (i) => {
    const crop = segmented.clumpCrops?.[i], heard = hears(), reader = hearing(dependencies.readPill ?? readPill, heard);
    if (!crop) return null;
    try {
      const reading = await reader({ mediaType: "image/png", base64: crop.toString("base64") }, { model: DEFAULT_VISION_MODEL, onUsage });
      if (reading.multiplePills || reading.pillVisible === false) return null; // Really touching pills, or nothing: stays "Not read".
      const photo = await seen, there = photo?.inRegion[i].length ?? 0;
      // The look at the whole photo sees several pills here, or no single pill shows how big one is: not one pill.
      if (there > 1 || (!segmented.boxes.length && there !== 1)) return null;
      return { i, crop, heard, reader, photo: photo?.regions[i], looks: [reading, photo?.regions[i]], ...await settle(reading, photo?.regions[i] ?? null, crop, reader, budget, resolved, onUsage) };
    } catch (error) { if (stops(error)) throw error; return null; }
    finally { lookedAt(closer, i, emptyHanded(heard)); }
  });
  const pills: BottlePill[] = [];
  for (const r of read) {
    if (!r) continue;
    const result = await checkBottlePill(label, r.reading, resolved), outline = segmented.clumpOutlines?.[r.i], features = segmented.clumpFeatures?.[r.i];
    const pill = withDoubleRead({ number: firstNumber + pills.length + 1, box: clumps[r.i].box, result, heard: r.heard, fromRegion: true, ...(features ? { features } : {}), ...(outline ? { outline } : {}) }, r.evidence, r.note);
    pills.push(withOpenPrint(withLookDoubt(await confirmNearMiss(pill, async () => r.crop, r.reader, budget, onUsage), r.photo), r.looks, r.evidence, printsOf(resolved)));
    clumps[r.i] = { ...clumps[r.i], readAsOne: true };
  }
  return { pills, segmented: { ...segmented, clumps, boxes: [...segmented.boxes, ...pills.map((p) => p.box)] } };
}

/**
 * Reads up to MAX_PILES touching regions with the pile reader and checks every pill it reports with the same engine.
 * A failed pile read leaves that region "Not read". Pile pills are numbered after the separate pills.
 * `stray`: the pile reader read a print the label doesn't have, and no numbered pill carries that reading.
 */
async function readPiles(photo: Buffer, label: LabelReading, segmented: SegmentedBottle, firstNumber: number, resolved: ResolvedLabelData, dependencies: BottleDependencies, onUsage: ReadOptions["onUsage"], budget: ReadingBudget, look: Looker, closer: Closer): Promise<{ pills: BottlePill[]; clumps: BottleClump[]; stray: boolean }> {
  const clumps = segmented.clumps.map((c) => ({ ...c })), order = pilesToRead(clumps);
  if (!order.length) return { pills: [], clumps, stray: false };
  const reader = dependencies.readPillGroup ?? readPillGroup;
  const groups = await Promise.all(order.map(async (i) => {
    try { return await reader(await pileCrop(photo, clumps[i].box), { model: DEFAULT_VISION_MODEL, onUsage }); }
    catch (error) { if (stops(error)) throw error; return null; } // That region stays "Not read".
  }));
  // The look is never started just for a pile. If it was taken anyway, the pills it saw there count too.
  const inRegion = look.started ? (await look.take()).inRegion : [];
  const taken = [...segmented.boxes], found: PilePill[] = [], unnumbered: PillReading[] = [];
  order.forEach((i, k) => {
    const group = groups[k];
    lookedAt(closer, i, Boolean(group) && !group!.lost && !group!.pills.length && !group!.pileCount && !group!.somePillsMayBeHidden);
    if (!group) return;
    const mapped = pilePills(group, i, clumps[i].box, taken);
    // Never more than the 20-pill bottle limit in all; a pile cut short counts as not fully read (UNSURE).
    const pills = mapped.pills.slice(0, Math.max(0, MAX_BOTTLE_PILLS - firstNumber - found.length));
    unnumbered.push(...mapped.dropped, ...mapped.pills.slice(pills.length).map((p) => p.reading));
    // A pile read that found no new pill leaves the region "Not read".
    if (!pills.length) return;
    clumps[i] = { ...clumps[i], pile: { ...mapped.pile, read: pills.length, count: Math.max(mapped.pile.count, pillsInRegion(clumps[i], inRegion[i]?.length ?? 0)) } };
    taken.push(...pills.map((p) => p.box)); found.push(...pills);
  });
  found.sort(readingOrder);
  const single = dependencies.readPill ?? readPill, versions = printsOf(resolved);
  const pills = await mapFive(found, async (p, k): Promise<BottlePill> => {
    let reading = p.reading, doubleRead: DoubleRead | undefined;
    if (!p.partlyHidden) {
      const second = await secondRead(reading, Buffer.from((await pileCrop(photo, p.box)).base64, "base64"), single, budget, resolved, onUsage);
      if (second) { reading = second.reading; doubleRead = second.evidence; }
    }
    const result = await checkBottlePill(label, reading, resolved);
    const pill = withDoubleRead({ number: firstNumber + k + 1, box: p.box, result, fromPile: true, ...(p.guessed ? { boxGuessed: true } : {}) }, doubleRead);
    return withOpenPrint(await confirmNearMiss(pill, async () => Buffer.from((await pileCrop(photo, p.box)).base64, "base64"), single, budget, onUsage), [p.reading], doubleRead, versions);
  });
  return { pills, clumps, stray: unnumbered.some((r) => strayReading(r, versions)) };
}

const listNumbers = (n: readonly number[]) => n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : String(n[0]);
/**
 * "Flip and snap again": the same spread, with the circled pills flipped in place. Re-reads only those pills (and
 * any that were touching and are now apart); every other pill keeps its first reading. The label is the one
 * already read. If the pills can't be matched by position, checks every pill again and says so.
 */
export function runBottleFollowUp(
  previous: BottleResult,
  bottleImage: Buffer,
  reserveRemaining: (pillCount: number) => Promise<void>,
  send: Send = () => {},
  dependencies: BottleDependencies = {},
): Promise<BottleResult | null> {
  return hearDoubts(dependencies, (listening, hearing) => followUp(previous, bottleImage, reserveRemaining, send, listening, hearing), looksIn(previous));
}
async function followUp(previous: BottleResult, bottleImage: Buffer, reserveRemaining: (pillCount: number) => Promise<void>, send: Send, dependencies: BottleDependencies, heard: Hearing): Promise<BottleResult | null> {
  const started = performance.now();
  const usage: BottleResult["usage"] = [];
  const onUsage: ReadOptions["onUsage"] = (model, inputTokens, outputTokens) => {
    usage.push({ model, inputTokens, outputTokens, estimatedUsd: model === DEFAULT_VISION_MODEL ? (inputTokens * 2 + outputTokens * 10) / 1e6 : null });
    dependencies.onUsage?.(model, inputTokens, outputTokens);
  };
  send({ type: "step", step: 0, state: "done" });
  send({ type: "step", step: 1, state: "working" });
  let segmented: SegmentedBottle;
  try { segmented = dependencies.prepared ?? await segmentBottle(bottleImage); } catch (error) {
    if (!(error instanceof SegmentationError)) throw error;
    send({ type: "step", step: 1, state: "failed" });
    send({ type: "retake", code: error.code, message: error.message });
    return null;
  }
  send({ type: "step", step: 1, state: "done" });
  send({ type: "segmented", boxes: segmented.boxes, image: segmented.image });
  const tips = captureCoaching(segmented);
  if (tips.length && !dependencies.checkAnyway) { send({ type: "coaching", tips }); return null; }
  const plan = planFollowUp(previous, segmented);
  const read = plan.mode === "fresh" ? segmented.crops.map((_, i) => i) : plan.reread;
  // A fresh full check reads piles too; a targeted re-read leaves touching pills circled (never green).
  const planned = plannedReads(segmented, read.length, plan.mode === "fresh", previous.label);
  await reserveRemaining(planned);
  const budget = readingBudget(planned, reserveRemaining);
  const resolved = await resolveLabelData(previous.label);
  heard.known(resolved, previous.label.drugName);
  const look = lookOnce(bottleImage, segmented, printsOf(resolved), dependencies, onUsage, previous.label);
  let pills = await readAndCheck(previous.label, segmented, read, plan.mode === "fresh" ? new Map() : plan.reused, resolved, send, dependencies, onUsage, budget, look, plan.mode === "reread", plan.mode === "reread" ? plan.prior : new Map());
  let clumps = segmented.clumps, piledStray = false;
  const closer: Closer = new Map();
  if (plan.mode === "fresh") {
    const regions = await readOneRegions(previous.label, segmented, pills.length, resolved, dependencies, onUsage, budget, look, closer);
    const piled = await readPiles(bottleImage, previous.label, regions.segmented, pills.length + regions.pills.length, resolved, dependencies, onUsage, budget, look, closer);
    pills = annotatePills([...pills, ...regions.pills, ...piled.pills]); clumps = piled.clumps; piledStray = piled.stray;
  }
  const unresolvedRegions = plan.mode === "reread" ? plan.unresolvedRegions : (previous.unresolvedRegions ?? 0) + (previous.clumps?.filter(c => !c.readAsOne).length ?? 0);
  // Geometry is enough to guide a flip, never to certify a new green bottle. Read all carried pills before green.
  const carriedIndices = pills.flatMap((p, i) => p.carried ? [i] : []);
  if (carriedIndices.length && !unresolvedRegions && !clumps.some(c => !c.readAsOne) && pills.filter(p => !p.carried).every(p => p.halves || isPositive(p.result))) {
    budget.planned += carriedIndices.length + (look.started ? 0 : wholePhotoUnits(previous.label));
    await budget.reserve(budget.planned + budget.extras);
    const kept = new Map(pills.flatMap((p, i) => p.carried ? [] : [[i, p] as [number, BottlePill]]));
    // A pill that was red in an earlier photo stays red: a second photo of it can show less, never undo what was read.
    const wasRed = new Map(plan.mode === "reread" ? [...plan.reused].flatMap(([i, p]) => ([p.result.verdict, p.previousVerdict].includes("MISMATCH") ? [[i, { ...p, result: { ...p.result, verdict: "MISMATCH" as const } }] as [number, BottlePill]] : [])) : []);
    const verified = await readAndCheck(previous.label, segmented, carriedIndices, new Map(), resolved, send, dependencies, onUsage, budget, look, false, wasRed);
    pills = annotatePills(verified.map((p, i) => kept.get(i) ?? { ...p, reread: true, ...(p.result.verdict === "UNSURE" && plan.mode === "reread" && plan.reused.get(i)?.halves ? { halves: true as const } : {}) }));
    read.push(...carriedIndices);
  }
  // A pill that was red in an earlier photo keeps that: no later look softens it.
  const earlierRed = new Set(plan.mode === "reread" ? [...plan.prior, ...plan.reused].flatMap(([i, p]) => ([p.result.verdict, p.previousVerdict].includes("MISMATCH") ? [i] : [])) : []);
  pills = withPeerDoubt(annotatePills(withoutMakerOnlyMatches(pills)), await looksAt(look));
  const flagged = await flagsOn(pills, look, segmented.image, printsOf(resolved), earlierRed);
  pills = stillSoftened(flagged.pills, new Set(plan.mode === "reread" ? [...plan.prior, ...plan.reused].flatMap(([i, p]) => (p.softened ? [i] : [])) : []));
  // Pills found again keep their first-photo numbers; the list reads in number order.
  const numbering = keepNumbers(previous, { image: segmented.image, boxes: pills.map((p) => p.box) });
  const stray = piledStray || flagged.loose || await sawStray(look, clumps, printsOf(resolved), pills);
  const spokeNow = heard.against(pills), asked = await look.asked();
  ({ pills, clumps } = markNoPill(pills, clumps, asked, closer, segmented.image));
  const proven = provePills(pills.map((p, i) => ({ ...p, number: numbering.numbers[i] })).sort((a, b) => a.number - b.number), asked, segmented.image);
  pills = proven.pills;
  const spoke = spokeNow || proven.proofs.some((p) => p.against);
  const missing = missingForBottle({ ...asked, proofs: proven.proofs, clumps, stray, unresolved: unresolvedRegions, labelDoubt: Boolean(resolved.labelConflict), against: spoke });
  dependencies.onProof?.(proven.proofs, missing);
  const reread = [...new Set(read)].map((i) => numbering.numbers[i]).sort((a, b) => a - b), reused = segmented.boxes.length - reread.length;
  const note = plan.mode === "fresh" ? `${plan.reason}${numbering.renumbered ? " We numbered the pills again." : ""}`
    : !reread.length ? `No new readings were made. All ${reused} earlier readings remain unconfirmed in this photo.`
    : `We read ${reread.length === 1 ? "pill" : "pills"} ${listNumbers(reread)} again and kept the other ${reused} ${reused === 1 ? "reading" : "readings"} as unconfirmed history from your first photo.`;
  const decision: BottleResult["decision"] = unresolvedRegions && decideBottle(pills, clumps).verdict !== "MISMATCH" ? { ...decideBottle(pills, clumps), verdict: "UNSURE", title: "A circled region from an earlier photo is still unaccounted for.", instruction: "We can't finish this check from here. Put every pill in view, none touching, and press “Start over with a new photo”.", asks: [], next: undefined } : decideBottle(pills, clumps);
  const settled = withEarlierPhoto(onlyOnProof(withStrayPrint(decision, stray), missing), leftOpen(previous, printsOf(resolved)), pills.length), earlier = stillHeld(settled.earlier, spoke, pills.length);
  return withSameBottle({ kind: "bottle", label: previous.label, pills, clumps: clumps, decision: withLabelDoubt(settled.decision, resolved.labelConflict), ...(earlier ? { earlier } : {}), looks: heard.looks(), unresolvedRegions, ...(stray ? { strayPrint: true as const } : {}), highestNumber: numbering.highest, ...(previous.photos ? { photos: previous.photos } : {}), image: segmented.image, checkedAt: new Date().toISOString(), elapsedMs: Math.round(performance.now() - started), usage, followUp: { mode: plan.mode, reread, reused, note } }, printsOf(resolved), dependencies.sameBottle);
}
