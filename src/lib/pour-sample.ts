// One real whole-bottle check, saved by scripts/build-pour-sample.ts: our own photo of nine metformin tablets and one
// amoxicillin, with a made-up label. Pages show this file as it was saved, so opening the sample never calls the AI.
import type { BottleResult } from "@/lib/bottle/types";
import pour from "@/lib/sample-results/pour.json";

export const POUR_SAMPLE = {
  path: "/samples/pour",
  title: "One wrong pill in the bottle",
  photos: { label: "/samples/pour/label.jpg", pills: "/samples/pour/pills.jpg" },
  // JSON widens literal verdict strings; the file is written by the typed builder.
  result: pour as unknown as BottleResult,
  savedOn: pour.checkedAt.slice(0, 10),
} as const;
