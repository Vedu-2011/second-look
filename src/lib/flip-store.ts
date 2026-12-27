import { getRedis, key } from "./redis";
import type { CheckResult } from "./check-service";
const memory = new Map<string, { result: CheckResult; expires: number }>();
const ttl = 600;
function prune() {
  for (const [id, v] of memory) if (v.expires <= Date.now()) memory.delete(id);
  while (memory.size > 100) memory.delete(memory.keys().next().value!);
}
export async function saveFlip(result: CheckResult) {
  const id = crypto.randomUUID();
  prune();
  memory.set(id, { result, expires: Date.now() + ttl * 1000 });
  const redis = getRedis();
  if (redis)
    try {
      await redis.set(key(`flip:${id}`), result, { ex: ttl });
    } catch {
      /* bounded local fallback */
    }
  return id;
}
export async function getFlip(id: string): Promise<CheckResult | null> {
  prune();
  const local = memory.get(id);
  if (local) return local.result;
  const redis = getRedis();
  if (!redis) return null;
  try {
    return await redis.get<CheckResult>(key(`flip:${id}`));
  } catch {
    return null;
  }
}

/** What one try at finishing a check came to. The first photo can be continued more than once, and each try leaves its note. */
export type FlipNote = { try: string; at: number; end?: "red" | "open" | "fine" | "lost"; red?: CheckResult };
const tries = new Map<string, { notes: Record<string, FlipNote>; expires: number }>();
/** Longer than the reading itself, so the notes are never gone before it. */
const NOTES_TTL = ttl * 2;
/** Adds or replaces this try's note, then returns every note of that first photo. `complete` is false when the database didn't answer. */
export async function noteFlip(id: string, note: FlipNote): Promise<{ notes: FlipNote[]; complete: boolean }> {
  for (const [k, v] of tries) if (v.expires <= Date.now()) tries.delete(k);
  const mine = { ...tries.get(id)?.notes, [note.try]: note };
  tries.delete(id);
  while (tries.size >= 100) tries.delete(tries.keys().next().value!);
  tries.set(id, { notes: mine, expires: Date.now() + NOTES_TTL * 1000 });
  const redis = getRedis();
  if (!redis) return { notes: Object.values(mine), complete: true };
  try {
    const name = key(`flip-notes:${id}`);
    await redis.hset(name, { [note.try]: note });
    await redis.expire(name, NOTES_TTL);
    const saved = await redis.hgetall<Record<string, FlipNote>>(name);
    return { notes: Object.values({ ...saved, ...mine }), complete: Boolean(saved?.[note.try]) };
  } catch {
    return { notes: Object.values(mine), complete: false };
  }
}
