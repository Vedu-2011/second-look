import { getRedis, key } from "./redis";
import type { CheckResult } from "./check-service";
import type { PillReading } from "./verdict-engine";
/** `check`: the check this first side belongs to, where every try leaves its note. */
/** `bottle`: the bottle the page said the pill is from. `note`: the note this photo left there (shared-notes.ts). */
export type SavedFlip = { result: CheckResult; check: string; bottle?: string; note?: string };
const memory = new Map<string, SavedFlip & { expires: number }>();
const ttl = 600;
function prune() {
  for (const [id, v] of memory) if (v.expires <= Date.now()) memory.delete(id);
  while (memory.size > 100) memory.delete(memory.keys().next().value!);
}
export async function saveFlip(result: CheckResult, check: string, bottle?: string, note?: string) {
  const id = crypto.randomUUID(), saved: SavedFlip = { result, check, ...(bottle ? { bottle } : {}), ...(note ? { note } : {}) };
  prune();
  memory.set(id, { ...saved, expires: Date.now() + ttl * 1000 });
  const redis = getRedis();
  if (redis)
    try {
      await redis.set(key(`flip:${id}`), saved, { ex: ttl });
    } catch {
      /* bounded local fallback */
    }
  return id;
}
export async function getFlip(id: string): Promise<SavedFlip | null> {
  prune();
  const local = memory.get(id);
  if (local) return { result: local.result, check: local.check, ...(local.bottle ? { bottle: local.bottle } : {}), ...(local.note ? { note: local.note } : {}) };
  const redis = getRedis();
  if (!redis) return null;
  try {
    const saved = await redis.get<SavedFlip>(key(`flip:${id}`));
    return saved?.result && saved.check ? saved : null;
  } catch {
    return null;
  }
}

/**
 * What one try at a check came to. The same check can be sent again, and its first photo continued more than once; each try
 * leaves its note. `read`: what its own photo showed, noted as soon as it was read, so it outlives an answer nobody got. `first`: it brought the first side. "asked": it ended with a question for the person, not with an answer.
 */
export type FlipNote = { try: string; at: number;
  /** The number the page gave this try. A try the page sent and nobody has a note of never told what it saw. */
  sent?: string; first?: true; end?: "red" | "open" | "fine" | "lost" | "asked"; red?: CheckResult; read?: PillReading };
const tries = new Map<string, { notes: Record<string, FlipNote>; expires: number }>();
/** As long as an answer is kept: a red the person never got to hear must still be there when they come back to it. */
const NOTES_TTL = 7 * 24 * 3600;
/** The notes of one check, for a photo of the same bottle. */
export async function flipNotes(id: string): Promise<{ notes: FlipNote[]; complete: boolean }> {
  const local = tries.get(id), mine = local && local.expires > Date.now() ? local.notes : {}, redis = getRedis();
  if (!redis) return { notes: Object.values(mine), complete: true };
  try {
    return { notes: Object.values({ ...(await redis.hgetall<Record<string, FlipNote>>(key(`flip-notes:${id}`))), ...mine }), complete: true };
  } catch {
    return { notes: Object.values(mine), complete: false };
  }
}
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
