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
export function onHashChange(change: () => void) {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
}
type RedAnswer = { title: string; instruction: string };
export type FoundRed = { answer?: RedAnswer; id?: string; keep: (answer: RedAnswer, id?: string) => void; clear: () => void };

/** The last red answer on this page, from the pour or from one pill. It stays until the person says this is another bottle. */
export function useFoundRed(): FoundRed {
  const [answer, setAnswer] = useState<RedAnswer>();
  const link = useRef<string | null>(null);
  const id = RED_IN_ADDRESS.exec(useSyncExternalStore(onHashChange, () => window.location.hash, () => ""))?.[1];
  // A link on this page ("Check one pill") changes the address without telling anyone, so look again now and then.
  useEffect(() => { const again = setInterval(() => { if (link.current) keepRedInAddress(link.current); }, 400); return () => clearInterval(again); }, []);
  const keep = useCallback((next: RedAnswer, nextId?: string) => { setAnswer(next); if (nextId) { link.current = nextId; keepRedInAddress(nextId); } }, []);
  const clear = useCallback(() => { setAnswer(undefined); link.current = null; keepRedInAddress(null); }, []);
  return useMemo(() => ({ answer, id, keep, clear }), [answer, id, keep, clear]);
}

export function FoundRedNotice({ red }: { red: FoundRed }) {
  if (!red.answer && !red.id) return null;
  return <section aria-label="What we already found" className="verdict-mismatch rounded-[var(--radius-card)] p-5 sm:p-6">
    <p className="text-lg font-semibold">What we already found</p>
    <p className="mt-1 flex items-start gap-3 text-xl font-bold sm:text-2xl"><X aria-hidden className="mt-0.5 size-7 shrink-0 text-mismatch" />{red.answer?.title ?? "Your last check of a bottle ended in red."}</p>
    <p className="mt-2 text-lg">{red.answer?.instruction ?? "Don't take any pills from that bottle; call your pharmacy."}</p>
    {!red.answer && red.id && <Link href={`/result/${red.id}`} className="mt-2 inline-flex min-h-12 items-center text-lg font-semibold underline decoration-2 underline-offset-4">See that result</Link>}
  </section>;
}
