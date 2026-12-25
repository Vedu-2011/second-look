// Phase 11g: when a bottle check fails before the server ever sees it (a phone's upload dropping), our logs had nothing.
// The browser now sends a tiny note here: what kind of failure, never photos, readings or labels.
import { allowFailureNote } from "@/lib/rate-limit";
import { crossSite } from "@/lib/request-guard";
import { visitorKey } from "@/lib/visitor";

const MAX_BODY = 2000;
/** Reads at most MAX_BODY bytes, whatever Content-Length says; null if the body is bigger. */
async function smallBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > MAX_BODY) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
// Only words from these lists reach our logs. Anyone can post here, so free text would let a stranger write in them.
const WHY = ["retake", "server-error", "http", "too-large", "network", "timeout", "ended-early", "bad-stream"];
const KIND = ["photo", "ours", "blocked"];
const NAME = ["TypeError", "AbortError", "TimeoutError", "SyntaxError", "NetworkError", "QuotaExceededError", "NotAllowedError", "Error"];
const oneOf = (list: string[], v: unknown) => typeof v === "string" && list.includes(v) ? v : undefined;
/** The kind of device, not the browser's full name. */
const device = (ua: string | null) => /iPhone|iPad/.test(ua ?? "") ? "ios" : /Android/.test(ua ?? "") ? "android" : ua ? "other" : undefined;
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? Math.min(1e9, Math.max(0, Math.round(v))) : undefined;

export async function POST(request: Request) {
  if (crossSite(request)) return new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
  // Our notes are a few hundred bytes; anything bigger, or past the per-IP limit, isn't read or logged.
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY || !(await allowFailureNote(visitorKey(request)))) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  let body: Record<string, unknown> = {};
  const raw = await smallBody(request).catch(() => null);
  if (raw === null) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === "object") body = parsed; } catch {}
  console.warn("Bottle check failed in the browser", JSON.stringify({
    why: oneOf(WHY, body.why), kind: oneOf(KIND, body.kind), status: num(body.status), name: oneOf(NAME, body.name),
    attempt: num(body.attempt), elapsedMs: num(body.elapsedMs), bytes: num(body.bytes), online: typeof body.online === "boolean" ? body.online : undefined,
    followUp: body.followUp === true, device: device(request.headers.get("user-agent")),
  }));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
