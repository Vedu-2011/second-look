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

/** The parts of a photo file that only draw the picture. Anything else (place, phone, comments, a clip glued on the end) is hidden detail. */
const PNG_PICTURE = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "pHYs", "bKGD"]);
const WEBP_PICTURE = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ICCP"]);
export function onlyPicture(bytes: Buffer, format: StillFormat): boolean {
  if (format === "png") {
    for (let at = 8; at + 12 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
      const name = bytes.toString("latin1", at + 4, at + 8);
      if (!PNG_PICTURE.has(name)) return false;
      if (name === "IEND") return at + 12 === bytes.length;
    }
    return false;
  }
  if (format === "webp") {
    if (bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
    for (let at = 12; at < bytes.length;) {
      if (at + 8 > bytes.length || !WEBP_PICTURE.has(bytes.toString("latin1", at, at + 4))) return false;
      const size = bytes.readUInt32LE(at + 4); at += 8 + size + (size % 2);
    }
    return true;
  }
  if (format !== "jpeg") return false;
  for (let at = 2; at + 2 <= bytes.length;) {
    const mark = bytes[at + 1];
    if (bytes[at] !== 0xff) return false;
    if (mark === 0xd9) return at + 2 === bytes.length;
    if (at + 4 > bytes.length) return false;
    const size = bytes.readUInt16BE(at + 2), body = bytes.toString("latin1", at + 4, at + 16);
    // Of the labelled blocks, only the plain JPEG header, the color profile and Adobe's color note belong to the picture.
    if (mark === 0xfe || (mark >= 0xe0 && mark <= 0xef && !(mark === 0xe0 && body.startsWith("JFIF\0") && size === 16) && !(mark === 0xe2 && body.startsWith("ICC_PROFILE\0")) && !(mark === 0xee && body.startsWith("Adobe") && size === 14))) return false;
    at += 2 + size;
    // After a "start of scan" come the picture's own bytes, up to the next real marker.
    if (mark === 0xda) while (at + 1 < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0 && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at++;
  }
  return false;
}

/** A photo sent as text (one-pill check): really a still photo, and its hidden details removed before it goes anywhere. */
export async function cleanStill(base64: string) {
  const bytes = Buffer.from(base64, "base64"), { image, format } = await openStill(bytes);
  // A file that holds only its picture goes on untouched; every other one is drawn again, which leaves the rest behind.
  if (onlyPicture(bytes, format)) return { mediaType: `image/${format}` as const, base64: bytes.toString("base64") };
  const to = format === "gif" ? "png" : format;
  const upright = await image.rotate().toFormat(to, { quality: 92 }).toBuffer();
  return { mediaType: `image/${to}` as "image/jpeg" | "image/png" | "image/webp", base64: upright.toString("base64") };
}
