"use client";
import { HelpCircle, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/button";
import { MAX_TRIES } from "@/lib/check-input";
import { addressNow, alsoNumbers, bottleNumber, dropSent, forgetBottle, joinedBy, keepRedLink, keepSent, stillSent, writeAddress } from "@/lib/bottle-address";

/** Links on this page change the address without a hashchange, so it is also looked at now and then. */
export function onHashChange(change: () => void) {
  window.addEventListener("hashchange", change);
  const again = setInterval(change, 400);
  return () => { window.removeEventListener("hashchange", change); clearInterval(again); };
}
/** The address says which of the two checks is open, so a link and a tab can't disagree. */
export const onePillInAddress = () => window.location.hash.startsWith("#one");
export function openInAddress(one: boolean) {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", writeAddress(one ? "#one" : "", addressNow()) || pathname + search);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
type RedAnswer = { title: string; instruction: string };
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
  /** Something seen on this bottle is still open. A green answer from before that is not shown as one any more. */
  held: boolean;
  hold: (bottle: number) => void;
  /** An answer that heard everything about the bottle and is still fine. */
  release: (bottle: number) => void;
  /** Something of this bottle was already checked, maybe before the page was opened again. */
  begun: boolean;
  /** The bottle's own number, for the server: what every other check of it saw counts too. */
  number: () => string;
  /** The other numbers it goes by, after a saved page was opened here. */
  also: () => string[];
  /** Why there are any. */
  joined: "saved" | "more" | undefined;
  /** Which bottle this page is on. A check remembers it when it starts. */
  bottle: () => number;
  keep: (answer: RedAnswer, id: string | undefined, bottle: number) => void;
  clear: () => void;
};

/** The last red answer on this page, from the pour or from one pill. It stays until the person says this is another bottle. */
export function useFoundRed(): FoundRed {
  const [answer, setAnswer] = useState<RedAnswer>();
  const [before, setBefore] = useState<{ id?: string }>();
  const [waiting, setWaiting] = useState<string>();
  const one = useRef<{ check?: string; turn: number }>({ turn: 0 }), tries = useRef<string[]>([]);
  const [held, setHeld] = useState(false);
  const link = useRef<string | null>(null), current = useRef(0);
  const id = useSyncExternalStore(onHashChange, () => addressNow().red, () => undefined);
  const joined = useSyncExternalStore(onHashChange, joinedBy, () => undefined);
  const begun = Boolean(useSyncExternalStore(onHashChange, () => addressNow().bottle, () => undefined));
  const hold = useCallback((of: number) => { if (of === current.current) { setHeld(true); } }, []);
  const release = useCallback((of: number) => { if (of === current.current) setHeld(false); }, []);
  const bottle = useCallback(() => current.current, []);
  const keep = useCallback((next: RedAnswer, nextId: string | undefined, of: number) => {
    const late = of !== current.current;
    if (late) setBefore({ id: nextId }); else setAnswer(next);
    // A reload keeps the red of the bottle being checked now, if there is one.
    if (nextId && !(late && link.current)) { link.current = nextId; keepRedLink(nextId); }
  }, []);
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
  const clear = useCallback(() => { current.current++; one.current = { turn: one.current.turn }; tries.current = []; setWaiting(undefined); setAnswer(undefined); setBefore(undefined); setHeld(false); link.current = null; forgetBottle(); }, []);
  return useMemo(() => ({ answer, before, id, counts: Boolean(answer || (id && !before)), waiting, held, hold, release, begun, joined, number: bottleNumber, also: alsoNumbers, startOne, sendsOne, toldOne, openOne, endOne, bottle, keep, clear }), [answer, before, id, waiting, held, hold, release, begun, joined, startOne, sendsOne, toldOne, openOne, endOne, bottle, keep, clear]);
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

/** Whether these pills are from the bottle this browser already knows. Said also when a saved page brought that bottle. */
export function SameBottle({ red, onOther, newLabel = false, disabled = false }: { red: FoundRed; onOther: () => void; newLabel?: boolean; disabled?: boolean }) {
  return <section aria-label="Same bottle or another one" className="space-y-4 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
    <p className="text-lg"><span className="font-semibold">Same bottle as before?</span> Then what we already found still counts{newLabel && ", even with a new label photo"}.</p>
    {red.joined && <p className="text-lg">{red.joined === "saved" ? "You opened a saved check on this device, so we count these pills as that bottle too. What you find now also shows on that page." : "More than one bottle was checked on this device today, so what we found in any of them counts here."}</p>}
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
/** In the place of a green answer that came before a red or a doubt about the same bottle. */
export function NoLongerSure({ red, onOther }: { red: boolean; onOther?: () => void }) {
  return <section aria-label="This result no longer counts" className="rounded-[var(--radius-card)] bg-foil p-6 sm:p-8">
    <p className="text-2xl font-bold">We can&apos;t be sure of this any more.</p>
    <p className="mt-3 text-lg">{red ? "A later check of the same bottle found a pill that doesn't match your label. Don't take any pills from it; call your pharmacy." : "A later check of the same bottle showed something that doesn't fit your label. Show the pills to your pharmacist first."}</p>
    {onOther && <Button variant="secondary" className="mt-5 bg-white shadow-[var(--shadow-soft)]" onClick={onOther}>Check a different bottle</Button>}
  </section>;
}
