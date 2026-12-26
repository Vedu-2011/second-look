// The other ways to show a close-up that 12-crop-try.mts compares.
import sharp from "sharp";

const LARGE = 640, TILE = 420;
/** The longest side brought up to 640 pixels. Nothing is added, the same pixels are only drawn larger. */
export async function largeCrop(crop: Buffer): Promise<Buffer> {
  return sharp(crop).resize({ width: LARGE, height: LARGE, fit: "inside", kernel: "lanczos3" }).png().toBuffer();
}
/** One pill four times, each a quarter turn further, in a two by two sheet. */
export async function fourWays(crop: Buffer): Promise<Buffer> {
  const background = await sharp(crop).resize(1, 1).removeAlpha().raw().toBuffer();
  const fill = { r: background[0], g: background[1], b: background[2] };
  const tiles = await Promise.all([0, 90, 180, 270].map(async (turn, i) => ({
    input: await sharp(await sharp(crop).rotate(turn).png().toBuffer()).resize({ width: TILE, height: TILE, fit: "contain", background: fill, kernel: "lanczos3" }).png().toBuffer(),
    left: (i % 2) * TILE, top: Math.floor(i / 2) * TILE,
  })));
  return sharp({ create: { width: TILE * 2, height: TILE * 2, channels: 3, background: fill } }).composite(tiles).png().toBuffer();
}
