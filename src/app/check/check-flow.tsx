"use client";
/* eslint-disable @next/next/no-img-element */

import { ArrowLeft, Camera, ImageUp, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useReducer, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/button";
import { CheckingSteps } from "@/components/checking-steps";
import { ResultView } from "@/components/result-view";
import { StepIndicator } from "@/components/step-indicator";
import type { CheckEvent } from "@/lib/check-input";
import type { CheckResult } from "@/lib/check-service";
import { ONE_PILL_START, onePill, shownAnswer, type OnePillPhoto as Photo } from "@/lib/one-pill-screen";
import { cn } from "@/lib/utils";
import { isPositive } from "@/lib/no-match";
import { UnreadNotice, UnreadSaid } from "./unread-notice";
import type { Said as SaidUnread } from "@/lib/bottle/unread";
import { FoundRedNotice, HeldNotice, NoLongerSure, SameBottle, type FoundRed } from "./found-red";

const CAPTURE = {
  label: {
    step: 1,
    title: "Photo of the label",
    tip: "Fit the whole pharmacy label in the frame. Flat, in good light.",
    take: "Take label photo",
  },
  pill: {
    step: 2,
    title: "Photo of one pill",
    tip: "Put one pill on a plain surface, imprint side up, good light.",
    take: "Take pill photo",
  },
} as const;
/** A sentence written for the person. Anything else that goes wrong (a lost connection) gets our own words, not the browser's. */
class Said extends Error {}

export function CheckFlow({ red, onOther }: { red: FoundRed; onOther: () => void }) {
  const [state, act] = useReducer(onePill, ONE_PILL_START);
  const { phase, photos, steps, continuation, reading, earlyMessage, error, unread } = state;
  const answer = shownAnswer(state), result = answer?.result;
  const headingRef = useRef<HTMLDivElement>(null);
  const previousPhase = useRef(phase);
  const runs = useRef(0);
  /** The answer on hold is asked for once more by this id, without a new reading. */
  const [again, setAgain] = useState<string>();
  const [told, setTold] = useState<SaidUnread>();
  useEffect(() => {
    if (previousPhase.current !== phase) headingRef.current?.focus();
    previousPhase.current = phase;
  }, [phase]);

  /** `onHold`: the same photos once more, now that the person said what became of a pill nobody could read. */
  async function checkPhotos(skipFlip = false, onHold?: string) {
    if (!photos.label || !photos.pill) return;
    const said = red.said("one"), readBefore = onHold ?? continuation?.id;
    const run = ++runs.current, bottle = red.asks();
    // Until an answer has arrived, every try belongs to the same check, whatever photo it brings: the lost answer may have been a red.
    const { check, turn, sent, tried } = red.startOne();
    act({ type: "start", run, photos: skipFlip && !onHold ? { ...photos, otherSide: undefined } : photos, ...(onHold ? { again: true } : {}) });
    setAgain(undefined); setTold(said);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 65000);
    let terminal = false;
    const receive = (event: CheckEvent) => {
      if (["result", "early_exit", "error", "flip"].includes(event.type))
        terminal = true;
      if (event.type === "result") {
        red.toldOne(sent); red.say(null, "one");
        if (!event.waits) red.endOne(check, turn);
        const { verdict, shareId } = event.result as CheckResult & { shareId?: string };
        if (isPositive(event.result as CheckResult)) red.release(bottle);
        else if (verdict !== "MISMATCH") red.unsure(bottle);
        else
          red.keep({ title: "A pill you checked doesn't match the label.", instruction: "Don't take that pill, or any like it from this bottle. Call your pharmacy." }, shareId, bottle);
      }
      if (event.type === "held") red.hold(bottle);
      if (event.type === "unread") {
        setAgain(event.unread.again);
        // Told at once: the check may go on to ask for the other side, or for a new photo, and never get either.
        if (event.unread.mine) red.unsure(bottle);
      }
      act({ type: "event", run, event });
    };
    try {
      // Nothing leaves a phone that is offline, so there is no try the server could know more about.
      if (navigator.onLine === false) {
        red.toldOne(sent);
        throw new Said("You're offline. Connect to the internet, then try again. Your photos are still here.");
      }
      red.sendsOne(check, sent);
      const numbers = red.numbers(bottle);
      const response = await fetch("/api/check", {
        signal: controller.signal,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bottleId: numbers.own,
          sameBottles: numbers.also,
          tryId: sent,
          tried,
          ...(red.counts ? { foundRed: true } : {}),
          unread: said,
          ...(readBefore
            ? {
                continuationId: readBefore,
                ...(skipFlip
                  ? { skipFlip: true }
                  : { otherSideImage: { dataUrl: photos.otherSide!.dataUrl } }),
              }
            : {
                labelImage: { dataUrl: photos.label.dataUrl },
                pillImage: { dataUrl: photos.pill.dataUrl },
                checkId: check,
              }),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        // Refused before anything was read.
        if (response.status < 500) red.toldOne(sent);
        // The first side is kept for ten minutes. After that the check starts with the first photos again.
        if (response.status === 410) act({ type: "gone", run });
        throw new Said(
          body.error || "We couldn't start the check. Please try again.",
        );
      }
      if (!response.body)
        throw new Said("The check did not start. Please try again.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        buffer += decoder.decode(part.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines)
          if (line.trim()) receive(JSON.parse(line) as CheckEvent);
      }
      if (buffer.trim()) receive(JSON.parse(buffer) as CheckEvent);
      if (!terminal)
        throw new Said("The check ended early. Please try again.");
    } catch (err) {
      // A line that breaks after the check said how it ended changes nothing (one-pill-screen.ts).
      act({
        type: "failed",
        run,
        message: controller.signal.aborted
          ? "That check took too long. Please try again or type what is on your pill."
          : err instanceof Said
            ? err.message
            : "We lost the connection before the check was done. Your photos are still here, so you can try again.",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /** A later check of the same bottle, on the other screen, found something this answer couldn't know. */
  const noLonger = Boolean(result && isPositive(result) && red.noLonger);
  const other = () => {
    act({ type: "restart" });
    onOther();
  };
  if (phase === "label" || phase === "pill") {
    const which = phase;
    const c = CAPTURE[which];
    return (
      <div className="flex flex-col gap-7">
        <div ref={headingRef} tabIndex={-1} className="outline-none">
          <StepIndicator step={c.step} title={c.title} />
          <p className="mt-3 text-lg text-ink-soft">{c.tip}</p>
        </div>
        <FoundRedNotice red={red} />
        <HeldNotice red={red} onOther={other} />
        {which === "label" && (red.counts || red.waiting || red.begun) && (
          <SameBottle red={red} onOther={other} />
        )}
        {which === "pill" && <UnreadSaid red={red} screen="one" />}
        <Capture
          kind={which}
          photo={photos[which]}
          takeLabel={c.take}
          onPhoto={(photo) => act({ type: "photo", which, photo })}
          onClear={() => act({ type: "clear", which })}
        />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          {which === "pill" ? (
            <Button variant="ghost" onClick={() => act({ type: "go", to: "label" })}>
              <ArrowLeft aria-hidden />
              Back to label
            </Button>
          ) : (
            <span />
          )}
          {photos[which] && (
            <Button
              size="lg"
              onClick={() =>
                which === "label" ? act({ type: "go", to: "pill" }) : void checkPhotos()
              }
            >
              {which === "label" ? "Next: photo of one pill" : "Check my pill"}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (phase === "flip")
    return (
      <div className="flex flex-col gap-6">
        <div ref={headingRef} tabIndex={-1} className="outline-none">
          <h1 className="text-3xl font-bold">
            Flip the pill over and take one more photo
          </h1>
          <p className="mt-3 text-lg text-ink-soft">
            {continuation?.reason} Keep the same pill, turn it over, and use
            good light.
          </p>
        </div>
        <FoundRedNotice red={red} />
        <HeldNotice red={red} onOther={other} />
        <div className="flex items-center gap-4 rounded-[var(--radius-row)] bg-foil p-4">
          {photos.pill && (
            <img
              src={photos.pill.preview}
              alt="The first side you photographed"
              className="size-20 rounded-[var(--radius-row)] object-cover"
            />
          )}
          <p className="text-lg">
            First side:{" "}
            <span className="font-mono">
              {reading.imprint || "No imprint read"}
            </span>
          </p>
        </div>
        <Capture
          kind="pill"
          photo={photos.otherSide}
          takeLabel="Take other-side photo"
          onPhoto={(photo) => act({ type: "photo", which: "otherSide", photo })}
          onClear={() => act({ type: "clear", which: "otherSide" })}
        />
        <div className="flex flex-col gap-3">
          {photos.otherSide && (
            <Button size="lg" onClick={() => void checkPhotos()}>
              Compare both sides
            </Button>
          )}
          <Button variant="secondary" onClick={() => void checkPhotos(true)}>
            Skip: use the first photo
          </Button>
        </div>
        <p className="text-base text-ink-soft">
          Another view may help. If we still cannot tell, ask your pharmacist
          before taking the pill.
        </p>
      </div>
    );

  return (
    <div className="flex flex-col gap-7">
      <div ref={headingRef} tabIndex={-1} className="outline-none">
        <h1 className="text-3xl font-bold tracking-[-0.015em] text-ink">
          {phase === "checking"
            ? "Checking your pill…"
            : phase === "error"
              ? "We couldn't finish the check"
              : earlyMessage
                ? "Let's try that photo again"
                : "Here is your result"}
        </h1>
        <p className="mt-3 text-lg text-ink-soft">
          {phase === "checking"
            ? "The four steps below are happening now."
            : "AI reads the photos. FDA records and code decide the result."}
        </p>
      </div>
      <FoundRedNotice red={red} besideRed={result?.verdict === "MISMATCH"} />
      {(!result || noLonger) && <HeldNotice red={red} onOther={other} />}
      <div className="flex gap-3">
        {[photos.label, photos.pill, photos.otherSide].map((photo, i) =>
          photo ? (
            <img
              key={i}
              src={photo.preview}
              alt={i === 0 ? "Your label photo" : "Your pill photo"}
              className="size-20 rounded-[var(--radius-row)] bg-foil object-cover shadow-[var(--shadow-soft)]"
            />
          ) : null,
        )}
      </div>
      {/* Check marks beside a "can't tell" would look like an all-clear, so the steps are only here until there is an answer. */}
      {!answer && (
        <CheckingSteps
          states={steps}
          className="rounded-[var(--radius-photo)] bg-foil p-2 sm:p-3"
        />
      )}
      {reading.imprint && !earlyMessage && (
        <div className="flex flex-wrap gap-2" aria-label="What the AI read">
          <span className="text-base font-semibold text-ink-soft">
            We read:
          </span>
          <span className="rounded-full bg-foil px-3 py-1 font-mono text-sm font-semibold text-ink">
            {reading.imprint}
          </span>
          {reading.colors && (
            <span className="rounded-full bg-foil px-3 py-1 text-sm font-semibold text-ink">
              {reading.colors}
            </span>
          )}
          <span className="rounded-full bg-foil px-3 py-1 text-sm font-semibold text-ink">
            {reading.shape}
          </span>
        </div>
      )}
      {earlyMessage && (
        <EarlyExit
          message={earlyMessage}
          onRetake={() => {
            // It is that same pill's photo that is taken again.
            if (unread?.mine) red.say({ same: [unread.mine] }, "one");
            act({ type: "restart", which:
              earlyMessage.includes("label") ||
                earlyMessage.includes("medicine")
                ? "label"
                : "pill" });
          }}
        />
      )}
      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-photo)] bg-[color-mix(in_srgb,var(--mismatch)_8%,white)] p-5 text-lg font-semibold text-mismatch"
        >
          {error}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Button variant="secondary" onClick={() => act({ type: "tryAgain" })}>
              Try again
            </Button>
            <Button variant="ghost" onClick={() => act({ type: "restart" })}>
              Start over
            </Button>
          </div>
        </div>
      )}
      {answer && noLonger && (
        <NoLongerSure red={red} onOther={other} onAgain={() => { red.say(null, "one"); act({ type: "restart", which: "pill" }); }} />
      )}
      {answer && !noLonger && (
        <>
          <ResultView
            result={answer.result}
            photo={answer.photos.pill?.preview}
            otherPhoto={answer.photos.otherSide?.preview}
            explanation={answer.explanation}
          />
          <UnreadNotice red={red} unread={unread ?? undefined} screen="one" told={told}
            onAgain={() => void checkPhotos(true, again)} onRetake={() => act({ type: "restart", which: "pill" })} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button variant="secondary" onClick={() => { red.say(null, "one"); act({ type: "restart" }); }}>
              <RotateCcw aria-hidden />
              Start over
            </Button>
            {answer.shareId && (
              <Link
                href={`/result/${answer.shareId}`}
                className={buttonVariants({ variant: "ghost" })}
              >
                Open shareable result
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function EarlyExit({
  message,
  onRetake,
}: {
  message: string;
  onRetake: () => void;
}) {
  return (
    <div className="rounded-[var(--radius-photo)] bg-[color-mix(in_srgb,var(--unsure)_8%,white)] p-5 sm:p-6">
      <p className="text-lg font-semibold text-ink">{message}</p>
      <div className="mt-4">
        <Button variant="secondary" onClick={onRetake}>
          <RotateCcw aria-hidden />
          Retake photo
        </Button>
      </div>
    </div>
  );
}
async function prepareImage(file: File): Promise<Photo> {
  if (
    !file.type.startsWith("image/") ||
    !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)
  )
    throw new Error(
      "That photo format isn't supported here. Choose a JPG, PNG, GIF, or WebP image.",
    );
  if (file.size > 15 * 1024 * 1024)
    throw new Error("That photo is too large. Choose a photo under 15 MB.");
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // The picture that is sent is the one that is shown, and it stays when the person leaves this page and comes back.
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { preview: dataUrl, dataUrl };
}
function Capture({
  kind,
  photo,
  takeLabel,
  onPhoto,
  onClear,
}: {
  kind: "label" | "pill";
  photo?: Photo;
  takeLabel: string;
  onPhoto: (photo: Photo) => void;
  onClear: () => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  async function handle(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setError(null);
      onPhoto(await prepareImage(file));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "That photo couldn't be prepared.",
      );
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn(
          "relative grid place-items-center overflow-hidden rounded-[var(--radius-photo)] bg-foil",
          kind === "label" ? "aspect-[4/3]" : "aspect-square sm:aspect-[4/3]",
        )}
      >
        {photo ? (
          <img
            src={photo.preview}
            alt={kind === "label" ? "Your label photo" : "Your pill photo"}
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center gap-3 px-6 text-center text-ink-soft">
            <span className="grid size-16 place-items-center rounded-full bg-white text-ink shadow-[var(--shadow-soft)]">
              {kind === "label" ? (
                <Camera className="size-7" aria-hidden />
              ) : (
                <PillGlyph />
              )}
            </span>
            <span className="text-lg">
              {kind === "label" ? "Your label goes here" : "One pill goes here"}
            </span>
          </div>
        )}
        <Brackets />
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-[var(--radius-row)] bg-[color-mix(in_srgb,var(--mismatch)_10%,white)] px-4 py-3 text-base font-semibold text-mismatch"
        >
          {error}
        </p>
      )}
      <input
        ref={cameraRef}
        aria-label={kind === "label" ? "Take label photo" : "Take pill photo"}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={handle}
      />
      <input
        ref={uploadRef}
        aria-label={kind === "label" ? "Upload label photo" : "Upload pill photo"}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={handle}
      />
      {photo ? (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            variant="secondary"
            onClick={() => {
              onClear();
              cameraRef.current?.click();
            }}
          >
            <RotateCcw aria-hidden />
            Retake
          </Button>
          <Button variant="ghost" onClick={() => uploadRef.current?.click()}>
            <ImageUp aria-hidden />
            Choose a different photo
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button variant="ink" onClick={() => cameraRef.current?.click()}>
            <Camera aria-hidden />
            {takeLabel}
          </Button>
          <Button
            variant="secondary"
            onClick={() => uploadRef.current?.click()}
          >
            <ImageUp aria-hidden />
            Upload a photo
          </Button>
        </div>
      )}
    </div>
  );
}
function Brackets() {
  const corner = "hidden";
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-4 sm:inset-5"
    >
      <span
        className={cn(
          corner,
          "top-0 left-0 rounded-tl-[14px] border-t-4 border-l-4",
        )}
      />
      <span
        className={cn(
          corner,
          "top-0 right-0 rounded-tr-[14px] border-t-4 border-r-4",
        )}
      />
      <span
        className={cn(
          corner,
          "bottom-0 left-0 rounded-bl-[14px] border-b-4 border-l-4",
        )}
      />
      <span
        className={cn(
          corner,
          "right-0 bottom-0 rounded-br-[14px] border-r-4 border-b-4",
        )}
      />
    </div>
  );
}
function PillGlyph() {
  return (
    <svg viewBox="0 0 28 28" className="size-7" aria-hidden>
      <ellipse
        cx="14"
        cy="14"
        rx="11"
        ry="7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <text
        x="14"
        y="15"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="7"
        fontWeight="700"
        fill="currentColor"
        fontFamily="var(--font-mono)"
      >
        I2
      </text>
    </svg>
  );
}
