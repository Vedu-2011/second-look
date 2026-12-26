// Pills land any way up, and a reader is far worse at a print lying on its side. One picture shows the same close-up
// four times, a quarter turn apart, so one copy is always nearly the right way up. The pixels are only turned and enlarged.
import sharp from "sharp";
import type { ImageInput } from "./client";

/** "quarters" turns the pill 0, 90, 180 and 270 degrees. "between" starts at 45, so a second reading gets other pixels. */
export type Turns = "quarters" | "between";
const FIRST_TURN: Record<Turns, number> = { quarters: 0, between: 45 };
const TILE = 420;

export async function turnedSheet(image: ImageInput, turns: Turns): Promise<ImageInput> {
  const crop = Buffer.from(image.base64, "base64");
  // The corners a turn opens up get the crop's average color, so they don't look like edges of anything.
  const [r, g, b] = await sharp(crop).flatten().toColourspace("srgb").resize(1, 1, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const background = { r, g, b };
  const tiles = await Promise.all([0, 1, 2, 3].map(async (quarter) => ({
    input: await sharp(await sharp(crop).flatten().rotate(FIRST_TURN[turns] + quarter * 90, { background }).png().toBuffer())
      .resize({ width: TILE, height: TILE, fit: "contain", background, kernel: "lanczos3" }).png().toBuffer(),
    left: (quarter % 2) * TILE, top: Math.floor(quarter / 2) * TILE,
  })));
  const sheet = await sharp({ create: { width: TILE * 2, height: TILE * 2, channels: 3, background } }).composite(tiles).png().toBuffer();
  return { mediaType: "image/png", base64: sheet.toString("base64") };
}
