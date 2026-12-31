// The whole-photo look: one reader sees every pill at once. Here we only turn its answer into "a second reading of
// pill 4", by position. It is never told the label's medicine, and nothing in this file decides a verdict.
import sharp from "sharp";
import { AiUnavailableError, DEFAULT_VISION_MODEL, type ImageInput, type ReadOptions } from "@/lib/ai/client";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { PillReading } from "@/lib/verdict-engine";
import type { NormalizedBox } from "./types";

export type PhotoReader = (image: ImageInput, options: ReadOptions) => Promise<AiPhotoReading>;
/** The longest side the reader can use. A bigger photo would only be shrunk again on its way in. */
const MAX_PHOTO_EDGE = 2576;
/** The second look may never hold up a check: past this it is dropped, and the check goes on without it. */
const PHOTO_LOOK_MS = 60_000;
/** What one look counts for against the limits, in single-pill reads: the same as a pile, the other big answer. */
export const PHOTO_READ_UNITS = 5;
/** A reading belongs to a pill only if its point is this close to the pill's middle, in half-lengths of the pill's box. */
const NEAR = 0.8;

export async function photoImage(photo: Buffer): Promise<ImageInput> {
  const jpeg = await sharp(photo).rotate().resize({ width: MAX_PHOTO_EDGE, height: MAX_PHOTO_EDGE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  return { mediaType: "image/jpeg", base64: jpeg.toString("base64") };
}

/**
 * A look that failed may have been billed all the same. As an answer with no pills in it, it can be kept like any other,
 * so a retry of the check does not ask (and pay) again. A used-up limit still fails: that one never reached the reader.
 */
export const keepFailedLook = <A extends { pills: unknown[] }>(reader: (image: ImageInput, options: ReadOptions) => Promise<A>) => async (image: ImageInput, options: ReadOptions): Promise<A | { pills: [] }> => {
  try { return await reader(image, options); }
  catch (error) { if (error instanceof AiUnavailableError) throw error; return { pills: [] }; }
};

/** Null when the look failed for any reason: every pill then stands on its own crop reading, as before. */
export async function lookAtPhoto(photo: Buffer, reader: PhotoReader, onUsage: ReadOptions["onUsage"]): Promise<AiPhotoReading | null> {
  try {
    return await reader(await photoImage(photo), { model: DEFAULT_VISION_MODEL, onUsage, maxRetries: 0, deadline: Date.now() + PHOTO_LOOK_MS });
  } catch { return null; }
}

type Size = { width: number; height: number };
type Pair = { reading: number; box: number; far: number };
/** Some looks stretch the whole photo top to bottom. These are the stretches we try, the plain one first. */
const STRETCHES = [1, ...Array.from({ length: 81 }, (_, i) => 0.65 + i / 100)];
/** Another stretch must place the pills this much better in all (in half-lengths) before it beats the plain one. */
const CLEARLY_BETTER = 0.5;
/** A look is used only when most pills have a point this close. Otherwise its points can't be trusted at all. */
const CLOSE = 0.4, MOST = 0.75;

/** One reading per pill and one pill per reading, nearest pairs first. */
function nearestPairs(look: Points, boxes: readonly NormalizedBox[], image: Size, stretch: number): Pair[] {
  const all = look.pills.flatMap((p, reading) => boxes.map((b, box): Pair => ({ reading, box,
    far: Math.hypot((p.x - b.x - b.width / 2) * image.width, (p.y * stretch - b.y - b.height / 2) * image.height) / (Math.max(b.width * image.width, b.height * image.height) / 2) })));
  return all.filter((p) => p.far <= NEAR).sort((a, b) => a.far - b.far).reduce<Pair[]>((kept, p) => (kept.some((k) => k.reading === p.reading || k.box === p.box) ? kept : [...kept, p]), []);
}

/**
 * Photo reading → the pill it is about. A pill with no reading close to it gets null, and so does every pill when the
 * points as a whole don't land on the pills: a print given to the wrong pill is worse than no second reading.
 */
export function pairPhotoReadings(look: AiPhotoReading | null, boxes: readonly NormalizedBox[], image: Size): (PillReading | null)[] {
  return placeReadings(look, boxes, image).map((at) => {
    return look && at !== null ? asReading(look.pills[at]) : null;
  });
}
/** Anything with a list of points on the photo can be placed. */
type Points = { pills: readonly { x: number; y: number }[] };
type Placed = { pairs: Pair[]; stretch: number };
/** The stretch of the look's points that fits the pills best, and which reading then belongs to which pill. */
function place(look: Points, boxes: readonly NormalizedBox[], image: Size): Placed {
  const cost = ({ pairs }: Placed): number => pairs.reduce((sum, p) => sum + p.far, 0) + (boxes.length - pairs.length) * NEAR;
  const tried = STRETCHES.map((stretch): Placed => ({ pairs: nearestPairs(look, boxes, image, stretch), stretch }));
  const best = tried.reduce((kept, next) => (cost(next) < cost(kept) ? next : kept)), plain = tried[0];
  return cost(best) < cost(plain) - CLEARLY_BETTER ? best : plain;
}
/** For each pill, which of the look's readings is about it. */
export function placeReadings(look: Points | null, boxes: readonly NormalizedBox[], image: Size): (number | null)[] {
  const none = boxes.map(() => null);
  if (!look || !boxes.length) return none;
  const { pairs } = place(look, boxes, image);
  if (pairs.filter((p) => p.far <= CLOSE).length < MOST * boxes.length) return none;
  return boxes.map((_, i) => pairs.find((p) => p.box === i)?.reading ?? null);
}
const asReading = ({ x: _x, y: _y, ...reading }: AiPhotoReading["pills"][number]): PillReading => { void _x; void _y; return { ...reading, pillVisible: true }; };
/** Everything the look saw, wherever it was. */
export const everyReading = (look: AiPhotoReading | null): PillReading[] => (look?.pills ?? []).map(asReading);
const inBox = (x: number, y: number, b: NormalizedBox): boolean => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
/** What the look saw inside each region. `boxes` (every pill and region) say how its points are stretched. */
export function readingsInside(look: AiPhotoReading | null, regions: readonly NormalizedBox[], boxes: readonly NormalizedBox[], image: Size): PillReading[][] {
  if (!look || !boxes.length) return regions.map(() => []);
  const { stretch } = place(look, boxes, image);
  return regions.map((b) => look.pills.filter(({ x, y }) => inBox(x, y * stretch, b)).map(asReading));
}
/**
 * For each of these spots: the look has nothing there. Null when that means little: it didn't find every pill in `boxes`, or it saw
 * something else that belongs to no pill and to no spot, so nobody knows what it was about.
 */
export function nothingThere(look: Points, boxes: readonly NormalizedBox[], spots: readonly NormalizedBox[], image: Size): boolean[] | null {
  const placed = placeReadings(look, boxes, image);
  if (!placed.length || placed.includes(null)) return null;
  const { stretch } = place(look, boxes, image), left = look.pills.filter((_, i) => !placed.includes(i)).map(({ x, y }) => spots.map((b) => inBox(x, y * stretch, b)));
  return left.every((where) => where.includes(true)) ? spots.map((_, i) => !left.some((where) => where[i])) : null;
}
/** Past the end of a pill, in half-lengths of its box: a point out here is about something else. */
const PAST_THE_PILL = 1;
/** Its points land on the pills, or at least most of what it saw does (it may have left some pills out). */
function pointsHold(look: AiPhotoReading, boxes: readonly NormalizedBox[], image: Size): boolean {
  if (placeReadings(look, boxes, image).some((at) => at !== null)) return true;
  return place(look, boxes, image).pairs.filter((p) => p.far <= CLOSE).length > look.pills.length / 2;
}
/** What the look saw where no box and no region is: a pill the box finder missed. Empty when its points can't be trusted. */
export function readingsOutside(look: AiPhotoReading | null, boxes: readonly NormalizedBox[], regions: readonly NormalizedBox[], image: Size): PillReading[] {
  if (!look || !pointsHold(look, boxes, image)) return [];
  const { stretch } = place(look, boxes, image);
  const onPill = (x: number, y: number): boolean => boxes.some((b) =>
    Math.hypot((x - b.x - b.width / 2) * image.width, (y - b.y - b.height / 2) * image.height) <= PAST_THE_PILL * Math.max(b.width * image.width, b.height * image.height) / 2);
  return look.pills.filter(({ x, y }) => !onPill(x, y * stretch) && ![...boxes, ...regions].some((b) => inBox(x, y * stretch, b))).map(asReading);
}
