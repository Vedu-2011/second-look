// The page address says which bottle is being checked: a random number for the bottle, and the link of a red answer about it.
// So a reload, a visit to another page of this site or the Back button doesn't forget what was already found. This browser keeps
// a record of its own for every bottle number for a day, for a page that was opened without them: a new tab, an address typed by
// hand. A saved page from another phone brings a second number for what may be the same bottle. Then both numbers go along with
// every check, and neither pushes the other out. "It's another bottle" takes them out of the address and the records, and an old
// address can't bring them back.
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
/** `also`: the other numbers this bottle goes by. */
export type BottleAddress = { bottle?: string; also?: string[]; red?: string };
const part = (name: "bottle" | "with" | "red", flags = "") => new RegExp(`(^#?|&)${name}=(${name === "with" ? `${UUID}(?:\\.${UUID})*` : UUID})(?=&|$)`, flags);

export function readAddress(hash: string): BottleAddress {
  const [bottle, also, red] = (["bottle", "with", "red"] as const).map((name) => part(name).exec(hash)?.[2]);
  return { ...(bottle ? { bottle } : {}), ...(also ? { also: also.split(".") } : {}), ...(red ? { red } : {}) };
}
/** The same address with these in it. Whatever else it says (which check is open, a place on the page) stays in front. */
export function writeAddress(hash: string, { bottle, also, red }: BottleAddress): string {
  let own = hash.replace(/^#/, "");
  for (const name of ["bottle", "with", "red"] as const) own = own.replace(part(name, "g"), "");
  const all = [own.replace(/^&+|&+$/g, ""), bottle ? `bottle=${bottle}` : "", also?.length ? `with=${also.join(".")}` : "", red ? `red=${red}` : ""].filter(Boolean).join("&");
  return all ? `#${all}` : "";
}

/**
 * Where this browser keeps them, and how long: one record for each bottle number. `set`: the numbers that are checked as one bottle
 * share it. `red`: the link of a red answer. `sent`: photos that went out and never brought an answer, a pour by its check number,
 * one pill as "check/try"; the server may not know of them either. `saved`: a saved page was opened, and its number is one of the set.
 * `found`: when a check of this number last came to each of these, on any screen and in any tab. `left`: the person went on to another
 * bottle. Only what was wrong, and `sent`, is still kept then, for a tab that has this bottle open, maybe asleep. No new tab takes it over.
 */
const PLACE = "second-look-bottle";
export const REMEMBER_MS = 24 * 60 * 60 * 1000;
/** A red, a doubt that a later photo can't take back, an answer that was only "can't tell", and when the last check that ended fine was started. */
const FOUND = ["red", "held", "unsure", "fine"] as const;
type Found = Partial<Record<(typeof FOUND)[number], number>>;
type BottleRecord = { set: string; red?: string; sent?: string[]; saved?: true; found?: Found; left?: true; at: number };
type Records = Record<string, BottleRecord>;
const SENT = new RegExp(`^(?:[0-9a-f]{32}|${UUID}/${UUID})$`), MAX_SENT = 40;
/**
 * This bottle's own number and 20 others, which is all the server takes in. What a check finds is told under every one of them. A
 * page opened now is about the pills in the person's hand, so its number goes next to the first; the ones not opened for longest
 * are left out. With more than 8 others the server says it can't tell, so the ones left out can't make anything fine.
 */
const MAX_NUMBERS = 21;
const whole = new RegExp(`^${UUID}$`), idOf = (value: unknown): string | undefined => (typeof value === "string" && whole.test(value) ? value : undefined);
/** The later time of each. Two tabs can both write, and neither takes away what the other knows. */
const both = (a: Found | undefined, b: Found | undefined): Found => Object.fromEntries(FOUND.flatMap((what) => { const at = Math.max(Number(a?.[what]) || 0, Number(b?.[what]) || 0); return at ? [[what, at]] : []; }));
/** A browser may refuse to keep anything. Then the page address is all there is, as before. */
function records(): Records {
  const all: Records = {};
  try {
    const found = JSON.parse(window.localStorage.getItem(PLACE) ?? "{}") as Record<string, Record<string, unknown> | null> | null;
    for (const [number, one] of Object.entries(found ?? {})) {
      const at = Number(one?.at);
      if (!idOf(number) || !(Date.now() - at < REMEMBER_MS)) continue;
      const red = idOf(one?.red), sent = Array.isArray(one?.sent) ? one.sent.filter((each): each is string => typeof each === "string" && SENT.test(each)).slice(-MAX_SENT) : [], found = both(one?.found as Found | undefined, undefined);
      all[number] = { set: idOf(one?.set) ?? number, ...(red ? { red } : {}), ...(sent.length ? { sent } : {}), ...(one?.saved === true ? { saved: true } : {}), ...(Object.keys(found).length ? { found } : {}), ...(one?.left === true ? { left: true } : {}), at };
    }
  } catch {}
  return all;
}
function write(all: Records): void {
  try { if (Object.keys(all).length) window.localStorage.setItem(PLACE, JSON.stringify(all)); else window.localStorage.removeItem(PLACE); } catch {}
}

/** What this tab knows. The first number is the one its checks are noted under. */
type Kept = { bottles: string[]; red?: string; saved?: boolean };
let kept: Kept = { bottles: [] };
/**
 * The bottle this tab itself is on, for an address typed anew in the same tab: another tab may have gone on to another bottle since,
 * and then the records say nothing of this one. It ends with the tab. A browser that refuses to keep anything still has the tab's name,
 * which the browser clears when the tab goes to another site.
 */
const TAB = "second-look-tab";
function tabKeeps(value: string | null): void {
  let refused = true;
  try { if (value) window.sessionStorage.setItem(TAB, value); else window.sessionStorage.removeItem(TAB); refused = false; } catch {}
  // One place at a time, so nothing old is left in the other. A full storage refuses a new note and still has the one before it.
  try { if (value && refused) window.name = TAB + value; else if (window.name.startsWith(TAB)) window.name = ""; } catch {}
}
function tabKept(): Kept {
  let text: string | null = null;
  try { if (window.name.startsWith(TAB)) text = window.name.slice(TAB.length); } catch {}
  try { text ??= window.sessionStorage.getItem(TAB); } catch {}
  try {
    const found = JSON.parse(text ?? "{}") as Record<string, unknown> | null, red = idOf(found?.red);
    if (!(Date.now() - Number(found?.at) < REMEMBER_MS)) return { bottles: [] };
    return { bottles: Array.isArray(found?.bottles) ? found.bottles.flatMap((one) => idOf(one) ?? []) : [], ...(red ? { red } : {}), ...(found?.saved === true ? { saved: true } : {}) };
  } catch { return { bottles: [] }; }
}
const gone = new Set<string>();
/** What this tab was told itself, for a browser that keeps nothing. */
const told: Record<string, Found> = {};
/** The newest first, and of each set the number its checks are noted under. */
const inOrder = (all: Records): string[] => Object.entries(all).sort((a, b) => b[1].at - a[1].at).flatMap(([number, { set }]) => (all[set] ? [set, number] : [number]));
/**
 * What this tab knows, with what this browser's records say about the same bottle. A tab without a bottle this browser knows can't
 * say which one its pills are from, so it goes on with all of them: a doubt about any counts until the person says it is another bottle.
 */
function current(): Kept {
  const here = readAddress(window.location.hash), all = records(), numbers = inOrder(all);
  // The tab's own bottle only adds to what an address without one takes in, so another bottle's red still counts there too.
  const tab = kept.bottles.length || here.bottle ? { bottles: [] } : tabKept();
  const own = [...kept.bottles, ...(here.bottle ? [here.bottle] : []), ...(here.also ?? [])];
  const sets = new Set(own.flatMap((one) => (all[one] ? [all[one].set] : []))), any = !kept.bottles.length && !sets.size;
  const bottles = [...new Set([...own, ...tab.bottles, ...numbers.filter((one) => (any ? !all[one].left : sets.has(all[one].set)))])].filter((one) => !gone.has(one));
  const red = [kept.red, here.red, tab.red, ...bottles.map((one) => all[one]?.red)].find((one) => one && !gone.has(one));
  return { bottles: bottles.slice(0, MAX_NUMBERS), ...(red ? { red } : {}), ...(kept.saved || tab.saved || bottles.some((one) => all[one]?.saved) ? { saved: true } : {}) };
}
/** Writes this bottle's records again, one for each of its numbers. From here on they are one set. The records of other bottles stay as they are. */
function remember(change = (sent: string[]) => sent): void {
  const all = records(), [first] = kept.bottles, at = Date.now();
  if (!first) return;
  const sets = new Set(kept.bottles.flatMap((one) => (all[one] ? [all[one].set] : []))), mine: Records = {};
  for (const one of new Set([...kept.bottles, ...Object.keys(all).filter((each) => sets.has(all[each].set))])) {
    const sent = change(all[one]?.sent ?? []), found = both(all[one]?.found, told[one]);
    mine[one] = { set: first, ...(one === first && kept.red ? { red: kept.red } : {}), ...(sent.length ? { sent: sent.slice(-MAX_SENT) } : {}), ...(kept.saved ? { saved: true } : {}), ...(Object.keys(found).length ? { found } : {}), at };
  }
  // In this tab's order, which is what a new tab starts with.
  write({ ...mine, ...Object.fromEntries(Object.entries(all).filter(([one]) => !mine[one])) });
}
const address = ({ bottles: [bottle, ...also], red }: Kept): BottleAddress => ({ ...(bottle ? { bottle } : {}), ...(also.length ? { also } : {}), ...(red ? { red } : {}) });

/** What is known now, put into the address again when a link or Back took it out. */
export function syncAddress(): void {
  if (typeof window === "undefined") return;
  const { hash, pathname, search } = window.location;
  kept = current();
  tabKeeps(kept.bottles.length || kept.red ? JSON.stringify({ ...kept, at: Date.now() }) : null);
  const next = writeAddress(hash, address(kept));
  if (next !== (hash === "#" ? "" : hash)) window.history.replaceState(window.history.state, "", next || pathname + search);
}
export const addressNow = (): BottleAddress => (typeof window === "undefined" ? {} : address(current()));
/** Why the numbers here aren't only this bottle's own: a saved page was opened, or this browser has more than one bottle open. */
export const joinedBy = (): "saved" | "more" | undefined => { if (typeof window === "undefined") return; const { bottles, saved } = current(); return saved ? "saved" : bottles.length > 1 ? "more" : undefined; };
/** The number of the bottle being checked. It is made with the first check that is sent. */
export function bottleNumber(): string {
  syncAddress();
  if (!kept.bottles.length) { kept = { ...kept, bottles: [crypto.randomUUID()] }; syncAddress(); }
  remember();
  return kept.bottles[0];
}
/** The other numbers it goes by. What was seen under any of them counts for a check of it. */
export const alsoNumbers = (): string[] => addressNow().also ?? [];
export function keepRedLink(id: string): void {
  bottleNumber();
  if (kept.red && kept.red !== id) gone.add(kept.red);
  gone.delete(id);
  kept = { ...kept, red: id }; remember(); syncAddress();
}
/**
 * A check came to this, under the numbers it was sent with. It is kept with its time, so every tab, every screen and a page that is
 * opened again know of it. `fine` counts from when that check was started: it heard everything the bottle knew by then.
 */
export function noteFound(numbers: readonly string[], what: keyof Found, at = Date.now()): void {
  for (const one of numbers) if (!gone.has(one)) told[one] = both(told[one], { [what]: at });
  syncAddress(); remember(); window.dispatchEvent(new Event(FOUND_EVENT));
}
export const FOUND_EVENT = "second-look-found";
/** The worst that still counts for this bottle. A red stays; anything else is over once a check that was started after it ended fine. */
export type StillOpen = "red" | "held" | "unsure" | undefined;
export function stillOpen(): StillOpen {
  if (typeof window === "undefined") return;
  const all = records(), { bottles } = current();
  // Heard is kept in this tab too. A record ends after a day, and this page may still be open then.
  for (const one of Object.keys(all)) if (all[one].found) told[one] = both(all[one].found, told[one]);
  const sets = new Set(bottles.flatMap((one) => (all[one] ? [all[one].set] : [])));
  const found = [...new Set([...bottles, ...Object.keys(all).filter((one) => sets.has(all[one].set) && !gone.has(one))])].map((one) => both(all[one]?.found, told[one]));
  return (["red", "held", "unsure"] as const).find((what) => found.some((one) => one[what] && (what === "red" || one[what] > (one.fine ?? 0))));
}
/** A photo of this bottle goes out now. It stays on the list until its answer is here, also when the page is opened again. */
export function keepSent(one: string): void {
  const first = bottleNumber(); remember((sent) => sent.filter((other) => other !== one));
  const all = records();
  if (all[first]) { all[first].sent = [...(all[first].sent ?? []), one].slice(-MAX_SENT); write(all); }
}
/** These told how they ended. */
export function dropSent(ended: (one: string) => boolean): void { syncAddress(); remember((sent) => sent.filter((one) => !ended(one))); }
/** The photos of this bottle nobody heard the end of, under any of its numbers. */
export function stillSent(): string[] {
  if (typeof window === "undefined") return [];
  const all = records();
  return [...new Set([...current().bottles].reverse().flatMap((one) => all[one]?.sent ?? []))];
}
/** A saved page: its own id, the number of the bottle it is about, and what is known of that bottle when the page is opened. */
export type SavedPage = { id: string; bottle?: string; now: "red" | "doubt" | "new" };
/**
 * A check that starts after a saved page was opened may be of that page's bottle. So its number goes along, beside what this
 * browser is checking itself: what either of them knows counts for both. That is also so for a bottle the person had left for
 * another one. They have its page open again now, and a page that says red may never be followed by a check that doesn't know.
 */
export function keepSavedPage({ id, bottle, now }: SavedPage): void {
  syncAddress();
  const red = now === "red" ? idOf(id) : undefined, theirs = idOf(bottle);
  if (!theirs && !red) return;
  for (const one of [theirs, red]) if (one) gone.delete(one);
  // The red answer of a page from before bottles had a number is kept under a number made here.
  const known = theirs ? kept.bottles.includes(theirs) : false, [first, ...rest] = kept.bottles;
  const bottles = theirs && first ? (theirs === first ? kept.bottles : [first, theirs, ...rest.filter((one) => one !== theirs)]) : theirs ? [theirs] : kept.bottles.length ? kept.bottles : [crypto.randomUUID()];
  kept = { bottles: bottles.slice(0, MAX_NUMBERS), ...(kept.red ?? red ? { red: kept.red ?? red } : {}), ...(kept.saved || !known ? { saved: true } : {}) };
  if (red) noteFound([theirs ?? kept.bottles[0]], "red"); else { remember(); syncAddress(); }
}
/**
 * Another bottle, and the person said so. The records of this one go, with the link of a red answer. Of a number whose checks found
 * something, only that and when stays, for another tab that still shows a green answer about it and may not have been awake to hear.
 * So do the photos nobody heard the end of: a check in that tab can't be fine without knowing of them.
 */
export function forgetBottle(): void {
  syncAddress();
  const all = records(), sets = new Set(kept.bottles.flatMap((one) => (all[one] ? [all[one].set] : [])));
  for (const id of [...kept.bottles, kept.red, ...Object.entries(all).flatMap(([number, { red }]) => [number, red])]) if (id) gone.add(id);
  write(Object.fromEntries(Object.entries(all).flatMap(([number, one]): [string, BottleRecord][] => {
    if (!kept.bottles.includes(number) && !sets.has(one.set)) return [[number, one]];
    const { set, sent, at } = one, found = both(one.found, told[number]);
    return sent || found.red || found.held || found.unsure ? [[number, { set, ...(sent ? { sent } : {}), found, left: true, at }]] : [];
  })));
  kept = { bottles: [] }; syncAddress(); window.dispatchEvent(new Event(FOUND_EVENT));
}
