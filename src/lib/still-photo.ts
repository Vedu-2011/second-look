// The one place a visitor's photo is opened. The file's first bytes decide what it is, not the name or type it came with,
// so drawings (SVG), documents and other formats sharp could open never reach a decoder.
import sharp from "sharp";
import { BOTTLE_DECODED_PIXELS } from "@/lib/bottle/upload";

export type StillFormat = "jpeg" | "png" | "webp" | "gif";
export function stillFormat(bytes: Buffer): StillFormat | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (/^GIF8[79]a/.test(bytes.toString("latin1", 0, 6))) return "gif";
  return null;
}

/** Opens a still photo within our pixel limit, or throws. Nothing is decoded yet: call toBuffer on the result. */
export async function openStill(bytes: Buffer) {
  const format = stillFormat(bytes);
  if (!format) throw new Error("not a photo");
  const image = sharp(bytes, { limitInputPixels: BOTTLE_DECODED_PIXELS });
  const meta = await image.metadata();
  if (meta.format !== format || (meta.pages ?? 1) > 1 || !meta.width || !meta.height || meta.width * meta.height > BOTTLE_DECODED_PIXELS) throw new Error("not a still photo");
  return { image, meta, format };
}

/** A label photo, turned upright, sized for reading and without the camera's hidden details (place, phone, time). */
export async function labelJpeg(bytes: Buffer) {
  const { image } = await openStill(bytes);
  const jpeg = await image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return { mediaType: "image/jpeg" as const, base64: jpeg.toString("base64") };
}

/** A photo sent as text (one-pill check): really a still photo, and its hidden details removed before it goes anywhere. */
export async function cleanStill(base64: string) {
  const { image, meta, format } = await openStill(Buffer.from(base64, "base64"));
  if (!meta.exif && !meta.xmp && !meta.iptc) return { mediaType: `image/${format}` as const, base64 };
  const upright = await image.rotate().toFormat(format === "gif" ? "png" : format, { quality: 92 }).toBuffer();
  return { mediaType: `image/${format === "gif" ? "png" : format}` as "image/jpeg" | "image/png" | "image/webp", base64: upright.toString("base64") };
}
