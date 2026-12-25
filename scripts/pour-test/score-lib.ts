// The scoring rules from research/pour/PROTOCOL.md, as pure functions. No AI and no network.
import type { KeyPill, KeyPour } from "./common";
import type { PlainAnswer } from "./plain-prompt";

/** What one key pill was told. "missed" = never listed, or inside a circle marked "Not read". */
export type Told = "red" | "fine" | "cantTell" | "missed";
export type Usage = { input: number; output: number };
export type AppPill = { box: { x: number; y: number; width: number; height: number }; state: string };
export type AppRow = { id: string; seconds: number; resumed: boolean; usage: Usage[]; retake?: string; pills?: AppPill[] };
export type PlainRow = { id: string; seconds: number; usage: Usage[]; answer: PlainAnswer | null };
/** told[i] belongs to key pill i. listed = pills it reported. extraRed = red marks that sit on no pill. */
export type Scored = { id: string; told: Told[]; listed: number; extraRed: number; seconds: number | null; usd: number };
export type Range = { k: number; n: number; rate: number; low: number; high: number };

const STATE: Readonly<Record<string, Told>> = { mismatch: "red", match: "fine", looksLike: "fine", unsure: "cantTell", odd: "cantTell", faceDown: "cantTell" };
const RANK: readonly Told[] = ["red", "cantTell", "fine", "missed"];
/** A plain-AI point may be this far from the pill's middle, as a share of the photo's width. */
export const POINT_LIMIT = 0.15;
const middle = ([x, y, w, h]: KeyPill["box"]): [number, number] => [x + w / 2, y + h / 2];

export function scoreApp(pour: KeyPour, row: AppRow, size: { width: number; height: number }, usdOf: (i: number, o: number) => number): Scored {
  const marks: Told[][] = pour.pills.map(() => []);
  let extraRed = 0;
  for (const pill of row.pills ?? []) {
    const told = STATE[pill.state];
    if (!told) throw new Error(`${row.id}: unknown state ${pill.state}`);
    const x = (pill.box.x + pill.box.width / 2) * size.width, y = (pill.box.y + pill.box.height / 2) * size.height;
    const hits = pour.pills.map((k, i) => ({ i, box: k.box, far: Math.hypot(middle(k.box)[0] - x, middle(k.box)[1] - y) }))
      .filter(({ box: [a, b, w, h] }) => x >= a && x <= a + w && y >= b && y <= b + h).sort((a, b) => a.far - b.far);
    if (hits[0]) marks[hits[0].i].push(told);
    else if (told === "red") extraRed++;
  }
  return { id: row.id, told: marks.map((m) => RANK.find((t) => m.includes(t)) ?? "missed"), listed: row.pills?.length ?? 0, extraRed,
    seconds: row.resumed ? null : row.seconds, usd: row.usage.reduce((s, u) => s + usdOf(u.input, u.output), 0) };
}

/** One point per pill, most pairs first, then the smallest total distance (exact, over subsets of the key pills). */
export function pairPoints(points: readonly [number, number][], targets: readonly [number, number][], limit: number): number[] {
  type Best = { cost: number; pairs: number[] };
  const bigger = limit * (targets.length + 1);
  let states = new Map<number, Best>([[0, { cost: 0, pairs: [] }]]);
  for (const [x, y] of points) {
    const next = new Map<number, Best>();
    const offer = (mask: number, best: Best): void => { const old = next.get(mask); if (!old || best.cost < old.cost) next.set(mask, best); };
    for (const [mask, best] of states) {
      offer(mask, { cost: best.cost + bigger, pairs: [...best.pairs, -1] });
      targets.forEach(([a, b], i) => {
        const far = Math.hypot(a - x, b - y);
        if (!(mask & (1 << i)) && far <= limit) offer(mask | (1 << i), { cost: best.cost + far, pairs: [...best.pairs, i] });
      });
    }
    states = next;
  }
  return [...states.values()].reduce((a, b) => (b.cost < a.cost ? b : a)).pairs;
}

const PLAIN: Readonly<Record<string, Told>> = { does_not_match: "red", matches: "fine", cant_tell: "cantTell" };
export function scorePlain(pour: KeyPour, row: PlainRow, size: { width: number; height: number }, usdOf: (i: number, o: number) => number): Scored {
  const pills = row.answer?.pills ?? [], cost = row.usage.reduce((s, u) => s + usdOf(u.input, u.output), 0);
  const base = { id: row.id, listed: pills.length, seconds: row.seconds, usd: cost };
  // No usable answer means the whole pour is "can't tell", the kindest fair reading of silence.
  if (!row.answer) return { ...base, told: pour.pills.map(() => "cantTell"), extraRed: 0 };
  const pairs = pairPoints(pills.map((p) => [p.x * size.width, p.y * size.height]), pour.pills.map((k) => middle(k.box)), POINT_LIMIT * size.width);
  const told: Told[] = pour.pills.map((_, i) => { const at = pairs.indexOf(i); return at < 0 ? "missed" : PLAIN[pills[at].answer]; });
  return { ...base, told, extraRed: pills.filter((p, at) => pairs[at] < 0 && p.answer === "does_not_match").length };
}

export function wilson(k: number, n: number): Range {
  if (!n) return { k, n, rate: 0, low: 0, high: 1 };
  const z = 1.959964, p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, h = (z / d) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { k, n, rate: p, low: k === 0 ? 0 : Math.max(0, c - h), high: k === n ? 1 : Math.min(1, c + h) };
}
/** Nearest-rank percentile. */
export const percentile = (values: readonly number[], q: number): number => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * values.length) - 1)] ?? NaN;
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Pills in one pour share a photo and a medicine, so whole pours are redrawn, never single pills. */
export function byPour(groups: readonly { k: number; n: number }[], seed: number, times = 10_000): Range {
  const next = random(seed), k = groups.reduce((s, g) => s + g.k, 0), n = groups.reduce((s, g) => s + g.n, 0);
  // Redrawing "never" or "always" gives a range of zero width. Then the pours themselves are the only honest count.
  if (k === 0 || k === n) { const w = wilson(k === 0 ? 0 : groups.length, groups.length); return { k, n, rate: n ? k / n : 0, low: w.low, high: w.high }; }
  const rates = Array.from({ length: times }, () => {
    let a = 0, b = 0;
    for (let i = 0; i < groups.length; i++) { const g = groups[Math.floor(next() * groups.length)]; a += g.k; b += g.n; }
    return b ? a / b : 0;
  });
  return { k, n, rate: n ? k / n : 0, low: percentile(rates, 0.025), high: percentile(rates, 0.975) };
}

export type Row = { name: string; range: Range; method: "Wilson" | "redrawn by pour" };
/** Every row of the table for one column. */
export function table(pours: readonly KeyPour[], scored: readonly Scored[], seed: number): Row[] {
  const by = new Map(scored.map((s) => [s.id, s])), all = pours.map((p) => ({ p, s: by.get(p.id)! }));
  if (all.some(({ s }) => !s)) throw new Error("a pour has no saved answer");
  const wrong = all.filter(({ p }) => p.kind !== "none"), clean = all.filter(({ p }) => p.kind === "none");
  const wrongTold = ({ p, s }: (typeof all)[number]): Told => s.told[p.pills.findIndex((k) => k.role === "wrong")];
  const flagged = ({ s }: (typeof all)[number]): boolean => s.extraRed > 0 || s.told.includes("red");
  const share = (name: string, set: typeof all, test: (r: (typeof all)[number]) => boolean): Row => ({ name, range: wilson(set.filter(test).length, set.length), method: "Wilson" });
  const right = (name: string, told: Told): Row => ({ name, method: "redrawn by pour", range: byPour(all.map(({ p, s }) => ({
    k: p.pills.filter((k, i) => k.role === "right" && s.told[i] === told).length, n: p.pills.filter((k) => k.role === "right").length })), seed) });
  const only = (kind: KeyPour["kind"]): typeof all => all.filter(({ p }) => p.kind === kind);
  return [
    share("Wrong pill ringed red", wrong, (r) => wrongTold(r) === "red"),
    share("Wrong pill called fine", wrong, (r) => wrongTold(r) === "fine"),
    share("Wrong pill \"can't tell\"", wrong, (r) => wrongTold(r) === "cantTell"),
    share("Wrong pill never read or found", wrong, (r) => wrongTold(r) === "missed"),
    share("Look-alike wrong pill ringed red", only("alike"), (r) => wrongTold(r) === "red"),
    share("Look-alike wrong pill called fine", only("alike"), (r) => wrongTold(r) === "fine"),
    share("Different-looking wrong pill ringed red", only("different"), (r) => wrongTold(r) === "red"),
    share("Different-looking wrong pill called fine", only("different"), (r) => wrongTold(r) === "fine"),
    right("Right pills falsely ringed red", "red"), right("Right pills \"can't tell\"", "cantTell"),
    right("Right pills called fine", "fine"), right("Right pills never read or found", "missed"),
    share("Pours with the right pill count", all, ({ p, s }) => s.listed === p.pills.length),
    share("Wrong pour: at least one red mark anywhere", wrong, flagged),
    share("Clean pour: at least one red mark (false alarm)", clean, flagged),
  ];
}
