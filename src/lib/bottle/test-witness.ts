// For tests: the two looks at the whole photo that a green answer needs (green-gate.ts). They answer for every pill the finder
// finds in the photo they are given, like the real ones. The AI's answer is "matches" for every pill, the wrong ones too, so a
// test that expects a pill to be stopped never gets help from it.
import type { ImageInput } from "@/lib/ai/client";
import type { AiFlags, AiPhotoReading } from "@/lib/ai/schemas";
import type { PillReading } from "@/lib/verdict-engine";
import { segmentBottle } from "./segment";

type Point = { x: number; y: number };
const found = new Map<string, Promise<Point[]>>();
const pillsIn = (image: ImageInput): Promise<Point[]> => {
  const known = found.get(image.base64) ?? segmentBottle(Buffer.from(image.base64, "base64")).then(({ boxes, clumps }) =>
    [...boxes, ...clumps.map((c) => c.box)].map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })), () => []);
  found.set(image.base64, known);
  return known;
};
export const inPhoto = (r: PillReading, at: Point): AiPhotoReading["pills"][number] => ({ ...at, imprintSides: r.imprintSides, imprintConfidence: r.imprintConfidence,
  colors: r.colors as AiPhotoReading["pills"][number]["colors"], colorConfidence: r.colorConfidence, shape: r.shape ?? "", shapeConfidence: r.shapeConfidence });
/** The look at the whole photo, reading the same on every pill. */
export const sees = (reading: PillReading) => async (image: ImageInput): Promise<AiPhotoReading> => ({ pills: (await pillsIn(image)).map((at) => inPhoto(reading, at)) });
export const allMatch = (points: readonly Point[]): AiFlags => ({ pills: points.map((at) => ({ ...at, print: "", answer: "matches" as const })) });
/** The AI's own answer: every pill matches. */
export const agrees = async (image: ImageInput): Promise<AiFlags> => allMatch(await pillsIn(image));
/** Every pill matches but one, about which it can't tell. "Matches" would turn a red pill into "can't tell" (ai-flag.ts). */
export const agreesBut = (pill: number) => async (image: ImageInput): Promise<AiFlags> => {
  const { pills } = await agrees(image);
  return { pills: pills.map((p, i) => (i === pill ? { ...p, answer: "cant_tell" as const } : p)) };
};
