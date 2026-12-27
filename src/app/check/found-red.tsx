"use client";
import { X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

/** A red answer's own link is kept in the page address, so a reload doesn't lose it. Nothing is stored in the browser. */
const RED_IN_ADDRESS = /[#&]red=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
function keepRedInAddress(id: string | null) {
  const { hash, pathname, search } = window.location, one = hash.startsWith("#one");
  const next = id ? `${one ? "#one&" : "#"}red=${id}` : one ? "#one" : "";
  if (hash !== next && (id || RED_IN_ADDRESS.test(hash))) window.history.replaceState(window.history.state, "", next || pathname + search);
}
/** Links on this page change the address without a hashchange, so it is also looked at now and then. */
export function onHashChange(change: () => void) {
  window.addEventListener("hashchange", change);
  const again = setInterval(change, 400);
  return () => { window.removeEventListener("hashchange", change); clearInterval(again); };
}
/** The address says which of the two checks is open, so a link and a tab can't disagree. */
export const onePillInAddress = () => window.location.hash.startsWith("#one");
export function openInAddress(one: boolean) {
  const id = RED_IN_ADDRESS.exec(window.location.hash)?.[1], { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", (one ? (id ? `#one&red=${id}` : "#one") : id ? `#red=${id}` : "") || pathname + search);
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
  startOne: () => { check: string; turn: number };
  /** The answer to that check is here. An older try at it says nothing about the newest. */
  endOne: (check: string, turn: number) => void;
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
  const one = useRef<{ check?: string; turn: number }>({ turn: 0 });
  const link = useRef<string | null>(null), current = useRef(0);
  const id = RED_IN_ADDRESS.exec(useSyncExternalStore(onHashChange, () => window.location.hash, () => ""))?.[1];
  // A link on this page ("Check one pill") changes the address without telling anyone, so look again now and then.
  useEffect(() => { const again = setInterval(() => { if (link.current) keepRedInAddress(link.current); }, 400); return () => clearInterval(again); }, []);
  const bottle = useCallback(() => current.current, []);
  const keep = useCallback((next: RedAnswer, nextId: string | undefined, of: number) => {
    const late = of !== current.current;
    if (late) setBefore({ id: nextId }); else setAnswer(next);
    // A reload keeps the red of the bottle being checked now, if there is one.
    if (nextId && !(late && link.current)) { link.current = nextId; keepRedInAddress(nextId); }
  }, []);
  const startOne = useCallback(() => {
    const check = one.current.check ?? crypto.randomUUID(), turn = one.current.turn + 1;
    one.current = { check, turn }; setWaiting(check);
    return { check, turn };
  }, []);
  const endOne = useCallback((check: string, turn: number) => {
    if (one.current.check !== check || one.current.turn !== turn) return;
    one.current = { turn }; setWaiting(undefined);
  }, []);
  const clear = useCallback(() => { current.current++; one.current = { turn: one.current.turn }; setWaiting(undefined); setAnswer(undefined); setBefore(undefined); link.current = null; keepRedInAddress(null); }, []);
  return useMemo(() => ({ answer, before, id, counts: Boolean(answer || (id && !before)), waiting, startOne, endOne, bottle, keep, clear }), [answer, before, id, waiting, startOne, endOne, bottle, keep, clear]);
}

/** `besideRed`: the red answer itself is on screen, so it isn't told twice. */
export function FoundRedNotice({ red, besideRed = false }: { red: FoundRed; besideRed?: boolean }) {
  const now = red.counts && !besideRed;
  if (!now && !red.before) return null;
  return <>
    {now && <Notice label="What we already found" {...(red.answer ?? { title: "Your last check of a bottle ended in red.", instruction: "Don't take any pills from that bottle; call your pharmacy." })} id={red.answer ? undefined : red.id} />}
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
