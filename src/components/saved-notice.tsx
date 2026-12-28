"use client";
import { CalendarClock, HelpCircle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { ButtonLink } from "@/components/button";
import { keepSavedPage, writeAddress, type SavedPage } from "@/lib/bottle-address";
import type { SavedNow } from "@/lib/saved-check";
import { cn } from "@/lib/utils";

const WHEN: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
const never = () => () => {};
/** The reader's own time. The server doesn't know it, so without a script it is the time in UTC. */
function CheckedAt({ at }: { at: string }) {
  const say = (timeZone?: string) => new Date(at).toLocaleString("en-US", { ...WHEN, timeZone });
  return <time dateTime={at}>{useSyncExternalStore(never, () => say(), () => say("UTC"))}</time>;
}
/** Answers this browser already showed. Back and Forward can bring one of them again without asking the server. */
const shown = new Set<string>();
const AGAIN_MS = 60_000;

const SAY: Record<"other-red" | SavedNow["now"], { title: string; text: string }> = {
  "other-red": { title: "Another check of this bottle found a pill that doesn't match your label.", text: "Don't take any pills from this bottle; call your pharmacy. What this page showed before no longer counts." },
  red: { title: "This check found a pill that doesn't match the label.", text: "Don't take any pills from this bottle; call your pharmacy. A new photo can't undo it." },
  doubt: { title: "We can't tell if these pills are right. A new check is needed.", text: "This check, or another one of the same bottle, didn't get a clear answer. Show the pills to your pharmacist before you take any." },
  new: { title: "A new check is needed.", text: "This page only keeps what one photo showed that day. It can't see what is in the bottle now, so it doesn't say the pills are fine." },
};

/** On top of every saved page: when the check was, and what counts now. `servedAt`: when the server looked up the bottle's other checks. */
export function SavedNotice({ page, state, checkedAt, servedAt, children }: { page: SavedPage; state: SavedNow; checkedAt: string; servedAt: string; children?: ReactNode }) {
  const router = useRouter(), { id, bottle, now } = page;
  useEffect(() => keepSavedPage({ id, bottle, now }), [id, bottle, now]);
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") router.refresh(); };
    if (shown.has(servedAt)) again();
    shown.add(servedAt);
    const timer = setInterval(again, AGAIN_MS);
    const back = (event: PageTransitionEvent) => { if (event.persisted) again(); };
    window.addEventListener("pageshow", back); document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); window.removeEventListener("pageshow", back); document.removeEventListener("visibilitychange", again); };
  }, [router, servedAt]);
  const red = state.now === "red", { title, text } = SAY[red && state.elsewhere ? "other-red" : state.now], Icon = red ? X : state.now === "doubt" ? HelpCircle : CalendarClock;
  return <section aria-labelledby="saved-now" data-saved-now={state.now} className={cn("rounded-[var(--radius-card)] p-6 sm:p-8", red ? "verdict-mismatch" : "verdict-unsure")}>
    <p className="text-lg font-semibold">Checked <CheckedAt at={checkedAt} /></p>
    <Icon aria-hidden className={cn("mb-4 mt-5 size-9", red ? "text-mismatch" : "text-ink")} />
    <h2 id="saved-now" className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">{title}</h2>
    <p className="mt-4 text-xl">{text}</p>
    {state.unknown && <p className="mt-4 text-lg font-semibold">We couldn&apos;t look up the other checks of this bottle just now. Open this page again in a minute.</p>}
    {children}
    {!red && <ButtonLink href={`/check${writeAddress("", { bottle })}`} onClick={() => keepSavedPage({ id, bottle, now }, true)} size="lg" className="mt-6 w-full text-lg sm:w-auto">Check this bottle again</ButtonLink>}
    <p className="mt-5 text-lg text-ink-soft">This doesn&apos;t replace your pharmacist.</p>
  </section>;
}
