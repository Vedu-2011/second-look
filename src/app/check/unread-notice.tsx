"use client";
import { Button } from "@/components/button";
import type { UnreadNow } from "@/lib/bottle/unread";
import type { FoundRed } from "./found-red";

/** `one`: one pill, photographed or typed. `pour`: the pills that were poured out. */
export type Screen = "one" | "pour";
const soft = "bg-white shadow-[var(--shadow-soft)]";

/**
 * Under an answer, while a pill nobody could read is still open. Only the person knows what became of it, so they are asked.
 * `onAgain`: this answer is asked for once more, with what they just said. `onRetake`: they photograph or type a pill next.
 */
export function UnreadNotice({ red, unread, screen, typed = false, sentSame, onAgain, onRetake }: {
  red: FoundRed; unread: UnreadNow | undefined; screen: Screen; typed?: boolean;
  /** They already said that it is the one in this photo, and that wasn't enough. */
  sentSame: boolean; onAgain: () => void; onRetake: () => void;
}) {
  if (!unread) return null;
  const { mine, others, pills } = unread, pour = screen === "pour";
  if (mine) {
    const say = (what: "same" | "out") => () => { red.say({ [what]: [mine] }, screen); onRetake(); };
    return <section aria-label="The pill we couldn't read" className="space-y-4 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
      <div>
        <h2 className="text-2xl font-bold">{pour ? "What about the pills we couldn't read?" : "What about this pill?"}</h2>
        <p className="mt-2 text-lg">{pour ? "We keep them in mind. Other pills from this bottle can't get a clear answer until we know about these." : "We couldn't read it, and we keep that in mind. Other pills from this bottle can't get a clear answer until we know about this one."}</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Button variant="secondary" className={soft} onClick={say("same")}>{pour ? "Photograph the same pills again" : typed ? "Type this pill again" : "Take this pill's photo again"}</Button>
        <Button variant="secondary" className={soft} onClick={say("out")}>{pour ? "I took them out of the bottle" : "I took it out of the bottle"}</Button>
      </div>
    </section>;
  }
  if (!others.length) return null;
  const many = pills > 1, single = others.length === 1, oneOf = !pour && pills > others.length;
  // One pill can only be one of a pile, so it speaks for one of the photos.
  const say = (what: "same" | "out") => () => { red.say({ [what]: what === "same" && oneOf ? others.slice(0, 1) : others }, screen); onAgain(); };
  return <section aria-label="Another pill we couldn't read" className="space-y-4 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
    <div>
      <h2 className="text-2xl font-bold">{many ? `We couldn't read ${pills} pills from this bottle.` : "We couldn't read one pill from this bottle."}</h2>
      <p className="mt-2 text-lg">{single ? "That was in another photo or check." : `That was in ${others.length} other photos or checks.`} What happened to {many ? "them" : "it"}?</p>
    </div>
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {!sentSame && <Button variant="secondary" className={soft} onClick={say("same")}>{pour ? (many ? "They are all in this photo" : "It is in this photo") : oneOf ? "This is one of them" : single ? "It is this same pill" : "It was this same pill each time"}</Button>}
      <Button variant="secondary" className={soft} onClick={say("out")}>{many ? "I took them all out of the bottle" : "I took it out of the bottle"}</Button>
    </div>
    <p className="text-lg">Still in the bottle? Then check {many ? "those pills" : "that pill"} next.</p>
  </section>;
}

/** Above the camera: what the person just told us, so the next photo is of the right pill. */
export function UnreadSaid({ red, screen, typed = false }: { red: FoundRed; screen: Screen; typed?: boolean }) {
  const { same, out } = red.said(screen);
  if (!same && !out) return null;
  return <section aria-label="What you told us" className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
    <p className="text-lg">{same ? (screen === "pour" ? "Photograph the same pills again, all of them." : typed ? "Type in the same pill we couldn't read." : "Photograph the same pill we couldn't read.")
      : "You took out what we couldn't read. Now check what is still in the bottle."}</p>
    <Button variant="secondary" className={soft} onClick={() => red.say(null, screen)}>That&apos;s not right</Button>
  </section>;
}
