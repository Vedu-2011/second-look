// Who is asking, for the limits only. The address itself is never kept: it becomes a keyed hash that changes every day.
import { createHmac } from "node:crypto";

/** One household or phone gets a whole IPv6 /64, so the last half can't be used to look like many visitors. */
export function visitorNetwork(address: string): string {
  const plain = address.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(plain);
  if (v4) return v4[1];
  if (!/^[0-9a-f:]+$/.test(plain) || !plain.includes(":")) return "unknown";
  const [head, tail] = plain.split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  if (groups.length !== 8) return "unknown";
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Vercel writes these two headers itself and replaces anything the visitor sent. Anywhere else nobody writes them for
 * us, so nothing the visitor sends is believed and everyone shares one count.
 */
function visitorAddress(request: { headers: Pick<Headers, "get"> }): string {
  if (!process.env.VERCEL) return "unknown";
  return visitorNetwork((request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-real-ip") || "").split(",")[0]);
}

/** The name a visitor has in our counters today. */
export function visitorKey(request: { headers: Pick<Headers, "get"> }, now = Date.now()): string {
  const network = visitorAddress(request);
  if (network === "unknown") return network;
  const secret = process.env.KV_REST_API_TOKEN || "local";
  return createHmac("sha256", secret).update(`second-look|${new Date(now).toISOString().slice(0, 10)}|${network}`).digest("hex").slice(0, 32);
}
