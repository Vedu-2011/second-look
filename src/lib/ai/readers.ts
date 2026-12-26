import { readLabelPrompt, readLabelTool } from "@/lib/ai/prompts/read-label";
import { readPillPrompt, readPillTool, turnedSheetNote } from "@/lib/ai/prompts/read-pill";
import { readPillGroupPrompt, readPillGroupTool } from "@/lib/ai/prompts/read-pill-group";
import { readPhotoPrompt, readPhotoTool } from "@/lib/ai/prompts/read-photo";
import { labelReadingSchema, photoReadingSchema, pillGroupReadingSchema, pillReadingSchema, toLabelReading, toPillReading, type AiPhotoReading, type AiPillGroupReading } from "@/lib/ai/schemas";
import { toolRead, type ImageInput, type ReadOptions } from "@/lib/ai/client";
import { cleanPillReading } from './clean-pill';
import { turnedSheet } from "@/lib/ai/turned-sheet";

export async function readLabel(image: ImageInput, options: ReadOptions = {}) {
  const value = await toolRead({ ...options, image, system: readLabelPrompt, tool: readLabelTool, validate: (input) => labelReadingSchema.parse(input) });
  return toLabelReading(value);
}

export async function readPill(image: ImageInput, options: ReadOptions = {}) {
  const { turns, ...rest } = options;
  const shown = turns ? await turnedSheet(image, turns) : image;
  const value = await toolRead({ ...rest, image: shown, system: turns ? readPillPrompt + turnedSheetNote : readPillPrompt, tool: readPillTool, validate: (input) => pillReadingSchema.parse(cleanPillReading(input)) });
  return toPillReading(value);
}

/** Bottle mode only: every pill visible in a crop of touching pills. Each entry is cleaned like a single reading. */
export async function readPillGroup(image: ImageInput, options: ReadOptions = {}): Promise<AiPillGroupReading> {
  return toolRead({ ...options, maxTokens: options.maxTokens ?? 4000, image, system: readPillGroupPrompt, tool: readPillGroupTool, validate: (input) => pillGroupReadingSchema.parse(cleanEachPill(input)) });
}

/** Bottle mode only: every pill in the whole photo, by position. A second look beside the single crops, never a verdict. */
export async function readPhoto(image: ImageInput, options: ReadOptions = {}): Promise<AiPhotoReading> {
  return toolRead({ ...options, maxTokens: options.maxTokens ?? 4000, image, system: readPhotoPrompt, tool: readPhotoTool, validate: (input) => photoReadingSchema.parse(cleanEachPill(input)) });
}

function cleanEachPill(input: unknown): Record<string, unknown> {
  const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
  return { ...raw, pills: Array.isArray(raw.pills) ? raw.pills.map((p) => cleanPillReading(p)) : raw.pills };
}
