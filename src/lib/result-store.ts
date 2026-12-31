import { createHash, timingSafeEqual } from "node:crypto";
import { getRedis, key } from "@/lib/redis";
import type { CheckResult } from "@/lib/check-service";
import type { Explanation } from "@/lib/ai/guard";
import type { BottleNote } from "@/lib/bottle/earlier-photo";

/** `shelf`: where every check of this bottle leaves its notes, so the saved page can ask what came after it. */
export type StoredResult = { result: CheckResult; explanation: Explanation; createdAt: string; shelf?: string };
const memory = new Map<string, StoredResult>();
const RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Ids this server makes. Anything else never reaches the database. */
const isId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
/** One server's own copies, newest last, so a busy day can't fill its memory. */
const MEMORY_MAX = 200;
function remember<T>(map: Map<string, T>, id: string, value: T) {
  map.delete(id); map.set(id, value);
  while (map.size > MEMORY_MAX) map.delete(map.keys().next().value!);
}

function pruneExpired(now = Date.now()) {
  for (const [id, value] of memory) if (now - Date.parse(value.createdAt) >= RESULT_TTL_MS) memory.delete(id);
}

export async function saveResult(value: Omit<StoredResult, "createdAt">) {
  const id = crypto.randomUUID();
  const stored = { ...value, createdAt: new Date().toISOString() };
  pruneExpired();
  remember(memory, id, stored);
  const redis = getRedis();
  if (redis) {
    try { await redis.set(key(`result:${id}`), stored, { ex: 7 * 24 * 60 * 60 }); } catch { /* local fallback remains usable */ }
  }
  return id;
}

export async function getResult(id: string) {
  if (!isId(id)) return null;
  pruneExpired();
  const local = memory.get(id);
  if (local) return local;
  const redis = getRedis();
  if (!redis) return null;
  try { return await redis.get<StoredResult>(key(`result:${id}`)); } catch { return null; }
}

export function clearResultMemoryForTests() { memory.clear(); }

// Bottle results use a separate discriminator, preserving the original one-pill storage contract.
export type StoredBottleResult = { kind: "bottle"; result: import("./bottle/types").BottleResult; createdAt: string; continuationHash?: string; bottle?: BottlePlace };
/** Where a photo sits among the photos of one bottle: the bottle's first photo, the pile it shows, the photos it takes in. */
export type BottlePlace = { first: string; pile: string; after: string[]; /** Where every check of this bottle leaves its notes. */ shelf?: string };
const bottleMemory = new Map<string, StoredBottleResult>();

export function canContinueBottle(stored: StoredBottleResult, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token) || !stored.continuationHash) return false;
  const actual = createHash("sha256").update(token).digest();
  const expected = Buffer.from(stored.continuationHash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export async function saveBottleResult(value: import("./bottle/types").BottleResult, continuationToken?: string, id: string = crypto.randomUUID(), place?: BottlePlace) {
  // Allow-list the serialized result. Request-local crop buffers/photos cannot enter the store.
  const safeLabel = (label: CheckResult["label"]) => ({ ndc: label.ndc, drugName: label.drugName, strength: label.strength, form: label.form, isPrescriptionLabel: label.isPrescriptionLabel, ...(label.unclear ? { unclear: true as const } : {}), confidence: label.confidence ? { drugName: label.confidence.drugName, strength: label.confidence.strength, ndc: label.confidence.ndc, form: label.confidence.form } : undefined });
  const safePill = (pill: CheckResult["pill"]) => ({ imprintSides: pill.imprintSides, imprintConfidence: pill.imprintConfidence, colors: pill.colors, colorConfidence: pill.colorConfidence, shape: pill.shape, shapeConfidence: pill.shapeConfidence, form: pill.form, guess: pill.guess ? { drugName: pill.guess.drugName, strength: pill.guess.strength } : pill.guess, pillVisible: pill.pillVisible, multiplePills: pill.multiplePills, photoProblems: pill.photoProblems, scored: pill.scored, viewCount: pill.viewCount, viewConflict: pill.viewConflict, ...(pill.unclear ? { unclear: true as const } : {}), ...(pill.odd ? { odd: true as const } : {}) });
  const safeBox = (b: import("./bottle/types").NormalizedBox) => ({ x: b.x, y: b.y, width: b.width, height: b.height });
  const safeCheck = (r: CheckResult): CheckResult => ({
    verdict: r.verdict, expected: r.expected, expectedIsTypical: r.expectedIsTypical,
    matchedProduct: r.matchedProduct, identifiedAs: r.identifiedAs, labelTitle: r.labelTitle,
    features: r.features, evidence: r.evidence, reasons: r.reasons, productsCompared: r.productsCompared,
    matchingListings: r.matchingListings, identifiedListings: r.identifiedListings,
    label: safeLabel(r.label), pill: safePill(r.pill), labelProduct: r.labelProduct, labels: r.labels,
    checkedAt: r.checkedAt, timings: r.timings, ...(r.highlight ? { highlight: r.highlight } : {}),
  });
  const result: import("./bottle/types").BottleResult = {
    kind: "bottle", label: safeLabel(value.label), decision: { verdict: value.decision.verdict, title: value.decision.title, instruction: value.decision.instruction, matched: value.decision.matched, unreadable: value.decision.unreadable, flagged: value.decision.flagged, ...(value.decision.asks ? { asks: value.decision.asks } : {}), ...(value.decision.next ? { next: value.decision.next } : {}) },
    ...(value.clumps ? { clumps: value.clumps.map((c) => ({ kind: c.kind, box: safeBox(c.box), ...(c.minor ? { minor: true } : {}), ...(c.readAsOne ? { readAsOne: true } : {}), ...(c.noPill ? { noPill: true as const } : {}), ...(typeof c.relativeArea === "number" ? { relativeArea: Number(c.relativeArea) } : {}), ...(c.pile ? { pile: { read: Number(c.pile.read), count: Number(c.pile.count), countConfidence: Number(c.pile.countConfidence), mayBeHidden: Boolean(c.pile.mayBeHidden) } } : {}) })) } : {}),
    ...(value.followUp ? { followUp: { mode: value.followUp.mode, reread: value.followUp.reread, reused: value.followUp.reused, note: value.followUp.note } } : {}),
    ...(typeof value.highestNumber === "number" ? { highestNumber: Number(value.highestNumber) } : {}),
    // Earlier photos of other pills from the same bottle: ids this server issued, never photos.
    ...(value.photos?.length ? { photos: value.photos.filter((p) => /^[0-9a-f-]{36}$/i.test(p)).slice(0, 2) } : {}),
    image: { width: value.image.width, height: value.image.height },
    ...(value.strayPrint ? { strayPrint: true as const } : {}),
    ...(value.tookOut ? { tookOut: true as const } : {}),
    ...(value.earlier ? { earlier: { red: Boolean(value.earlier.red), question: Boolean(value.earlier.question), ...(value.earlier.unread ? { unread: true as const, ...(value.earlier.blank ? { blank: Number(value.earlier.blank) } : {}), ...(value.earlier.without ? { without: { blank: Number(value.earlier.without.blank), pills: Number(value.earlier.without.pills) } } : {}) } : {}), ...(value.earlier.held ? { held: true as const } : {}), pills: Number(value.earlier.pills) } } : {}),
    ...(value.looks ? { looks: value.looks.map(({ imprintSides, imprintConfidence, colors, shape, guess, odd }) => ({ imprintSides, imprintConfidence, colors, shape, ...(guess ? { guess: { drugName: guess.drugName, strength: guess.strength } } : {}), ...(odd ? { odd: true as const } : {}) })) } : {}),
    ...(value.unresolvedRegions ? { unresolvedRegions: value.unresolvedRegions } : {}),
    pills: value.pills.map((p) => ({ number: p.number, box: safeBox(p.box), result: safeCheck(p.result), ...(p.appearanceWarning ? { appearanceWarning: p.appearanceWarning } : {}),
      // Silhouette numbers only (size, shape, average color): needed to match pills after "Flip and snap again".
      ...(p.outline ? { outline: { cx: Number(p.outline.cx), cy: Number(p.outline.cy), angle: Number(p.outline.angle), length: Number(p.outline.length), width: Number(p.outline.width) } } : {}),
      ...(p.boxGuessed ? { boxGuessed: true } : {}),
      ...(p.fromRegion ? { fromRegion: true } : {}), ...(p.noPill ? { noPill: true as const } : {}),
      ...(p.features ? { features: { length: p.features.length, width: p.features.width, aspect: p.features.aspect, area: p.features.area, relativeArea: p.features.relativeArea, lab: [p.features.lab[0], p.features.lab[1], p.features.lab[2]] as [number, number, number] } } : {}),
      ...(p.consensus ? { consensus: { confirmedNumbers: p.consensus.confirmedNumbers, partialConsistent: p.consensus.partialConsistent } } : {}),
      ...(p.doubleRead ? { doubleRead: { agreed: p.doubleRead.agreed, ...(p.doubleRead.partial ? { partial: true } : {}), ...(p.doubleRead.failed ? { failed: true } : {}), firstConfidence: p.doubleRead.firstConfidence, secondConfidence: p.doubleRead.secondConfidence, firstImprint: p.doubleRead.firstImprint, secondImprint: p.doubleRead.secondImprint } } : {}),
      ...(p.carried ? { carried: true } : {}), ...(p.previousVerdict ? { previousVerdict: p.previousVerdict } : {}), ...(p.odd ? { odd: p.odd } : {}), ...(p.faceDown ? { faceDown: true } : {}), ...(p.reread ? { reread: true } : {}), ...(p.fromPile ? { fromPile: true } : {}), ...(p.openPrint ? { openPrint: true as const } : {}), ...(p.halves ? { halves: true as const } : {}), ...(p.aiFlag ? { aiFlag: true as const } : {}), ...(p.softened ? { softened: true as const } : {}), ...(p.shapeNote ? { shapeNote: true } : {}) })),
    checkedAt: value.checkedAt, elapsedMs: value.elapsedMs, usage: value.usage.map((u) => ({ model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, estimatedUsd: u.estimatedUsd })),
  };
  const stored: StoredBottleResult = JSON.parse(JSON.stringify({ kind: "bottle", result, createdAt: new Date().toISOString(), ...(continuationToken ? { continuationHash: createHash("sha256").update(continuationToken).digest("hex") } : {}), ...(place ? { bottle: place } : {}) }));
  for (const [k, v] of bottleMemory) if (Date.now() - Date.parse(v.createdAt) >= RESULT_TTL_MS) bottleMemory.delete(k);
  remember(bottleMemory, id, stored);
  const redis = getRedis();
  if (redis) { try { await redis.set(key(`bottle-result:${id}`), stored, { ex: RESULT_TTL_MS / 1000 }); } catch { /* local fallback */ } }
  return id;
}
export async function getBottleResult(id: string) {
  if (!isId(id)) return null;
  const local = bottleMemory.get(id);
  if (local && Date.now() - Date.parse(local.createdAt) < RESULT_TTL_MS) return local;
  bottleMemory.delete(id);
  const redis = getRedis();
  if (!redis) return null;
  try { return await redis.get<StoredBottleResult>(key(`bottle-result:${id}`)); } catch { return null; }
}

// What each photo of one bottle left open, together under the bottle's first photo, so a red can't be left behind by
// continuing an older photo again. One field per photo: two checks at the same moment can't overwrite each other.
const noteMemory = new Map<string, { notes: Record<string, BottleNote>; at: number }>();
/** "Being read" has a field of its own, so a slow write of it can never replace what the photo came to. */
const noteField = (note: BottleNote): string => (note.running ? `${note.id}:run` : note.id);
const latest = (saved: Record<string, BottleNote>): BottleNote[] => Object.values(saved).filter((n) => !n.running || !saved[n.id]);
/** Adds this photo's note, then returns every note of the bottle. `complete` is false when the database didn't answer. */
export async function noteBottlePhoto(first: string, note: BottleNote): Promise<{ notes: BottleNote[]; complete: boolean }> {
  for (const [k, v] of noteMemory) if (Date.now() - v.at >= RESULT_TTL_MS) noteMemory.delete(k);
  if (!note.running) note = { ...note, at: Date.now() };
  const field = noteField(note), mine = { ...noteMemory.get(first)?.notes, [field]: note };
  remember(noteMemory, first, { notes: mine, at: Date.now() });
  const redis = getRedis();
  if (!redis) return { notes: latest(mine), complete: true };
  try {
    const name = key(`bottle-notes:${first}`);
    await redis.hset(name, { [field]: note });
    await redis.expire(name, RESULT_TTL_MS / 1000);
    const saved = await redis.hgetall<Record<string, BottleNote>>(name);
    return { notes: latest({ ...saved, ...mine }), complete: Boolean(saved?.[field]) };
  } catch { return { notes: latest(mine), complete: false }; }
}
/** Every note under this name. Not `complete` when the database didn't answer. */
export async function bottleNotes(first: string): Promise<{ notes: BottleNote[]; complete: boolean }> {
  const mine = noteMemory.get(first), local = mine && Date.now() - mine.at < RESULT_TTL_MS ? mine.notes : {}, redis = getRedis();
  if (!redis) return { notes: latest(local), complete: true };
  try { return { notes: latest({ ...await redis.hgetall<Record<string, BottleNote>>(key(`bottle-notes:${first}`)), ...local }), complete: true }; } catch { return { notes: latest(local), complete: false }; }
}
export function clearBottleNotesForTests() { noteMemory.clear(); }

// Phase 12: the label readings of one check (up to three photos), held until the pills are checked. Readings only,
// never photos. Only the browser holding the token can add to it or use it. Each photo has a field of its own, so two
// photos read at the same moment can't overwrite each other, and one still being read is known about.
type LabelReading = import("./verdict-engine").LabelReading;
/** One label photo: being read (neither), read (`reading`), or not read after all (`failed`). */
export type LabelPart = { id: string; at: number; reading?: LabelReading; failed?: true };
export type LabelSession = { readings: LabelReading[]; createdAt: string; tokenHash: string; /** Photos sent, still being read. */ pending: number };
type LabelMeta = { createdAt: string; tokenHash: string };
const LABEL_TTL_SECONDS = 60 * 60;
/** Reading a label may take 60 seconds; after this the photo is not coming anymore. */
const LABEL_READ_MS = 75_000;
const labelMemory = new Map<string, LabelMeta & { parts: Record<string, LabelPart> }>();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const partsKey = (id: string) => key(`label-parts:${id}`);
export function canUseLabelSession(session: LabelSession, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const actual = Buffer.from(hashToken(token), "hex"), expected = Buffer.from(session.tokenHash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function labelSession({ createdAt, tokenHash }: LabelMeta, parts: readonly LabelPart[]): LabelSession {
  const read = parts.filter((p) => p.reading).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return { createdAt, tokenHash, readings: read.map((p) => p.reading!), pending: parts.filter((p) => !p.reading && !p.failed && Date.now() - p.at < LABEL_READ_MS).length };
}
/** The first label photo opens the session. */
export async function saveLabelSession(id: string, reading: LabelReading, token: string) {
  const meta: LabelMeta = { createdAt: new Date().toISOString(), tokenHash: hashToken(token) }, first: LabelPart = JSON.parse(JSON.stringify({ id: crypto.randomUUID(), at: Date.now(), reading }));
  for (const [k, v] of labelMemory) if (Date.now() - Date.parse(v.createdAt) >= LABEL_TTL_SECONDS * 1000) labelMemory.delete(k);
  remember(labelMemory, id, { ...meta, parts: { [first.id]: first } });
  const redis = getRedis();
  if (redis) {
    try {
      await redis.hset(partsKey(id), { [first.id]: first });
      await redis.expire(partsKey(id), LABEL_TTL_SECONDS);
      await redis.set(key(`label:${id}`), meta, { ex: LABEL_TTL_SECONDS });
    } catch { /* without the database the next step says the reading has expired */ }
  }
}
/** Adds or replaces one photo's field. Returns the session as it is then, or null when it can't be known. */
export async function noteLabelPart(id: string, part: LabelPart): Promise<LabelSession | null> {
  const clean: LabelPart = JSON.parse(JSON.stringify(part)), local = labelMemory.get(id), redis = getRedis();
  if (local) local.parts = { ...local.parts, [part.id]: clean };
  if (redis) { try { await redis.hset(partsKey(id), { [part.id]: clean }); await redis.expire(partsKey(id), LABEL_TTL_SECONDS); } catch { return null; } }
  return getLabelSession(id);
}
/** With a database, only what the database says counts: this server may not know about a photo another one read. */
export async function getLabelSession(id: string): Promise<LabelSession | null> {
  if (!isId(id)) return null;
  const redis = getRedis();
  if (redis) {
    try {
      const [meta, parts] = await Promise.all([redis.get<LabelMeta>(key(`label:${id}`)), redis.hgetall<Record<string, LabelPart>>(partsKey(id))]);
      return meta && parts ? labelSession(meta, Object.values(parts)) : null;
    } catch { return null; }
  }
  const local = labelMemory.get(id);
  if (local && Date.now() - Date.parse(local.createdAt) < LABEL_TTL_SECONDS * 1000) return labelSession(local, Object.values(local.parts));
  labelMemory.delete(id);
  return null;
}
export function clearLabelSessionsForTests() { labelMemory.clear(); }
