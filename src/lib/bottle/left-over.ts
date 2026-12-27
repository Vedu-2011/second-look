// A second look at what the pill finder left on the table. Its cutoff comes from the pills that stand out most, so a dark
// pill beside white ones on a dark cloth can fall under it. This pass uses a low, fixed cutoff on the places no object
// covers, and keeps only what is as big and as solid as a pill, with an edge around it. What it finds is one more spot to
// circle and read, never a reason to call anything fine.

type Spot = { pixels: Int32Array };
type Found = { width: number; height: number; distances: Float32Array; taken: readonly Spot[]; typical: number };

/** How far from the background color (Lab) a pixel has to be, and how many times the background's own unevenness. */
const FAR = 8, OVER_NOISE = 2.5;
/** Size in typical pills, length to width, how well it fills the ellipse of its own spread, and inside against just outside. */
const SMALLEST = 0.2, LARGEST = 3, LONGEST = 4.3, SOLID = 0.88, EDGE = 1.8;
/** A side of a pill in the shade, or its shadow, lies along that pill. */
const ALONG_ANOTHER = 0.2;
const GROW = 0.1, MIN_GROW = 3, NOISE_SHARE = 0.9;

const around = (i: number, w: number, n: number) => { const x = i % w; return [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i + w < n ? i + w : -1]; };

function grown({ width: w, height: h, taken }: Found, by: number): Uint8Array {
  const n = w * h, out = new Uint8Array(n);
  let ring: number[] = [];
  for (const spot of taken) for (const i of spot.pixels) if (!out[i]) { out[i] = 1; ring.push(i); }
  for (let step = 0; step < by; step++) {
    const next: number[] = [];
    for (const i of ring) for (const j of around(i, w, n)) if (j >= 0 && !out[j]) { out[j] = 1; next.push(j); }
    ring = next;
  }
  return out;
}
/** The mean of each pixel and the eight around it: grain in the photo is not an edge. */
function smoothed(d: Float32Array, w: number, h: number): Float32Array {
  const out = Float32Array.from(d);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += d[(y + dy) * w + x + dx];
    out[y * w + x] = sum / 9;
  }
  return out;
}
function pillLike(pixels: Int32Array, far: Float32Array, covered: Uint8Array, w: number, h: number, step: number): boolean {
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, inside = 0;
  const own = new Set(pixels);
  for (const i of pixels) { const x = i % w, y = Math.floor(i / w); sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; inside += far[i]; }
  const c = pixels.length, mx = sx / c, my = sy / c, vxx = sxx / c - mx * mx, vyy = syy / c - my * my, vxy = sxy / c - mx * my;
  const spread = Math.hypot((vxx - vyy) / 2, vxy), major = (vxx + vyy) / 2 + spread, minor = Math.max(0.25, (vxx + vyy) / 2 - spread);
  if (Math.sqrt(major / minor) > LONGEST || c / (4 * Math.PI * Math.sqrt(major * minor)) < SOLID) return false;
  let outside = 0, count = 0, along = 0, rim = 0;
  for (const i of pixels) {
    for (const j of around(i, w, w * h)) if (j >= 0 && !own.has(j)) { rim++; if (covered[j]) along++; }
    const x = i % w, y = Math.floor(i / w);
    for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const X = x + dx, Y = y + dy, j = Y * w + X;
      if (X >= 0 && Y >= 0 && X < w && Y < h && !own.has(j) && !covered[j]) { outside += far[j]; count++; }
    }
  }
  return along <= rim * ALONG_ANOTHER && count > 0 && inside / c > EDGE * (outside / count);
}

/** Pill-sized things that stand out from the background a little, on places none of the found objects covers. */
export function leftOver(found: Found): Int32Array[] {
  const { width: w, height: h, typical } = found, n = w * h;
  if (!typical) return [];
  const step = Math.max(MIN_GROW, Math.round(Math.sqrt(typical) * GROW)), covered = grown(found, step), far = smoothed(found.distances, w, h);
  const free: number[] = [];
  for (let i = 0; i < n; i += 7) if (!covered[i]) free.push(far[i]);
  if (!free.length) return [];
  free.sort((a, b) => a - b);
  const cutoff = Math.max(FAR, OVER_NOISE * free[Math.floor((free.length - 1) * NOISE_SHARE)]);
  const seen = new Uint8Array(n), queue = new Int32Array(n), out: Int32Array[] = [];
  for (let seed = 0; seed < n; seed++) {
    if (seen[seed] || covered[seed] || far[seed] <= cutoff) continue;
    let head = 0, tail = 1; queue[0] = seed; seen[seed] = 1;
    while (head < tail) for (const j of around(queue[head++], w, n)) if (j >= 0 && !seen[j] && !covered[j] && far[j] > cutoff) { seen[j] = 1; queue[tail++] = j; }
    if (tail < typical * SMALLEST || tail > typical * LARGEST) continue;
    const pixels = queue.slice(0, tail);
    if (pillLike(pixels, far, covered, w, h, step)) out.push(pixels);
  }
  return out;
}
