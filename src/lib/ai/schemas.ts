import * as z from "zod";
import { SIDE_MAX, SIDES_MAX } from "./clean-pill";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";

const confidence = z.number().min(0).max(1);
const printSides = z.array(z.string().trim().max(SIDE_MAX)).max(SIDES_MAX);
/** The answer said more than we keep of it (clean-pill.ts), so it is no proof that a pill is right. */
const unclear = z.literal(true).optional();
/** It said something we can't take in, and that may be a word against the pill. It is remembered like one. */
const odd = z.literal(true).optional();
const nullableText = (max: number) => z.string().trim().max(max).nullable();

export const labelReadingSchema = z.object({
  drugName: nullableText(120),
  strength: nullableText(40),
  dosageForm: nullableText(40),
  ndc: nullableText(20),
  pharmacyName: nullableText(120),
  directions: nullableText(300),
  isPrescriptionLabel: z.boolean(),
  confidence: z.object({
    drugName: confidence,
    strength: confidence,
    ndc: confidence,
    dosageForm: confidence,
  }),
  unclear,
});

const color = z.enum([
  "black", "blue", "brown", "gray", "green", "orange", "pink", "purple", "red", "turquoise", "white", "yellow", "off-white", "beige",
]);

export const pillReadingSchema = z.object({
  imprintSides: printSides,
  imprintConfidence: confidence,
  colors: z.array(color).max(3),
  colorConfidence: confidence,
  shape: z.string().trim().max(30),
  shapeConfidence: confidence,
  form: z.string().trim().max(20),
  pillVisible: z.boolean(),
  multiplePills: z.boolean(),
  photoProblems: z.array(z.enum(["blur", "glare", "too far", "imprint side down"])).max(4),
  scored: z.boolean().nullable(),
  guess: z.object({ drugName: z.string().trim().min(1).max(120), strength: z.string().trim().max(40).nullable() }).nullable(),
  unclear,
  odd,
});

export type AiLabelReading = z.infer<typeof labelReadingSchema>;
export type AiPillReading = z.infer<typeof pillReadingSchema>;

export function toLabelReading(value: AiLabelReading): LabelReading {
  return {
    ndc: value.ndc,
    drugName: value.drugName ?? undefined,
    strength: value.strength ?? undefined,
    form: value.dosageForm ?? undefined,
    // The pharmacy's name and the directions are read (the prompt our tests froze asks for them) but dropped right here:
    // no check uses them, so they are never kept, shown or sent back.
    isPrescriptionLabel: value.isPrescriptionLabel,
    ...(value.unclear ? { unclear: true as const } : {}),
    confidence: { ...value.confidence, form: value.confidence.dosageForm },
  };
}

export function toPillReading(value: AiPillReading): PillReading {
  return {
    ...value,
    guess: value.guess ? { drugName: value.guess.drugName, strength: value.guess.strength ?? undefined } : null,
    scored: value.scored ?? undefined,
  };
}

/** Part of the answer couldn't be read (src/lib/ai/salvage.ts), so what it doesn't say proves nothing. */
const lost = z.literal(true).optional();

// Bottle mode: one reading per pill visible in a pile crop (prompt pill-group-v1). Boxes are fractions of the crop.
const fraction = z.number().min(0).max(1);
export const pillGroupReadingSchema = z.object({
  pills: z.array(z.object({
    center: z.object({ x: fraction, y: fraction }),
    box: z.object({ x: fraction, y: fraction, width: fraction, height: fraction }),
    imprintSides: printSides,
    imprintConfidence: confidence,
    colors: z.array(color).max(3),
    colorConfidence: confidence,
    shape: z.string().trim().max(30),
    shapeConfidence: confidence,
    form: z.string().trim().max(20),
    partlyHidden: z.boolean(),
    photoProblems: z.array(z.enum(["blur", "glare", "too far", "imprint side down"])).max(4),
    unclear,
    odd,
  })).max(20),
  pileCount: z.number().int().min(0).max(40),
  countConfidence: confidence,
  somePillsMayBeHidden: z.boolean(),
  lost,
});
export type AiPillGroupReading = z.infer<typeof pillGroupReadingSchema>;

// Bottle mode: one reading per pill in the whole photo (prompt photo-v1). x and y are fractions of the photo. Some
// answers stretch one axis past 1; the pairing step undoes that, so a point a little outside is not an error here.
const photoPoint = z.number().min(0).max(2);
/** Far more pills than one photo can hold. A longer list is cut here. */
export const MAX_ON_PHOTO = 200;
export const photoReadingSchema = z.object({
  pills: z.array(z.object({
    x: photoPoint, y: photoPoint,
    imprintSides: printSides,
    imprintConfidence: confidence,
    colors: z.array(color).max(3),
    colorConfidence: confidence,
    shape: z.string().trim().max(30),
    shapeConfidence: confidence,
    unclear,
    odd,
  })).max(MAX_ON_PHOTO),
  lost,
});
export type AiPhotoReading = z.infer<typeof photoReadingSchema>;

// Bottle mode: which pills the AI says don't belong to the label's medicine (prompt plain-v1).
export const flagsSchema = z.object({
  pills: z.array(z.object({ x: photoPoint, y: photoPoint, print: z.string().trim().max(SIDE_MAX).default(""), answer: z.enum(["does_not_match", "matches", "cant_tell"]),
    /** The answer was in words we didn't ask for, so it may have been a "does not match". */
    unclear })).max(MAX_ON_PHOTO),
  lost,
});
export type AiFlags = z.infer<typeof flagsSchema>;
