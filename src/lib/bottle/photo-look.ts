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

const SAW_NOTHING: AiPhotoReading = { pills: [] };
/**
 * A look that failed may have been billed all the same. As an answer with no pills in it, it can be kept like any other,
 * so a retry of the check does not ask (and pay) again. A used-up limit still fails: that one never reached the reader.
 */
export const keepFailedLook = (reader: PhotoReader): PhotoReader => async (image, options) => {
  try { return await reader(image, options); }
  catch (error) { if (error instanceof AiUnavailableError) throw error; return SAW_NOTHING; }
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
function nearestPairs(look: AiPhotoReading, boxes: readonly NormalizedBox[], image: Size, stretch: number): Pair[] {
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
    if (!look || at === null) return null;
    const { x: _x, y: _y, ...reading } = look.pills[at];
    void _x; void _y;
    return { ...reading, pillVisible: true };
  });
}
type Placed = { pairs: Pair[]; stretch: number };
/** The stretch of the look's points that fits the pills best, and which reading then belongs to which pill. */
function place(look: AiPhotoReading, boxes: readonly NormalizedBox[], image: Size): Placed {
  const cost = ({ pairs }: Placed): number => pairs.reduce((sum, p) => sum + p.far, 0) + (boxes.length - pairs.length) * NEAR;
  const tried = STRETCHES.map((stretch): Placed => ({ pairs: nearestPairs(look, boxes, image, stretch), stretch }));
  const best = tried.reduce((kept, next) => (cost(next) < cost(kept) ? next : kept)), plain = tried[0];
  return cost(best) < cost(plain) - CLEARLY_BETTER ? best : plain;
}
/** For each pill, which of the look's readings is about it. */
export function placeReadings(look: AiPhotoReading | null, boxes: readonly NormalizedBox[], image: Size): (number | null)[] {
  const none = boxes.map(() => null);
  if (!look || !boxes.length) return none;
  const { pairs } = place(look, boxes, image);
  if (pairs.filter((p) => p.far <= CLOSE).length < MOST * boxes.length) return none;
  return boxes.map((_, i) => pairs.find((p) => p.box === i)?.reading ?? null);
}
/** How many pills the look saw inside each region. `boxes` (every pill and region) say how its points are stretched. */
export function readingsInside(look: AiPhotoReading | null, regions: readonly NormalizedBox[], boxes: readonly NormalizedBox[], image: Size): number[] {
  if (!look || !boxes.length) return regions.map(() => 0);
  const { stretch } = place(look, boxes, image);
  return regions.map((b) => look.pills.filter(({ x, y }) => x >= b.x && x <= b.x + b.width && y * stretch >= b.y && y * stretch <= b.y + b.height).length);
}
