// The whole-photo look: one reader sees every pill at once. Here we only turn its answer into "a second reading of
// pill 4", by position. It is never told the label's medicine, and nothing in this file decides a verdict.
import sharp from "sharp";
import { DEFAULT_VISION_MODEL, type ImageInput, type ReadOptions } from "@/lib/ai/client";
import type { AiPhotoReading } from "@/lib/ai/schemas";
import type { PillReading } from "@/lib/verdict-engine";
import type { NormalizedBox } from "./types";

export type PhotoReader = (image: ImageInput, options: ReadOptions) => Promise<AiPhotoReading>;
/** The longest side the reader can use. A bigger photo would only be shrunk again on its way in. */
const MAX_PHOTO_EDGE = 2576;
/** The second look may never hold up a check: past this it is dropped, and the check goes on without it. */
const PHOTO_LOOK_MS = 60_000;
/** A reading belongs to a pill only if its point is this close to the pill's middle, in half-lengths of the pill's box. */
const NEAR = 1;

export async function photoImage(photo: Buffer): Promise<ImageInput> {
  const jpeg = await sharp(photo).rotate().resize({ width: MAX_PHOTO_EDGE, height: MAX_PHOTO_EDGE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  return { mediaType: "image/jpeg", base64: jpeg.toString("base64") };
}

/** Null when the look failed for any reason: every pill then stands on its own crop reading, as before. */
export async function lookAtPhoto(photo: Buffer, reader: PhotoReader, onUsage: ReadOptions["onUsage"]): Promise<AiPhotoReading | null> {
  try {
    return await reader(await photoImage(photo), { model: DEFAULT_VISION_MODEL, onUsage, maxRetries: 0, deadline: Date.now() + PHOTO_LOOK_MS });
  } catch { return null; }
}

type Size = { width: number; height: number };
/**
 * Photo reading → the pill it is about. One reading per pill and one pill per reading, nearest pairs first. A pill with
 * no reading close to it gets null.
 */
export function pairPhotoReadings(look: AiPhotoReading | null, boxes: readonly NormalizedBox[], image: Size): (PillReading | null)[] {
  const out: (PillReading | null)[] = boxes.map(() => null);
  if (!look) return out;
  const pairs = look.pills.flatMap((p, k) => boxes.map((b, i) => {
    const far = Math.hypot((p.x - b.x - b.width / 2) * image.width, (p.y - b.y - b.height / 2) * image.height);
    return { k, i, far: far / (Math.max(b.width * image.width, b.height * image.height) / 2) };
  })).filter((p) => p.far <= NEAR).sort((a, b) => a.far - b.far);
  const used = new Set<number>();
  for (const { k, i } of pairs) {
    if (used.has(k) || out[i]) continue;
    used.add(k);
    const { x: _x, y: _y, ...reading } = look.pills[k];
    void _x; void _y;
    out[i] = { ...reading, pillVisible: true };
  }
  return out;
}
