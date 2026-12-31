"use client";
import { Button } from "@/components/button";
import type { Said, UnreadNow } from "@/lib/bottle/unread";
import type { FoundRed } from "./found-red";

/** `one`: one pill, photographed or typed. `pour`: the pills that were poured out. */
export type Screen = "one" | "pour";
const soft = "bg-white shadow-[var(--shadow-soft)]";

/**
 * Under an answer, while a pill nobody could read is still open. Only the person knows what became of it, so they are asked.
 * `onAgain`: this answer is asked for once more, with what they just said. `onRetake`: they photograph or type a pill next.
 */
export function UnreadNotice({ red, unread, screen, typed = false, where, told, onAgain, onRetake }: {
  red: FoundRed; unread: UnreadNow | undefined; screen: Screen; typed?: boolean;
  /** The spots in this photo where the app itself saw no pill. */
  where?: string;
  /** What they had said before this answer, and that wasn't enough. */
  told?: Said; onAgain: () => void; onRetake: () => void;
}) {
  if (!unread) return null;
  const { mine, others, pills, noPill } = unread, pour = screen === "pour";
  // Only about what the app itself saw no pill in. What they said about the photo itself still stands: these words take nothing of it back.
  const saysNone = noPill && !noPill.ids.every((one) => told?.none?.includes(one)) ? { ...(told?.same ? { same: told.same, ...(told.each ? { each: told.each } : {}) } : {}), none: noPill.ids } : undefined;
  const none = !noPill ? "" : noPill.all ? (noPill.count > 1 ? "Those were no pills" : "That was no pill") : noPill.count > 1 ? `${noPill.count} of them were no pills` : "One of them was no pill";
  const doubt = !noPill || !saysNone ? null : <p className="text-lg">{(mine && where) || (noPill.all ? "We saw no pill there ourselves." : `We saw no pill in ${noPill.count} of those spots ourselves.`)} Was it something else, like a packet or a thread?</p>;
  if (mine) {
    const say = (what: "same" | "out") => () => { red.say({ [what]: [mine] }, screen); onRetake(); };
    return <section aria-label="The pill we couldn't read" className="space-y-4 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
      <div>
        <h2 className="text-2xl font-bold">{pour ? "What about the pills we couldn't read?" : "What about this pill?"}</h2>
        <p className="mt-2 text-lg">{pour ? "We keep them in mind. Other pills from this bottle can't get a clear answer until we know about these." : "We couldn't read it, and we keep that in mind. Other pills from this bottle can't get a clear answer until we know about this one."}</p>
      </div>
      {doubt}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Button variant="secondary" className={soft} onClick={say("same")}>{pour ? "Photograph the same pills again" : typed ? "Type this pill again" : "Take this pill's photo again"}</Button>
        {saysNone && <Button variant="secondary" className={soft} onClick={() => { red.say({ none: [mine] }, screen); onRetake(); }}>{none}</Button>}
        <Button variant="secondary" className={soft} onClick={say("out")}>{pour ? "I took them out of the bottle" : "I took it out of the bottle"}</Button>
      </div>
    </section>;
  }
  if (!others.length) return null;
  const many = pills > 1, single = others.length === 1;
  const say = (said: Said) => () => { red.say(said, screen); onAgain(); };
  // One pill is one of them, so it speaks for one of the photos. Only the person knows whether it was the same pill in all of them.
  const same = pour || !many ? others : others.slice(0, 1);
  // They said so of one photo, and there is another they didn't speak of: it can still be the same pill, and only these words say that plainly.
  const more = told?.same && others.some((one) => !told.same!.includes(one));
  return <section aria-label="Another pill we couldn't read" className="space-y-4 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
    <div>
      <h2 className="text-2xl font-bold">{many ? (single ? `We couldn't read ${pills} pills from this bottle.` : `There are up to ${pills} pills from this bottle that we couldn't read.`) : "We couldn't read one pill from this bottle."}</h2>
      <p className="mt-2 text-lg">{single ? "That was in another photo or check." : `That was in ${others.length} other photos or checks.`} What happened to {many ? "them" : "it"}?</p>
    </div>
    {doubt}
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {!told?.same && <Button variant="secondary" className={soft} onClick={say({ same })}>{pour ? (many ? "They are all in this photo" : "It is in this photo") : many ? "This is one of them" : "It is this same pill"}</Button>}
      {(more || (!single && !told?.each)) && <Button variant="secondary" className={soft} onClick={say({ same: others, each: true })}>{pour ? "It was these same pills each time" : "It was this same pill each time"}</Button>}
      <Button variant="secondary" className={soft} onClick={say({ out: others })}>{many ? "I took them all out of the bottle" : "I took it out of the bottle"}</Button>
      {saysNone && <Button variant="secondary" className={soft} onClick={say(saysNone)}>{none}</Button>}
    </div>
    <p className="text-lg">Still in the bottle? Then check {many ? "those pills" : "that pill"} next.</p>
  </section>;
}

/** Above the camera: what the person just told us, so the next photo is of the right pill. */
export function UnreadSaid({ red, screen, typed = false }: { red: FoundRed; screen: Screen; typed?: boolean }) {
  const { same, out, none } = red.said(screen);
  if (!same && !out && !none) return null;
  return <section aria-label="What you told us" className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6">
    <p className="text-lg">{same ? (screen === "pour" ? "Photograph the same pills again, all of them." : typed ? "Type in the same pill we couldn't read." : "Photograph the same pill we couldn't read.")
      : none ? "You told us that was no pill. Leave it out of the next photo, and check all the pills again."
      : "You took out what we couldn't read. Now check what is still in the bottle."}</p>
    <Button variant="secondary" className={soft} onClick={() => red.say(null, screen)}>That&apos;s not right</Button>
  </section>;
}
