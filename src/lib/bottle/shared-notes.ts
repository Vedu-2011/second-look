// One pill and a poured pile come from the same bottle, on whichever screen they are photographed and also after the page was
// opened again. The page gives the bottle a random number, and every check of it leaves its note under that number: a red, a
// doubt, or only what the pill looked like. A new check of the same bottle asks for all of them before it calls anything fine.
// This can only ever take a green answer away.
import type { FlipTry } from "@/lib/flip-tries";
import type { CheckResult } from "@/lib/check-service";
import { isPositive, withoutMatch } from "@/lib/no-match";
import type { Judge } from "@/lib/one-pill-judge";
import { bottleNotes, noteBottlePhoto } from "@/lib/result-store";
import type { PillReading } from "@/lib/verdict-engine";
import { tokenizeImprint } from "@/lib/match/imprint";
import { stillRunning, type BottleNote } from "./earlier-photo";
import { againstMatched, lookOf } from "./seen-looks";
import { STOPPED } from "./stopped";
import type { EarlierPhoto, SeenLook } from "./types";
import { cantRead, ON_HOLD, othersUnread, settling, stillUnread, UNREAD, type Said, type Settled, type UnreadNow } from "./unread";

export const bottleShelf = (bottle: string): string => `bottle-${bottle.toLowerCase()}`;
/** What a red in "Check one pill" leaves on its bottle. */
const RED: EarlierPhoto = { red: true, question: false, held: true, pills: 0 };
const WHY = {
  red: "Another check of this bottle found a pill that doesn't match your label. This photo can't undo that, so call your pharmacy.",
  held: "Another check of this bottle showed something that doesn't fit your label, so we can't be sure of this pill. Show it to your pharmacist.",
  running: "Another photo of this bottle was never checked to the end, so we can't be sure of this pill yet.",
  storage: "We couldn't look up your other photos of this bottle, so we can't be sure of this pill. Try again in a minute.",
  many: "More than 8 other bottles count as this one, so we can't be sure of this pill. If you haven't checked this bottle here before, press “Check a different bottle”. If you have, show the pill to your pharmacist.",
} as const;
const pause = (ms: number) => new Promise<void>((next) => setTimeout(next, ms));

/** The storage may be away for a moment, and a note nobody finds is a photo nobody knows about. */
export async function noteOnShelf(name: string, note: BottleNote): Promise<{ notes: BottleNote[]; complete: boolean }> {
  for (let wait = 250; ; wait *= 2) { const noted = await noteBottlePhoto(name, note); if (noted.complete || wait > 1000) return noted; await pause(wait); }
}

/** A check the page sent and never got an answer to, that left no note anywhere. The bottle keeps it as one that never ended. */
export async function noteNeverEnded(name: string, tries: readonly string[]): Promise<boolean> {
  const noted = await Promise.all(tries.map((id) => noteOnShelf(name, { id, pile: `never-${id}`, after: [], open: null, running: true, at: 0 })));
  return noted.every((one) => one.complete);
}

/** Two phones can each give one bottle a number, and a saved page brings the one to the other. More numbers than this for one bottle can't be right. */
const MAX_JOINED = 8, MAX_SHELVES = 24, MAX_TOLD = 20;
/** The shelves of the other numbers a page sent along, without its own. */
export const otherShelves = (own: string, numbers: readonly (string | undefined)[]): string[] => [...new Set(numbers.flatMap((one) => (one ? [bottleShelf(one)] : [])))].filter((one) => one !== own);
/** Then no check can be fine. They are joined all the same: what it finds may be bad. */
export const tooMany = (others: readonly string[]): boolean => others.length > MAX_JOINED;
/** From now on each of these shelves says where the other's notes are, so a check of either, and a saved page of either, hears of both. */
export async function joinShelves(own: string, others: readonly string[]): Promise<boolean> {
  const link = (from: string, to: string) => noteOnShelf(from, { id: `with-${to}`, pile: `with-${to}`, after: [], open: null, with: to });
  const noted = await Promise.all(others.slice(0, MAX_TOLD).flatMap((other) => [link(own, other), link(other, own)]));
  return noted.every((one) => one.complete);
}
/** Every note about the bottle, from these shelves and all that are joined to them. Not `complete` when one of them couldn't be read, or, `many`, only because there are too many. */
export async function notesTogether(names: readonly string[]): Promise<{ notes: BottleNote[]; complete: boolean; many: boolean }> {
  const read = async (name: string) => { const first = await bottleNotes(name); if (first.complete) return first; await pause(250); return bottleNotes(name); };
  const seen = new Set<string>(), notes: BottleNote[] = [];
  let next = [...new Set(names)], complete = true, many = false;
  while (next.length) {
    if (seen.size + next.length > MAX_SHELVES) { many = true; next = next.slice(0, MAX_SHELVES - seen.size); }
    next.forEach((name) => seen.add(name));
    const found = await Promise.all(next.map(read));
    complete &&= found.every((one) => one.complete);
    const all = found.flatMap((one) => one.notes);
    notes.push(...all.filter((note) => !note.with));
    next = [...new Set(all.flatMap((note) => (note.with ? [note.with] : [])))].filter((name) => !seen.has(name));
  }
  return { notes, complete: complete && !many, many: complete && many };
}

/**
 * What a check of this bottle told the person, when it wasn't fine. A saved page from before it must say so; a new photo may still
 * settle a "can't tell". It is told under every number the bottle goes by, and doesn't count on the shelves having been joined.
 */
export async function noteAnswer(own: string, others: readonly string[], said: "red" | "unsure"): Promise<void> {
  const id = crypto.randomUUID();
  await Promise.all([own, ...others.slice(0, MAX_TOLD)].map((shelf) => noteOnShelf(shelf, { id, pile: id, after: [], open: null, said })));
}

/** What a photo without exactly one clear pill still showed: its letters, and the medicine the reader named. */
const looksOf = (read: PillReading): SeenLook[] => {
  if (read.pillVisible === false) return read.guess || read.odd || tokenizeImprint(read.imprintSides).length ? [lookOf({ ...read, colors: [], shape: "" })] : [];
  return [lookOf(read.multiplePills ? { ...read, imprintSides: [...new Set(tokenizeImprint(read.imprintSides))] } : read)];
};

/** A try of "Check one pill" that tells its bottle what it saw, and asks what the bottle's other photos showed. */
export type BottleTry = FlipTry & {
  /** A photo of this bottle, this one or another, left a doubt that this one doesn't settle. */
  held: () => boolean;
  /** The note this try leaves on the bottle. */
  note: string;
  /** Pills nobody could read: this one, and those of the bottle's other photos that nobody has spoken for. Known once this try has ended. */
  unread: () => UnreadNow;
  /** The answer as it was, when an unread pill is all that stands in its way. */
  waiting: () => CheckResult | null;
};
/** `said`: what the person said about pills nobody could read. `photo`: this photo (a hash). `first`: the note of the pill's first side. `by`: the check this try belongs to. */
export type AboutPill = { said?: Said; photo?: string; first?: string; by?: string };

/** `foundRed`: the page already has a red about this bottle. `also`: the other numbers it goes by there. Made-up ones can only take a green answer away. */
export async function onBottle(bottle: string, foundRed: boolean, start: Promise<FlipTry>, also: readonly (string | undefined)[] = [], about: AboutPill = {}): Promise<BottleTry> {
  const name = bottleShelf(bottle), others = otherShelves(name, also), id = crypto.randomUUID(), base = { id, pile: `one-${id}`, after: [], open: null, ...(about.photo ? { photos: about.photo } : {}) };
  let looks: SeenLook[] = [], own: PillReading | null = null, ended = false, held = false, unread: UnreadNow = { others: [], pills: 0 }, waiting: CheckResult | null = null;
  const at = Date.now(), running = (): BottleNote => ({ ...base, looks, running: true, at });
  // The bottle must know of this photo. It keeps being told while the photo is read, which starts after a few seconds either way.
  const told = (async () => { while (!ended && !(await noteBottlePhoto(name, running())).complete) await pause(500); })();
  const joining = joinShelves(name, others);
  const [inner] = await Promise.all([start, Promise.race([Promise.all([told, joining]), pause(3000)])]);
  const end = (open: EarlierPhoto | null) => { ended = true; held ||= open === STOPPED; return noteOnShelf(name, { ...base, open, looks }); };
  /** This try has ended. Then it hears every other note of the bottle, and writes down which unread pills it speaks for. `compared`: one pill in it was held against a label. */
  const endAndHear = async (open: EarlierPhoto | null, compared: boolean) => {
    const mine = await end(open), all = await notesTogether([name, ...others]), rest = all.notes.filter((note) => note.id !== id);
    // One photo is one pill, however often it is sent and under whatever check. What is still open here goes on standing in for the other.
    const photos = [about.photo, rest.find((note) => note.id === about.first)?.photos].filter(Boolean);
    const before = rest.filter((note) => photos.includes(note.photos)).flatMap((note) => note.settles ?? []).find((word) => !word.all && !word.out)?.by;
    const settles: Settled[] = settling(stillUnread(rest).open, about.said ?? {}, { id, by: before || about.by || id, photos: about.photo, first: about.first, silent: !open && !compared });
    const told = !settles.length || (await noteOnShelf(name, { ...base, open, looks, settles })).complete;
    const left = stillUnread([...rest, { ...base, open, looks, settles }]);
    unread = { ...(open === UNREAD ? { mine: id } : {}), ...othersUnread(left.open, [id]) };
    return { rest, tookOut: left.out, many: all.many, complete: mine.complete && (all.complete || all.many) && told };
  };
  /** What this try's own photo says against the label, whatever the answer is about. A photo that can't be judged now keeps its look for the next one. */
  const weigh = async (judge: Judge | undefined, pill: PillReading | null): Promise<{ open: EarlierPhoto | null; compared: boolean }> => {
    const judged = own && judge ? await judge(own).catch(() => "later" as const) : null;
    return { open: judged === "doubt" ? STOPPED : judged && typeof judged === "object" ? RED : null, compared: judged !== "later" && Boolean(pill && pill.pillVisible !== false && !pill.multiplePills) };
  };
  return {
    ...inner,
    async reads(pill) {
      own = pill; looks = looksOf(pill);
      await Promise.all([inner.reads(pill), noteOnShelf(name, running())]);
    },
    async settle(result, judge) {
      const answer = await inner.settle(result, judge);
      const kept = await noteNeverEnded(name, inner.never?.() ?? []);
      // The two sides together can speak against the label where neither does alone.
      const mixed = !isPositive(result) && result.features.some((row) => row.result === "mismatch");
      const joined = await joining || await joinShelves(name, others);
      const blank = !isPositive(result) && cantRead(result.pill);
      const weighed = await weigh(judge, own ?? result.pill);
      const heard = await endAndHear(answer.verdict === "MISMATCH" ? RED : weighed.open ?? (mixed ? STOPPED : blank ? UNREAD : null), weighed.compared && Boolean(result.expected));
      const { rest, tookOut } = heard, complete = joined && heard.complete, opens = rest.flatMap((note) => (note.running || !note.open ? [] : [note.open]));
      if (opens.some((open) => open.held || open.question)) held = true;
      if (!isPositive(answer)) return answer;
      const doubt = opens.some((open) => open.held || open.question) || againstMatched(rest.flatMap((note) => note.looks ?? []), answer.matchedProduct ? [answer.matchedProduct] : [], answer.label.drugName);
      if (doubt) held = true;
      const why = foundRed || opens.some((open) => open.red) ? WHY.red : doubt ? WHY.held : !complete || !kept ? WHY.storage : tooMany(others) || heard.many ? WHY.many : stillRunning(rest, { id }) ? WHY.running : null;
      const right = tookOut ? { ...answer, tookOut: true as const } : answer;
      if (why) return withoutMatch(answer, why);
      if (!unread.others.length) return right;
      waiting = answer;
      return withoutMatch(answer, ON_HOLD);
    },
    async asks(judge) {
      const red = await inner.asks(judge);
      const weighed = await weigh(judge, own);
      await endAndHear(red ? RED : weighed.open ?? (cantRead(own) ? UNREAD : null), weighed.compared);
      return red;
    },
    async lost() {
      await Promise.all([inner.lost(), ...(ended ? [] : [end(!about.first && cantRead(own) ? UNREAD : null)])]);
    },
    held: () => held,
    note: id,
    unread: () => unread,
    waiting: () => waiting,
  };
}
