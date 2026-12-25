import sharp from "sharp";
import { expect, it } from "vitest";
import { cleanStill, labelJpeg, openStill } from "./still-photo";
const photo = sharp({ create: { width: 40, height: 20, channels: 3, background: "white" } });

it("opens the four photo kinds and nothing else sharp could", async () => {
  for (const f of ["jpeg", "png", "webp", "gif"] as const) expect((await openStill(await photo.clone().toFormat(f).toBuffer())).format).toBe(f);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>');
  for (const bytes of [svg, await photo.clone().tiff().toBuffer(), await photo.clone().avif().toBuffer(), Buffer.from("%PDF-1.7 hello hello"), Buffer.alloc(0)]) await expect(openStill(bytes)).rejects.toThrow();
});
it("refuses a moving picture and one over 32 megapixels", async () => {
  const frames = Buffer.concat([Buffer.alloc(300, 0), Buffer.alloc(300, 255)]);
  const moving = await sharp(frames, { raw: { width: 10, height: 20, channels: 3, pageHeight: 10 } }).gif().toBuffer();
  await expect(openStill(moving)).rejects.toThrow("still");
  const huge = await sharp({ create: { width: 8000, height: 4100, channels: 3, background: "white" } }).png().toBuffer();
  await expect(openStill(huge)).rejects.toThrow();
});
it("drops the hidden details, and leaves a clean photo exactly as it was", async () => {
  const tagged = await photo.clone().jpeg().withExif({ IFD0: { Make: "SecretPhone" } }).toBuffer();
  expect(tagged.includes("SecretPhone")).toBe(true);
  for (const out of [await cleanStill(tagged.toString("base64")), await labelJpeg(tagged)]) expect(Buffer.from(out.base64, "base64").includes("SecretPhone")).toBe(false);
  const plain = (await photo.clone().png().toBuffer()).toString("base64");
  expect(await cleanStill(plain)).toEqual({ mediaType: "image/png", base64: plain });
});
it("drops notes that are not in the usual place, and anything glued on after the picture", async () => {
  const jpeg = await photo.clone().jpeg().toBuffer(), png = await photo.clone().png().toBuffer(), webp = await photo.clone().webp().toBuffer(), gif = await photo.clone().gif().toBuffer();
  const secret = Buffer.from("SecretPlace 12 Elm St"), size = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
  const segment = (mark: number) => Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, mark]), size(secret.length + 2), secret, jpeg.subarray(2)]);
  const length = Buffer.alloc(4); length.writeUInt32BE(secret.length);
  const note = Buffer.concat([length, Buffer.from("tEXt"), secret, Buffer.alloc(4)]), chunk = Buffer.concat([Buffer.from("NOTE"), Buffer.from([secret.length, 0, 0, 0]), secret, Buffer.alloc(secret.length % 2)]);
  const riff = Buffer.concat([webp, chunk]); riff.writeUInt32LE(riff.length - 8, 4);
  const files = { comment: segment(0xfe), app5: segment(0xe5), app0: segment(0xe0), jpegTail: Buffer.concat([jpeg, secret]), pngText: Buffer.concat([png.subarray(0, 33), note, png.subarray(33)]), pngTail: Buffer.concat([png, secret]), webpChunk: riff, webpTail: Buffer.concat([webp, secret]), gifTail: Buffer.concat([gif, secret]) };
  for (const [name, file] of Object.entries(files)) expect([name, Buffer.from((await cleanStill(file.toString("base64"))).base64, "base64").includes("SecretPlace")]).toEqual([name, false]);
});
it("leaves a photo that is only a picture untouched, whatever way it was packed", async () => {
  for (const file of [await photo.clone().jpeg().toBuffer(), await photo.clone().jpeg({ progressive: true }).toBuffer(), await photo.clone().png().toBuffer(), await photo.clone().webp().toBuffer(), await photo.clone().webp({ lossless: true }).toBuffer()]) expect((await cleanStill(file.toString("base64"))).base64).toBe(file.toString("base64"));
});
