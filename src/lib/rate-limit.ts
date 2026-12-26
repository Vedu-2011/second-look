import { getRedis, key } from "@/lib/redis";

const memory = new Map<string, { count: number; expires: number }>();
const dailyMemory = new Map<string, { count: number; expires: number }>();
export type LimitResult = { allowed: true; count: number } | { allowed: false; message: string; count: number };
export const bottleCheckUnits = (pills: number) => Math.max(1, Math.ceil(pills / 5));
const hourMessage = "You have reached the hourly limit. Please try again later.";
const visitorDayMessage = "You have reached today's limit. Please try again tomorrow.";
const dayMessage = "The checking service has reached today's limit. Please try again tomorrow.";

/** The most one bottle check can reserve. */
const MAX_CHECK_UNITS = 10;
/** Units one visitor can use in a day, so nobody can use up everyone's. */
export const VISITOR_DAY_UNITS = 60;
/**
 * The live site never counts in one server's memory: other servers wouldn't see it, and a restart would forget it.
 * No shared counter there means no reading, instead of a reading nobody counted.
 */
const uncounted = () => process.env.NODE_ENV === "production" && !getRedis();
const UNCOUNTED: LimitResult = { allowed: false, count: 0, message: "We couldn't reserve a check right now. Please try again shortly." };
const safeName = (visitor: string) => visitor.replace(/[^a-zA-Z0-9:._-]/g, "_").slice(0, 100) || "unknown";

// All counters are checked AND incremented in one transaction, including concurrent weighted reservations.
// With KEYS[4] (a check's shared reservation, phase 11g), ARGV[4] is the check's total: only what nobody in that check
// has paid for yet is charged, and the check's total is raised in the same transaction.
const RESERVE = `
local h = tonumber(redis.call('GET', KEYS[1]) or '0')
local d = tonumber(redis.call('GET', KEYS[2]) or '0')
local v = tonumber(redis.call('GET', KEYS[3]) or '0')
local n = tonumber(ARGV[1])
if KEYS[4] then
  redis.call('EXPIRE', KEYS[4], tonumber(ARGV[5]))
  n = tonumber(ARGV[4]) - tonumber(redis.call('HGET', KEYS[4], 'units') or '0')
  if n <= 0 then return {1,h,0} end
end
if h+n > 30 then return {0,h,1} end
if d+n > tonumber(ARGV[2]) then return {0,h,2} end
if v+n > tonumber(ARGV[3]) then return {0,h,3} end
h = redis.call('INCRBY', KEYS[1], n)
d = redis.call('INCRBY', KEYS[2], n)
redis.call('INCRBY', KEYS[3], n)
redis.call('EXPIRE', KEYS[1], 3600)
redis.call('EXPIRE', KEYS[2], 172800)
redis.call('EXPIRE', KEYS[3], 172800)
if KEYS[4] then redis.call('HSET', KEYS[4], 'units', tonumber(ARGV[4])) end
return {1,h,0}
`;
/**
 * Reserve check units for this visitor (the key from visitor.ts, never an address). With `check` (phase 11g: one check's id + photos), `units` is that check's total so
 * far, and only units no request of that check has paid for yet are charged, atomically with the limits.
 */
export async function consumeCheckLimit(visitor: string, units = 1, check?: string): Promise<LimitResult> {
  // A bottle can reserve 20 single reads + three piles and two whole-photo questions (5 each) + five second reads = 50 = 10 check units.
  // The previous four-unit guard predated pile reads and threw before the shared counters were checked.
  if (!Number.isInteger(units) || units < 1 || units > MAX_CHECK_UNITS) throw new Error("Invalid check reservation");
  const now = Date.now(), hour = Math.floor(now / 3_600_000), daily = new Date(now).toISOString().slice(0, 10);
  if (uncounted()) return UNCOUNTED;
  const cap = Number(process.env.DAILY_CHECK_CAP || 500);
  const dayCap = Number.isFinite(cap) && cap >= 0 ? Math.floor(cap) : 500;
  const name = safeName(visitor), hourKey = key(`rate:${name}:${hour}`), dayKey = key(`daily:${daily}`), visitorDayKey = key(`rate-day:${name}:${daily}`);
  const redis = getRedis();
  if (redis) {
    try {
      const [allowed, count, reason] = check
        ? await redis.eval<number[], [number, number, number]>(RESERVE, [hourKey, dayKey, visitorDayKey, paidKey(check)], [units, dayCap, VISITOR_DAY_UNITS, units, PAID_SECONDS])
        : await redis.eval<number[], [number, number, number]>(RESERVE, [hourKey, dayKey, visitorDayKey], [units, dayCap, VISITOR_DAY_UNITS]);
      return allowed === 1 ? { allowed: true, count } : { allowed: false, count, message: reason === 1 ? hourMessage : reason === 3 ? visitorDayMessage : dayMessage };
    } catch {
      // A local fallback here would bypass the shared cap across server instances.
      return UNCOUNTED;
    }
  }
  for (const map of [memory, dailyMemory]) for (const [k, v] of map) if (v.expires <= now) map.delete(k);
  const h = memory.get(hourKey)?.count ?? 0, d = dailyMemory.get(dayKey)?.count ?? 0, v = dailyMemory.get(visitorDayKey)?.count ?? 0;
  // No await between checking and incrementing: atomic within this local server instance.
  const shared = check ? paidEntry(paidKey(check)) : undefined, n = shared ? units - shared.units : units;
  if (n <= 0) return { allowed: true, count: h };
  if (h + n > 30) return { allowed: false, count: h, message: hourMessage };
  if (d + n > dayCap) return { allowed: false, count: h, message: dayMessage };
  if (v + n > VISITOR_DAY_UNITS) return { allowed: false, count: h, message: visitorDayMessage };
  memory.set(hourKey, { count: h + n, expires: (hour + 1) * 3_600_000 });
  dailyMemory.set(dayKey, { count: d + n, expires: now + 172_800_000 });
  dailyMemory.set(visitorDayKey, { count: v + n, expires: now + 172_800_000 });
  if (shared) shared.units = units;
  return { allowed: true, count: h + n };
}
export function clearRateLimitForTests() { memory.clear(); dailyMemory.clear(); noteMemory.clear(); full.clear(); }

// Opening and cutting up photos is free of AI but not of work, so it has its own count. Checked before a photo is even read.
export async function consumePreparationLimit(visitor: string): Promise<LimitResult> {
  const verdict = await count([["prepare", visitor, 30, MINUTE], ["prepare-day", visitor, 400, DAY]]);
  if (verdict === "ok") return { allowed: true, count: 1 };
  return { allowed: false, count: 0, message: verdict === "error" ? "We could not prepare a check right now. Please try again shortly." : verdict === 1 ? visitorDayMessage : "Please wait a minute before preparing another photo." };
}

// Phase 11g: after a failure on our side the browser resends the SAME check (same id, same photos). What that check
// already reserved is shared by all its requests for 15 minutes (keyed by a hash, never the photos), so a retry, even one
// overlapping the still-running original, never pays for the same units twice. Every step is atomic per check.
// One check gets 1 + 3 requests on shared quota; after that each request pays on its own.
const PAID_SECONDS = 15 * 60, SHARED_VISITS = 4;
const paidMemory = new Map<string, { units: number; visits: number; expires: number }>();
const paidKey = (photoHash: string) => key(`paid:${photoHash.replace(/[^a-f0-9]/g, "").slice(0, 64)}`);
const paidEntry = (k: string) => {
  const now = Date.now(), hit = paidMemory.get(k);
  if (hit && hit.expires > now) return hit;
  const fresh = { units: 0, visits: 0, expires: now + PAID_SECONDS * 1000 };
  paidMemory.set(k, fresh); return fresh;
};
/** Counts this request against the check. true = it shares the check's quota (the first request and up to 3 retries). */
export async function joinCheck(photoHash: string): Promise<boolean> {
  const redis = getRedis(), k = paidKey(photoHash);
  if (uncounted()) return false;
  if (redis) {
    try { return await redis.eval<[number], number>("local v=redis.call('HINCRBY',KEYS[1],'visits',1) redis.call('EXPIRE',KEYS[1],ARGV[1]) return v", [k], [PAID_SECONDS]) <= SHARED_VISITS; }
    catch { return false; }
  }
  return ++paidEntry(k).visits <= SHARED_VISITS;
}
/** Forget a check's reservation (diagnostics only). */
export async function releaseReservation(photoHash: string): Promise<void> {
  const redis = getRedis(), k = paidKey(photoHash);
  if (redis) { try { await redis.del(k); } catch {} return; }
  paidMemory.delete(k);
}
export function clearPaidForTests() { paidMemory.clear(); }

// Every other counter: one or more windows checked AND raised in one step, so a refused request raises none of them.
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
type Window = [name: string, who: string, limit: number, windowMs: number];
const COUNT = `
for i=1,#KEYS do if tonumber(redis.call('GET', KEYS[i]) or '0') + 1 > tonumber(ARGV[i*2-1]) then return i end end
for i=1,#KEYS do redis.call('INCR', KEYS[i]) redis.call('EXPIRE', KEYS[i], tonumber(ARGV[i*2])) end
return 0
`;
const noteMemory = new Map<string, { count: number; expires: number }>();
/** Counters already known to be full, so a visitor who keeps asking doesn't cost the database a command each time. */
const full = new Map<string, number>();
/** "ok", the index of the full window, or "error" (which callers treat as no). */
async function count(windows: Window[]): Promise<"ok" | "error" | number> {
  if (uncounted()) return "error";
  const now = Date.now(), redis = getRedis();
  const keys = windows.map(([name, who, , ms]) => key(`${name}:${safeName(who)}:${Math.floor(now / ms)}`));
  for (const [k, until] of full) if (until <= now) full.delete(k);
  const known = keys.findIndex((k) => full.has(k));
  if (known >= 0) return known;
  let hit: number;
  if (redis) {
    try {
      const answer = await redis.eval<number[], unknown>(COUNT, keys, windows.flatMap(([, , limit, ms]) => [limit, Math.ceil(ms / 500)]));
      if (typeof answer !== "number" || !Number.isInteger(answer) || answer < 0 || answer > keys.length) return "error";
      hit = answer - 1;
    } catch { return "error"; }
  } else {
    for (const [k, v] of noteMemory) if (v.expires <= now) noteMemory.delete(k);
    hit = keys.findIndex((k, i) => (noteMemory.get(k)?.count ?? 0) + 1 > windows[i][2]);
    if (hit < 0) keys.forEach((k, i) => noteMemory.set(k, { count: (noteMemory.get(k)?.count ?? 0) + 1, expires: now + 2 * windows[i][3] }));
  }
  if (hit < 0) return "ok";
  if (full.size < 5000) full.set(keys[hit], (Math.floor(now / windows[hit][3]) + 1) * windows[hit][3]);
  return hit;
}
const within = async (windows: Window[]) => (await count(windows)) === "ok";

// Phase 11g: browser failure notes are for diagnosis only; a few a minute is plenty, the rest aren't logged.
export const allowFailureNote = (visitor: string) => within([["note", visitor, 10, MINUTE], ["note-day", visitor, 100, DAY], ["note-all", "all", 60, MINUTE], ["note-all-day", "all", 1000, DAY]]);
// Phase 12: the first label photo of a check is read before the pills (it used to be read inside the check's
// minimum unit). Extra label photos count as a check unit each; this caps the first reads.
export const LABEL_READS_PER_HOUR = 12;
export const allowLabelRead = (visitor: string) => within([["label-read", visitor, LABEL_READS_PER_HOUR, HOUR], ["label-read-day", visitor, 40, DAY], ["label-read-all", "all", 500, DAY]]);
/** Typed checks cost no AI, but each asks the free FDA and NIH services for records. */
export const allowRecordLookup = (visitor: string) => within([["lookup", visitor, 10, MINUTE], ["lookup-day", visitor, 150, DAY], ["lookup-all", "all", 1500, DAY]]);
/** The last line on spending: every request to the AI company, retries included, whoever asked for it. */
export const DEFAULT_AI_CALLS_PER_DAY = 1500;
export function reserveAiCall(): Promise<boolean> {
  const cap = Number(process.env.DAILY_AI_CALL_CAP || DEFAULT_AI_CALLS_PER_DAY);
  return within([["ai-calls", "all", Number.isFinite(cap) && cap >= 0 ? Math.floor(cap) : DEFAULT_AI_CALLS_PER_DAY, DAY]]);
}
export function clearNotesForTests() { noteMemory.clear(); full.clear(); }
/** Units this visitor used this hour in the in-memory fallback (tests only). */
export function hourlyUsedForTests(ip: string) { return memory.get(key(`rate:${ip}:${Math.floor(Date.now() / 3_600_000)}`))?.count ?? 0; }
