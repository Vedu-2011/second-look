import { z } from "zod";
import { saidSchema, type UnreadNow } from "@/lib/bottle/unread";
import type { LabelReading, PillReading } from "@/lib/verdict-engine";

/** More lost tries than this in one check says nothing new. */
export const MAX_TRIES = 20;
export const imagePayloadSchema = z.object({
  dataUrl: z.string().min(30).max(3_000_000),
});

/** `tryId`: the page's own number for this try. `tried`: its earlier tries of this check that never brought it an answer. They can only take a green answer away. */
const tries = { tryId: z.string().uuid().optional(), tried: z.array(z.string().uuid()).max(MAX_TRIES).optional() };
/** The other numbers this bottle goes by on that page: a saved page from another phone brought them. */
const sameBottles = z.array(z.string().uuid()).max(MAX_TRIES).optional();
export const checkRequestSchema = z.union([
  z.object({
    labelImage: imagePayloadSchema,
    pillImage: imagePayloadSchema,
    allowFlip: z.boolean().optional(),
    /** Made by the page, and sent again until an answer has arrived, so a lost red isn't lost. */
    checkId: z.string().uuid().optional(),
    /** The bottle this pill is from, on either screen: a random number the page made (shared-notes.ts). */
    bottleId: z.string().uuid().optional(),
    sameBottles,
    /** The page already has a red about this bottle. It can only take a green answer away. */
    foundRed: z.boolean().optional(),
    unread: saidSchema,
    ...tries,
  }),
  z
    .object({
      continuationId: z.string().uuid(),
      otherSideImage: imagePayloadSchema.optional(),
      skipFlip: z.boolean().optional(),
      bottleId: z.string().uuid().optional(),
      sameBottles,
      foundRed: z.boolean().optional(),
      unread: saidSchema,
      ...tries,
    })
    .refine(
      (v) => Boolean(v.otherSideImage) !== Boolean(v.skipFlip),
      "Choose another photo or skip.",
    ),
]);

export const CHECK_BODY_MAX = 4_000_000;

export type CheckRequest = z.infer<typeof checkRequestSchema>;

export type CheckEvent =
  | { type: "step"; step: 0 | 1 | 2 | 3; state: "working" | "done" | "failed" }
  | {
      type: "reading";
      kind: "label" | "pill";
      value: LabelReading | PillReading;
    }
  | { type: "flip"; continuationId: string; reason: string }
  | {
      type: "early_exit";
      kind: "label" | "pill";
      code: string;
      message: string;
    }
  | {
      type: "result";
      result: unknown;
      explanation: unknown;
      timings: Record<string, number>;
      /** Something else of this check hasn't ended: the next try belongs to it too. */
      waits?: true;
    }
  /** Something seen on this bottle, in this photo or another, is still open. */
  | { type: "held" }
  /** Pills of this bottle that nobody could read, and nobody has spoken for yet (unread.ts). */
  | { type: "unread"; unread: UnreadNow }
  | { type: "error"; message: string };

export function parseImageDataUrl(dataUrl: string) {
  const match =
    /^data:(image\/(?:jpeg|png|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      dataUrl,
    );
  if (!match) throw new Error("Please send a JPG, PNG, GIF, or WebP image.");
  const [, mediaType, base64] = match;
  const bytes =
    Math.floor((base64.length * 3) / 4) -
    (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  if (bytes > 4 * 1024 * 1024)
    throw new Error("That photo is too large. Choose a photo under 4 MB.");
  return {
    mediaType: mediaType as
      "image/jpeg" | "image/png" | "image/gif" | "image/webp",
    base64,
  };
}

export function earlyExit(label: LabelReading, pill: PillReading) {
  if (label.isPrescriptionLabel === false || (!label.drugName && !label.ndc))
    return {
      kind: "label" as const,
      code: "not_label",
      message:
        "We couldn't find a medicine on that label. Retake the photo with the whole pharmacy label flat, in good light.",
    };
  if ((label.confidence?.drugName ?? 1) < 0.55)
    return {
      kind: "label" as const,
      code: "label_unreadable",
      message:
        "We couldn't read the medicine name. Retake the label photo closer, flatter, and in better light.",
    };
  if (!pill.pillVisible)
    return {
      kind: "pill" as const,
      code: "no_pill",
      message:
        "We couldn't see a pill. Retake the photo with one pill on a plain surface.",
    };
  if (pill.multiplePills)
    return {
      kind: "pill" as const,
      code: "multiple_pills",
      message:
        "We saw more than one pill. Retake the photo with just one pill in the frame.",
    };
  if ((pill.photoProblems ?? []).includes("imprint side down"))
    return {
      kind: "pill" as const,
      code: "imprint_down",
      message:
        "The imprint side may be facing down. Turn one pill over and retake the photo.",
    };
  return null;
}
