import Anthropic from "@anthropic-ai/sdk";
import { reserveAiCall } from "@/lib/rate-limit";
import type { Turns } from "@/lib/ai/turned-sheet";

export const DEFAULT_VISION_MODEL = "claude-sonnet-5-5";
export const DEFAULT_TEXT_MODEL = "claude-haiku-5-5";

export class AiUnavailableError extends Error {
  constructor(message = "AI reading is not configured for this deployment yet.") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

/** Today's total is used up, or can't be counted right now. Retrying can't help, so nothing retries it. */
export class AiBudgetError extends AiUnavailableError {
  constructor() { super("No more AI readings today."); this.name = "AiBudgetError"; }
}
/** Counts each real request (the SDK's own retries too) against the day's total BEFORE it leaves. */
const countedFetch: typeof fetch = async (input, init) => {
  if (!(await reserveAiCall())) throw new AiBudgetError();
  return fetch(input, init);
};
/** The SDK wraps what its fetch throws; this finds our own error inside. */
function unavailable(error: unknown): AiUnavailableError | null {
  for (let e = error, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) if (e instanceof AiUnavailableError) return e;
  return null;
}

export function getAnthropic(maxRetries?: number) {
  if (!process.env.ANTHROPIC_API_KEY) throw new AiUnavailableError();
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, fetch: countedFetch, ...(maxRetries === undefined ? {} : { maxRetries }) });
}

export function visionModel() {
  return process.env.VISION_MODEL || DEFAULT_VISION_MODEL;
}

export function textModel() {
  return process.env.TEXT_MODEL || DEFAULT_TEXT_MODEL;
}

export type ImageInput = { base64: string; mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp" };

/** Billed apart from input tokens: a write costs 1.25 times the input price, a read 0.05 times. */
export type CacheTokens = { write: number; read: number };
/** `cache` is only passed when the request asked for caching. */
export type UsageObserver = (model: string, inputTokens: number, outputTokens: number, cache?: CacheTokens) => void;
let usageObserver: UsageObserver | undefined;

/** Optional process-local observer for the live smoke script; never records image data. */
export function setAiUsageObserver(observer?: UsageObserver) {
  usageObserver = observer;
}

function recordUsage(model: string, usage: Anthropic.Message["usage"], observer?: UsageObserver, cached = false) {
  const cache: [] | [CacheTokens] = cached ? [{ write: usage.cache_creation_input_tokens ?? 0, read: usage.cache_read_input_tokens ?? 0 }] : [];
  observer?.(model, usage.input_tokens, usage.output_tokens, ...cache);
  usageObserver?.(model, usage.input_tokens, usage.output_tokens, ...cache);
  // Model and token counts only; never log transcriptions, prompts or images.
  if (process.env.VERCEL_ENV === "production") {
    console.info("second-look.ai.usage", JSON.stringify({
      model,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    }));
  }
}

export type ReadOptions = {
  model?: string;
  /** Request-scoped observer; never changes another concurrent request's accounting. */
  onUsage?: UsageObserver;
  /** Smoke-only durable reservation before each billable attempt. */
  beforeAttempt?: () => Promise<void>;
  maxRetries?: number;
  /** Longer structured answers (a whole pile); single readers keep the 1200 default. */
  maxTokens?: number;
  /** Epoch ms after which no new request starts; each request's timeout shrinks to fit. Set by the bottle API. */
  deadline?: number;
  /** Pour mode: show a pill close-up four ways up in one picture (see turned-sheet.ts). Only readPill uses it. */
  turns?: Turns;
  /** Pour test scripts only: keep the tool and system text in Anthropic's five-minute cache. Off by default; the live app never sets it. */
  cacheSystem?: boolean;
};

const STRUCTURED = "Use the tool and return only the structured reading.";
/** `system` holds a reader's standing instructions. `question` is for a call with none: the photo and one question. */
export async function toolRead<T>({
  image,
  system,
  question = STRUCTURED,
  tool,
  model = visionModel(),
  validate,
  onUsage,
  beforeAttempt,
  maxRetries,
  maxTokens = 1200,
  deadline,
  cacheSystem = false,
}: {
  image: ImageInput;
  system?: string;
  question?: string;
  tool: { name: string; description: string; input_schema: Record<string, unknown> };
  model?: string;
  validate: (input: unknown) => T;
} & ReadOptions) {
  // A per-request timeout so one stuck read can't hang. With a deadline (bottle checks), the SDK doesn't retry on its own:
  // our two attempts each get only the time left, and none starts after the deadline. Without one: one SDK retry each.
  const client = getAnthropic(maxRetries ?? (deadline ? 0 : 1)), timeout = maxTokens > 1200 ? 90_000 : 45_000;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline === undefined ? timeout : deadline - Date.now();
    if (left < 3_000) { lastError ??= new Error("No time left for this reading."); break; }
    await beforeAttempt?.();
    try {
      const response = await client.messages.create({
        model,
        max_tokens: maxTokens,
        ...(system === undefined ? {} : { system: cacheSystem ? [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const } }] : system }),
        tools: [tool as Anthropic.Tool],
        tool_choice: { type: "auto" },
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } },
            { type: "text", text: question },
          ],
        }],
      }, { timeout: Math.min(timeout, left) });
      recordUsage(model, response.usage, onUsage, cacheSystem);
      const block = response.content.find((item) => item.type === "tool_use");
      if (!block || block.type !== "tool_use") throw new Error("Claude did not return the reading tool.");
      return validate(block.input);
    } catch (error) {
      const stop = unavailable(error);
      if (stop) throw stop;
      lastError = error;
    }
  }
  throw new Error(`The AI reading was not valid after one retry: ${lastError instanceof Error ? lastError.message : "unknown error"}`);
}

export async function explainWithFacts(facts: Record<string, unknown>) {
  const client = getAnthropic();
  const response = await client.messages.create({
    model: textModel(),
    max_tokens: 500,
    system: "You write a short, calm explanation for a pharmacy double-check. Use only the supplied facts. Never give dosing advice or medical advice. Never introduce a drug, strength, imprint, NDC, or number absent from facts.",
    messages: [{ role: "user", content: `Return JSON with summary and pharmacyScript. Facts JSON:\n${JSON.stringify(facts)}` }],
  });
  recordUsage(textModel(), response.usage);
  return response.content.filter((item) => item.type === "text").map((item) => item.text).join("\n");
}
