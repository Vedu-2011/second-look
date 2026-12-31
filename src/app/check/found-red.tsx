"use client";
import { HelpCircle, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/button";
import { MAX_TRIES } from "@/lib/check-input";
import type { Said } from "@/lib/bottle/unread";
import { addressNow, alsoNumbers, bottleNumber, dropSent, forgetBottle, FOUND_EVENT, joinedBy, keepRedLink, keepSent, noteFound, stillOpen, stillSent, writeAddress, type StillOpen } from "@/lib/bottle-address";

/** Links on this page change the address without a hashchange, and another tab may write what it found, so both are also looked at now and then. */
const CHANGES = ["hashchange", "storage", "pageshow", FOUND_EVENT];
export function onHashChange(change: () => void) {
  for (const name of CHANGES) window.addEventListener(name, change);
  const again = setInterval(change, 400);
  return () => { for (const name of CHANGES) window.removeEventListener(name, change); clearInterval(again); };
}
/** The address says which of the two checks is open, so a link and a tab can't disagree. */
export const onePillInAddress = () => window.location.hash.startsWith("#one");
export function openInAddress(one: boolean) {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", writeAddress(one ? "#one" : "", addressNow()) || pathname + search);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
type Screen = "one" | "pour";
type RedAnswer = { title: string; instruction: string };
/** One check, from the moment it starts: which bottle this page was on, when, and the numbers it was sent under. What it finds is kept under those. */
export type Asked = { turn: number; at: number; numbers: string[] };
export type FoundRed = {
  answer?: RedAnswer;
  /** A red that came in after the person had gone on to another bottle. It is told, as what it is. */
  before?: { id?: string };
  id?: string;
  /** Something red is known about the bottle that is being checked now. */
  counts: boolean;
  /** A single pill of this bottle was checked and its answer hasn't reached this page. The server may still know what it saw. */
  waiting: string | undefined;
  /** The id a one-pill check is sent under: the one still without an answer, or a new one. */
  startOne: () => { check: string; turn: number; sent: string; tried: string[] };
  /** This try told how it ended, or the server refused it before looking at a photo. Every other one stays on the list below. */
  toldOne: (sent: string) => void;
  /** This try leaves the phone now. From here on it counts, also after the page is opened again. */
  sendsOne: (check: string, sent: string) => void;
  /** The one-pill check of this bottle without an answer, and its tries that never told how they ended. */
  openOne: () => { check: string; tried: string[] } | undefined;
  /** The answer to that check is here. An older try at it says nothing about the newest. */
  endOne: (check: string, turn: number) => void;
  /** Something seen on this bottle is still open. */
  held: boolean;
  /** Why a green answer on this page is not shown as one any more: what a check of this bottle found since, on any screen and in any tab. */
  noLonger: StillOpen;
  hold: (asked: Asked) => void;
  /** An answer that is neither fine nor red. */
  unsure: (asked: Asked) => void;
  /** An answer that heard everything about the bottle and is still fine. */
  release: (asked: Asked) => void;
  /** Something of this bottle was already checked, maybe before the page was opened again. */
  begun: boolean;
  /** The bottle's own number for the server, and the others it goes by after a saved page was opened here: what every other check of them saw counts too. */
  numbers: (asked: Asked) => { own: string; also: string[] };
  /** Why there are any. */
  joined: "saved" | "more" | undefined;
  /** What the person said became of a pill nobody could read. It goes along with the next check, until an answer has come. */
  say: (said: Said | null, screen: Screen) => void;
  /** Which pill is in the photo was said about one screen's photo. That one was taken out, or was no pill, counts on both. */
  said: (screen: Screen) => Said;
  asks: () => Asked;
  keep: (answer: RedAnswer, id: string | undefined, asked: Asked) => void;
  clear: () => void;
};

/** The last red answer on this page, from the pour or from one pill. It stays until the person says this is another bottle. */
export function useFoundRed(): FoundRed {
  const [answer, setAnswer] = useState<RedAnswer>();
  const [before, setBefore] = useState<{ id?: string }>();
  const [waiting, setWaiting] = useState<string>();
  const one = useRef<{ check?: string; turn: number }>({ turn: 0 }), tries = useRef<string[]>([]);
  const [spoken, setSpoken] = useState<Said & { screen?: Screen }>({}), spokenNow = useRef<Said & { screen?: Screen }>({});
  // Read at once by the check that is sent with the same tap, and shown above the camera.
  const say = useCallback((said: Said | null, screen: Screen) => { spokenNow.current = said ? { ...said, screen } : {}; setSpoken(spokenNow.current); }, []);
  const said = useCallback((screen: Screen): Said => { const { same, each, out, none, screen: on } = spokenNow.current; return { ...(same && on === screen ? { same, ...(each ? { each } : {}) } : {}), ...(out ? { out } : {}), ...(none ? { none } : {}) }; }, []);
  const link = useRef<string | null>(null), current = useRef(0);
  const id = useSyncExternalStore(onHashChange, () => addressNow().red, () => undefined);
  const joined = useSyncExternalStore(onHashChange, joinedBy, () => undefined);
  const begun = Boolean(useSyncExternalStore(onHashChange, () => addressNow().bottle, () => undefined));
  const open = useSyncExternalStore(onHashChange, stillOpen, () => undefined);
  // An answer that comes in after the person had gone on to another bottle says nothing about the new one.
  const note = useCallback((of: Asked, what: Parameters<typeof noteFound>[1], at?: number) => { if (of.turn === current.current) noteFound(of.numbers, what, at); }, []);
  const hold = useCallback((of: Asked) => note(of, "held"), [note]), unsure = useCallback((of: Asked) => note(of, "unsure"), [note]), release = useCallback((of: Asked) => note(of, "fine", of.at), [note]);
  const asks = useCallback((): Asked => ({ turn: current.current, at: Date.now(), numbers: [] }), []);
  const numbers = useCallback((of: Asked) => { const own = bottleNumber(), also = alsoNumbers(); of.numbers = [own, ...also]; return { own, also }; }, []);
  const keep = useCallback((next: RedAnswer, nextId: string | undefined, of: Asked) => {
    const late = of.turn !== current.current;
    if (late) setBefore({ id: nextId }); else { setAnswer(next); note(of, "red"); }
    // A reload keeps the red of the bottle being checked now, if there is one.
    if (nextId && !(late && link.current)) { link.current = nextId; keepRedLink(nextId); }
  }, [note]);
  const openOne = useCallback(() => {
    // The page may have been opened again: what it sent before that is in the browser's records of this bottle. One from
    // another check of it was never heard of either, so it is told along with the others.
    const before = stillSent().flatMap((sent) => (sent.includes("/") ? [sent.split("/")] : [])), check = one.current.check ?? before.at(-1)?.[0];
    return check ? { check, tried: [...new Set([...before.map((each) => each[1]), ...tries.current])].slice(-MAX_TRIES) } : undefined;
  }, []);
  const startOne = useCallback(() => {
    const open = openOne(), check = open?.check ?? crypto.randomUUID(), turn = one.current.turn + 1;
    const sent = crypto.randomUUID(), tried = open?.tried ?? [];
    one.current = { check, turn }; tries.current = [...tried, sent].slice(-MAX_TRIES); setWaiting(check);
    return { check, turn, sent, tried };
  }, [openOne]);
  const sendsOne = useCallback((check: string, sent: string) => keepSent(`${check}/${sent}`), []);
  const toldOne = useCallback((sent: string) => { tries.current = tries.current.filter((one) => one !== sent); dropSent((one) => one.endsWith(`/${sent}`)); }, []);
  const endOne = useCallback((check: string, turn: number) => {
    if (one.current.check !== check || one.current.turn !== turn) return;
    one.current = { turn }; tries.current = []; setWaiting(undefined); dropSent((one) => one.startsWith(`${check}/`));
  }, []);
  const clear = useCallback(() => { current.current++; one.current = { turn: one.current.turn }; tries.current = []; setWaiting(undefined); spokenNow.current = {}; setSpoken({}); setAnswer(undefined); setBefore(undefined); link.current = null; forgetBottle(); }, []);
  const counts = Boolean(answer || (id && !before) || open === "red");
  return useMemo(() => ({ answer, before, id, counts, waiting, held: open === "held", noLonger: counts ? "red" as const : open, hold, unsure, release, begun, joined, numbers, startOne, sendsOne, toldOne, openOne, endOne, say, said, asks, keep, clear }),
    [answer, before, id, counts, waiting, open, hold, unsure, release, begun, joined, numbers, startOne, sendsOne, toldOne, openOne, endOne, spoken, say, said, asks, keep, clear]); // eslint-disable-line react-hooks/exhaustive-deps -- `spoken` is what `said` answers with
}

/** `besideRed`: the red answer itself is on screen, so it isn't told twice. */
export function FoundRedNotice({ red, besideRed = false }: { red: FoundRed; besideRed?: boolean }) {
  const now = red.counts && !besideRed;
  if (!now && !red.before) return null;
  return <>
    {now && <Notice label="What we already found" {...(red.answer ?? { title: "The last bottle result on this device was red.", instruction: "Don't take any pills from that bottle; call your pharmacy." })} id={red.answer ? undefined : red.id} />}
    {red.before && <Notice label="The bottle before this one" title="A pill from the bottle before this one doesn't match its label." instruction="Don't take any pills from that bottle. Call your pharmacy." id={red.before.id} />}
  </>;
}
function Notice({ label, title, instruction, id }: RedAnswer & { label: string; id?: string }) {
  return <section aria-label={label} className="verdict-mismatch rounded-[var(--radius-card)] p-5 sm:p-6">
    <p className="text-lg font-semibold">{label}</p>
    <p className="mt-1 flex items-start gap-3 text-xl font-bold sm:text-2xl"><X aria-hidden className="mt-0.5 size-7 shrink-0 text-mismatch" />{title}</p>
    <p className="mt-2 text-lg">{instruction}</p>
    {id && <Link href={`/result/${id}`} className="mt-2 inline-flex min-h-12 items-center text-lg font-semibold underline decoration-2 underline-offset-4">See that result</Link>}
  </section>;
}

/** Why another bottle's checks count here. */
const JOINED = {
  saved: "You opened a saved check on this device, so we count these pills as that bottle too. What you find now also shows on that page.",
  more: "More than one bottle was checked on this device today, so what we found in any of them counts here.",
} as const;
/** Whether these pills are from the bottle this browser already knows. Said also when a saved page brought that bottle. */
export function SameBottle({ red, onOther, newLabel = false, disabled = false }: { red: FoundRed; onOther: () => void; newLabel?: boolean; disabled?: boolean }) {
  return <section aria-label="Same bottle or another one" className="space-y-4 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
    <p className="text-lg"><span className="font-semibold">Same bottle as before?</span> Then what we already found still counts{newLabel && ", even with a new label photo"}.</p>
    {red.joined && <p className="text-lg">{JOINED[red.joined]}</p>}
    <Button variant="secondary" className="bg-white shadow-[var(--shadow-soft)]" disabled={disabled} onClick={onOther}>Check a different bottle</Button>
  </section>;
}

/** Something seen on this bottle, in one check of it, that a later check can't take back. */
export function HeldNotice({ red, onOther }: { red: FoundRed; onOther: () => void }) {
  if (!red.held || red.counts) return null;
  return <section aria-label="Something is still open" className="verdict-unsure space-y-4 rounded-[var(--radius-card)] p-5 sm:p-6">
    <div>
      <p className="flex items-start gap-3 text-xl font-bold sm:text-2xl"><HelpCircle aria-hidden className="mt-0.5 size-7 shrink-0" />Something we saw in this bottle is still open.</p>
      <p className="mt-2 text-lg">A photo of it showed a print or a look that doesn&apos;t fit your label. Show the pills to your pharmacist before you take any.</p>
    </div>
    <Button variant="secondary" className="bg-white shadow-[var(--shadow-soft)]" onClick={onOther}>Check a different bottle</Button>
  </section>;
}
const SINCE = {
  red: "A later check of the same bottle found a pill that doesn't match your label. Don't take any pills from it; call your pharmacy.",
  held: "A later check of the same bottle showed something that doesn't fit your label. Show the pills to your pharmacist first.",
  unsure: "A later check of the same bottle didn't get a clear answer. Check the pills again, or show them to your pharmacist first.",
} as const;
/** In the place of a green answer that came before a red, a doubt or a "can't tell" about the same bottle. */
export function NoLongerSure({ red, onOther, onAgain }: { red: FoundRed; onOther: () => void; onAgain?: () => void }) {
  const why = red.noLonger;
  if (!why) return null;
  return <section aria-label="This result no longer counts" className="rounded-[var(--radius-card)] bg-foil p-6 sm:p-8">
    <p className="text-2xl font-bold">We can&apos;t be sure of this any more.</p>
    <p className="mt-3 text-lg">{SINCE[why]}</p>
    {red.joined && <p className="mt-3 text-lg">{JOINED[red.joined]}</p>}
    {/* "Check the pills again" needs its own button: without it the only way on was to call this bottle another one. */}
    {why !== "held" && <div className="mt-5 flex flex-col gap-3 sm:flex-row">
      {why === "unsure" && onAgain && <Button onClick={onAgain}>Check these pills again</Button>}
      <Button variant="secondary" className="bg-white shadow-[var(--shadow-soft)]" onClick={onOther}>Check a different bottle</Button>
    </div>}
  </section>;
}
