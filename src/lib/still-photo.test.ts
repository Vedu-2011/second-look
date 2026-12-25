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
