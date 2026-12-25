import { connection } from "next/server";
import { getRedis, key } from "@/lib/redis";

type Probe = { status: number; body: Record<string, unknown> };
/** One answer is good for half a minute, so asking again and again doesn't cost the database anything. */
const KEEP_MS = 30_000;
const answers = new WeakMap<object, { until: number; probe: Promise<Probe> }>();

// Writes a key to Redis and reads it back, so a deploy can prove its database actually works.
async function probe(redis: NonNullable<ReturnType<typeof getRedis>>): Promise<Probe> {
  const time = new Date().toISOString();
  try {
    // One key per probe, so overlapping probes from other servers can't read each other's value.
    const value = `${time}:${crypto.randomUUID()}`;
    const name = key(`health:ping:${value}`);
    await redis.set(name, value, { ex: 60 });
    const back = await redis.get<string>(name);
    await redis.del(name);
    const ok = back === value;
    return ok ? { status: 200, body: { ok, redis: true, time } } : { status: 503, body: { ok, redis: false, time, error: "Redis answered, but the value didn't come back." } };
  } catch {
    return { status: 503, body: { ok: false, redis: false, time, error: "Couldn't reach Redis." } };
  }
}

export async function GET() {
  await connection(); // always run at request time, never prerendered
  const redis = getRedis();
  const headers = { "cache-control": "no-store" };
  if (!redis) return Response.json({ ok: false, redis: false, time: new Date().toISOString(), error: "Redis isn't set up for this deployment." }, { status: 503, headers });
  let kept = answers.get(redis);
  if (!kept || kept.until <= Date.now()) answers.set(redis, kept = { until: Date.now() + KEEP_MS, probe: probe(redis) });
  const { status, body } = await kept.probe;
  return Response.json(body, { status, headers });
}
