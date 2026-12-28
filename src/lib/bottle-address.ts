// The page address says which bottle is being checked: a random number for the bottle, and the link of a red answer about it.
// So a reload, a visit to another page of this site or the Back button doesn't forget what was already found. This browser keeps
// the same two for a day, for a page that was opened without them: a new tab, a saved result, an address typed by hand.
// "It's another bottle" takes them out of both, and an old address can't bring them back.
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
export type BottleAddress = { bottle?: string; red?: string };
const part = (name: keyof BottleAddress, flags = "") => new RegExp(`(^#?|&)${name}=(${UUID})(?=&|$)`, flags);

export function readAddress(hash: string): BottleAddress {
  const bottle = part("bottle").exec(hash)?.[2], red = part("red").exec(hash)?.[2];
  return { ...(bottle ? { bottle } : {}), ...(red ? { red } : {}) };
}
/** The same address with these two in it. Whatever else it says (which check is open, a place on the page) stays in front. */
export function writeAddress(hash: string, { bottle, red }: BottleAddress): string {
  let own = hash.replace(/^#/, "");
  for (const name of ["bottle", "red"] as const) own = own.replace(part(name, "g"), "");
  const all = [own.replace(/^&+|&+$/g, ""), bottle ? `bottle=${bottle}` : "", red ? `red=${red}` : ""].filter(Boolean).join("&");
  return all ? `#${all}` : "";
}

/**
 * Where this browser keeps them, and how long. `held`: something about that bottle is still open. `sent`: photos that went out and
 * never brought an answer, a pour by its check number, one pill as "check/try". The server may not know of them either.
 */
const PLACE = "second-look-bottle";
export const REMEMBER_MS = 24 * 60 * 60 * 1000;
type Remembered = BottleAddress & { held?: boolean; sent?: string[] };
const SENT = new RegExp(`^(?:[0-9a-f]{32}|${UUID}/${UUID})$`), MAX_SENT = 40;
const whole = new RegExp(`^${UUID}$`), idOf = (value: unknown): string | undefined => (typeof value === "string" && whole.test(value) ? value : undefined);
/** A browser may refuse to keep anything. Then the page address is all there is, as before. */
function remembered(): Remembered {
  try {
    const found = JSON.parse(window.localStorage.getItem(PLACE) ?? "{}") as Record<string, unknown> | null, age = Date.now() - Number(found?.at);
    if (!(age < REMEMBER_MS)) return {};
    const bottle = idOf(found?.bottle), red = idOf(found?.red);
    const sent = Array.isArray(found?.sent) ? found.sent.filter((one): one is string => typeof one === "string" && SENT.test(one)).slice(-MAX_SENT) : [];
    return { ...(bottle ? { bottle } : {}), ...(red ? { red } : {}), ...(found?.held === true ? { held: true } : {}), ...(sent.length ? { sent } : {}) };
  } catch { return {}; }
}
function remember(held = false, change = (sent: string[]) => sent): void {
  const last = remembered(), same = Boolean(last.bottle) && last.bottle === kept.bottle;
  // A tab with a second bottle in it, about which nothing is known, doesn't push out one with a red or an open doubt.
  if (!same && !kept.red && !held && (last.red || last.held)) return;
  const sent = change((same && last.sent) || []).slice(-MAX_SENT);
  const next = { ...(kept.bottle ? { bottle: kept.bottle } : {}), ...(kept.red ? { red: kept.red } : {}), ...(held || (same && last.held) ? { held: true } : {}), ...(sent.length ? { sent } : {}), at: Date.now() };
  try { window.localStorage.setItem(PLACE, JSON.stringify(next)); } catch {}
}

let kept: BottleAddress = {};
const gone = new Set<string>();
const known = (found: BottleAddress): BottleAddress => ({ ...(found.bottle && !gone.has(found.bottle) ? { bottle: found.bottle } : {}), ...(found.red && !gone.has(found.red) ? { red: found.red } : {}) });
/** What this tab knows. With no bottle of its own it goes on with the one this browser saw last, and with the same bottle it learns of its red. */
function current(): BottleAddress {
  const own = { ...known(readAddress(window.location.hash)), ...kept }, last = known(remembered());
  if (!own.bottle && !own.red) return last;
  return !own.red && last.red && own.bottle && own.bottle === last.bottle ? { ...own, red: last.red } : own;
}

/** What is known now, put into the address again when a link or Back took it out. */
export function syncAddress(): void {
  if (typeof window === "undefined") return;
  const { hash, pathname, search } = window.location;
  kept = current();
  const next = writeAddress(hash, kept);
  if (next !== (hash === "#" ? "" : hash)) window.history.replaceState(window.history.state, "", next || pathname + search);
}
export const addressNow = (): BottleAddress => (typeof window === "undefined" ? {} : current());
/** The number of the bottle being checked. It is made with the first check that is sent. */
export function bottleNumber(): string {
  syncAddress();
  if (!kept.bottle) { kept = { ...kept, bottle: crypto.randomUUID() }; syncAddress(); }
  remember();
  return kept.bottle!;
}
export function keepRedLink(id: string): void { syncAddress(); if (kept.red && kept.red !== id) gone.add(kept.red); kept = { ...kept, red: id }; syncAddress(); remember(); }
/** Something seen on this bottle is still open. The server has it under the bottle's number, so that number is what must not get lost. */
export function keepHeld(): void { syncAddress(); if (kept.bottle) remember(true); }
/** A photo of this bottle goes out now. It stays on the list until its answer is here, also when the page is opened again. */
export function keepSent(one: string): void { bottleNumber(); remember(false, (sent) => [...sent.filter((other) => other !== one), one]); }
/** These told how they ended. */
export function dropSent(ended: (one: string) => boolean): void { syncAddress(); if (kept.bottle && remembered().bottle === kept.bottle) remember(false, (sent) => sent.filter((one) => !ended(one))); }
/** The photos of this bottle nobody heard the end of. */
export function stillSent(): string[] { const own = addressNow().bottle, last = typeof window === "undefined" ? {} : remembered(); return own && last.bottle === own ? (last.sent ?? []) : []; }
/** A saved page: its own id, the number of the bottle it is about, and what is known of that bottle when the page is opened. */
export type SavedPage = { id: string; bottle?: string; now: "red" | "doubt" | "new" };
/**
 * A check that starts from a saved page must know what was found in that bottle, on this phone or another one. A red or a doubt
 * goes along by itself; `asked`: the person chose to check this bottle again. What this browser has open itself is never pushed
 * out: then no check from here comes out fine either, until the person says it is another bottle.
 */
export function keepSavedPage({ id, bottle, now }: SavedPage, asked = false): void {
  const own = addressNow(), last = remembered(), red = now === "red" ? idOf(id) : undefined, theirs = idOf(bottle);
  if (theirs && own.bottle === theirs) { if (red && !own.red && !gone.has(red)) keepRedLink(red); else if (now === "doubt") keepHeld(); return; }
  if (own.red || (last.held && (!own.bottle || last.bottle === own.bottle))) return;
  if (!asked && (now === "new" || (theirs && gone.has(theirs)) || (red && gone.has(red)))) return;
  if (!theirs) { if (red && !own.bottle) { gone.delete(red); keepRedLink(red); } return; }
  gone.delete(theirs); if (red) gone.delete(red);
  kept = { bottle: theirs, ...(red ? { red } : {}) };
  syncAddress(); remember(now === "doubt");
}
/** Another bottle, and the person said so. */
export function forgetBottle(): void {
  syncAddress();
  const last = remembered(), mine = (last.bottle ?? last.red) === undefined || last.bottle === kept.bottle || (!last.bottle && last.red === kept.red);
  for (const id of [kept.bottle, kept.red, last.bottle, last.red]) if (id) gone.add(id);
  if (mine) try { window.localStorage.removeItem(PLACE); } catch {}
  kept = {}; syncAddress();
}
