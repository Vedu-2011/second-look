// Checks every POST route makes before it reads anything.

/** Another website's page can't spend our readings through a visitor's browser. Tools that send no such header still work. */
export function crossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (!site || site === "same-origin" || site === "none") return null;
  return Response.json({ error: "Please use Second Look's own page for this." }, { status: 403, headers: { "cache-control": "no-store" } });
}

export class BodyError extends Error {
  constructor(public status: 400 | 413 | 415) { super(`body ${status}`); this.name = "BodyError"; }
}

/** Reads a JSON body, counting the bytes as they arrive instead of trusting Content-Length. */
export async function boundedJson(request: Request, maxBytes: number): Promise<unknown> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) throw new BodyError(415);
  if (Number(request.headers.get("content-length") || 0) > maxBytes) throw new BodyError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new BodyError(400);
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > maxBytes) { await reader.cancel().catch(() => {}); throw new BodyError(413); }
    chunks.push(part.value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BodyError(400); }
}

/** What went wrong, for our logs: the kind of error and where in our code. Messages can carry label text, so they stay out. */
export function errorKind(error: unknown): { name: string; code?: string; status?: number; at?: string[] } {
  if (!(error instanceof Error)) return { name: "UnknownError" };
  const { code, status } = error as { code?: unknown; status?: unknown };
  const at = (error.stack ?? "").replace(error.message, "").split("\n").filter((l) => /^\s+at .+:\d+:\d+\)?$/.test(l)).slice(0, 4).map((l) => l.trim().slice(0, 200));
  return { name: error.name.replace(/[^\w]/g, "").slice(0, 40), ...(typeof code === "string" && /^[\w-]{1,40}$/.test(code) ? { code } : {}), ...(typeof status === "number" ? { status } : {}), ...(at.length ? { at } : {}) };
}
