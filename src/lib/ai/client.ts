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

/** `{}`, `[]`, `""`: an answer with nothing in it. */
const isEmpty = (value: unknown): boolean => value === null || value === undefined || (typeof value === "string" ? !value.trim() : typeof value === "object" && !Object.keys(value).length);
/** How an answer ends when the reader said all it had to say. Cut off or refused, there may have been more. */
const FINISHED: ReadonlySet<unknown> = new Set([undefined, null, "tool_use", "end_turn"]);
type Said = { input: unknown; more: boolean };
/** The first tool answer, and whether the reply said anything beside it: words, another answer, or an end that came too soon. */
function saidIn({ content, stop_reason }: Pick<Anthropic.Message, "content" | "stop_reason">): Said {
  const answers = content.flatMap((item) => (item.type === "tool_use" ? [item.input] : [])), words = content.some((item) => item.type === "text" && !isEmpty(item.text));
  return { input: answers[0], more: words || answers.slice(1).some((a) => !isEmpty(a)) || (!FINISHED.has(stop_reason) && (words || answers.length > 0)) };
}

const STRUCTURED = "Use the tool and return only the structured reading.";
/**
 * `system` holds a reader's standing instructions. `question` is for a call with none: the photo and one question.
 * `unread` says what an answer is worth that we couldn't take in as a whole: it may have held a word against a pill, so it is
 * never just dropped, not even when asking again gives a clean one (`value`). Without it such an answer is a failed one.
 */
export async function toolRead<T>({
  image,
  system,
  question = STRUCTURED,
  tool,
  model = visionModel(),
  validate,
  unread,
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
  unread?: (value?: T) => T | null;
} & ReadOptions): Promise<T> {
  // A per-request timeout so one stuck read can't hang. With a deadline (bottle checks), the SDK doesn't retry on its own:
  // our two attempts each get only the time left, and none starts after the deadline. Without one: one SDK retry each.
  const client = getAnthropic(maxRetries ?? (deadline ? 0 : 1)), timeout = maxTokens > 1200 ? 90_000 : 45_000;
  let lastError: unknown, missed: boolean = false;
  const take = (value: T): T => (missed ? unread?.(value) ?? value : value);
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline === undefined ? timeout : deadline - Date.now();
    if (left < 3_000) { lastError ??= new Error("No time left for this reading."); break; }
    try { await beforeAttempt?.(); }
    catch (error) { if (!missed) throw error; lastError = error; break; }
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
      const { input, more } = saidIn(response);
      // Heard before it is taken in: whatever goes wrong from here on, this answer said something.
      const before: boolean = missed;
      missed = before || more || !isEmpty(input);
      if (input === undefined) throw new Error("Claude did not return the reading tool.");
      const value = validate(input);
      missed = before || more;
      return take(value);
    } catch (error) {
      const stop = unavailable(error);
      if (stop && !missed) throw stop;
      lastError = error;
      if (stop) break;
    }
  }
  const kept = missed ? unread?.() : null;
  if (kept) return kept;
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
