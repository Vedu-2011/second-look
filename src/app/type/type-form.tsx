"use client";

import { useRef, useState } from "react";
import { FoundRedNotice, HeldNotice, NoLongerSure, SameBottle, useFoundRed } from "@/app/check/found-red";
import { UnreadNotice, UnreadSaid } from "@/app/check/unread-notice";
import type { Said } from "@/lib/bottle/unread";
import { Button } from "@/components/button";
import { ResultView } from "@/components/result-view";
import { isPositive } from "@/lib/no-match";
import { COLOR_CODES, SHAPE_CODES } from "@/lib/fda/codes";
import { EMPTY_TYPED, typedAnswer, typedProblem, typedPills, typedRequest, type TypedFields } from "@/lib/typed-check";
import { SCENARIOS } from "@/lib/demo-scenarios";
import { cn } from "@/lib/utils";

const input = "min-h-14 w-full rounded-[var(--radius-row)] bg-white px-4 text-lg shadow-[var(--shadow-soft)]";
function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) { return <label className="flex flex-col gap-2"><span className="text-base font-semibold">{label}</span>{children}{hint && <span className="text-sm text-ink-soft">{hint}</span>}</label>; }
function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) { return <button type="button" aria-pressed={selected} onClick={onClick} className={cn("flex min-h-12 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors", selected ? "bg-ink text-label" : "bg-white text-ink shadow-[var(--shadow-soft)] hover:bg-foil-deep")}>{children}</button>; }

/** A sample's answer can be green, and that says nothing about the pill in the person's hand. */
export function ResultHeading({ sample }: { sample: boolean }) {
  return sample ? <div role="note" className="mb-5 rounded-[var(--radius-card)] bg-foil p-5 sm:p-6"><h2 className="text-2xl font-bold">This is a sample, not your pill</h2><p className="mt-2 text-lg">The answer below is about the demo bottle you picked. To check your own pill, type in what your label and your pill say.</p></div>
    : <h2 className="mb-5 text-2xl font-bold">Here is your result</h2>;
}

export function TypeForm() {
  const [fields, setFields] = useState<TypedFields>(EMPTY_TYPED);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof typedAnswer>> | null>(null);
  /** The fields are those of a saved sample, so they say nothing about the bottle in front of the person. */
  const [sample, setSample] = useState(false);
  const red = useFoundRed();
  const [told, setTold] = useState<Said>();
  const [pill] = useState(typedPills);
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const set = <K extends keyof TypedFields>(key: K, value: TypedFields[K]) => { setFields(f => ({ ...f, [key]: value })); setResult(null); setSample(false); };
  async function submit(event?: React.FormEvent) {
    event?.preventDefault(); const bottle = red.asks(), unread = red.said("one"); setTold(unread); setLoading(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(typedRequest(fields, sample ? undefined : { ...red.numbers(bottle), red: red.counts, unread, pill: pill.next(!event) })) });
      const answer = await typedAnswer(response);
      setResult(answer);
      if (!sample) { red.say(null, "one"); pill.answered(); }
      if (!sample && answer.held) red.hold(bottle);
      if (!sample && isPositive(answer)) red.release(bottle);
      else if (!sample && answer.verdict !== "MISMATCH") red.unsure(bottle);
      else if (!sample) red.keep({ title: "The pill you typed in doesn't match your label.", instruction: "Don't take any pills from that bottle; call your pharmacy." }, undefined, bottle);
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (error) { setError(typedProblem(error)); }
    finally { setLoading(false); }
  }
  const other = () => { red.clear(); setResult(null); setError(""); };
  /** A check of the same bottle found something this answer couldn't know, on another screen or in another tab. */
  const noLonger = Boolean(!sample && result && isPositive(result) && red.noLonger);
  return <div className="space-y-10">
    <FoundRedNotice red={red} besideRed={!sample && result?.verdict === "MISMATCH"} />
    {(!result || noLonger) && <HeldNotice red={red} onOther={other} />}
    {(red.counts || red.begun) && <SameBottle red={red} disabled={loading} onOther={other} />}
    <section aria-label="Real demo bottle prefills"><p className="text-base text-ink-soft">Try the real demo bottles with typed readings:</p><div className="mt-3 flex flex-wrap gap-2">{SCENARIOS.map(s=><Button key={s.id} variant="secondary" disabled={loading} onClick={()=>{setFields({...EMPTY_TYPED,ndc:s.label.ndc??"",form:s.label.form??"tablet",side1:s.pill.imprintSides[0]??"",side2:s.pill.imprintSides[1]??"",colors:s.pill.colors,shape:s.pill.shape});setResult(null);setError("");setSample(true);}}>{s.title}</Button>)}</div></section>{!sample && <UnreadSaid red={red} screen="one" typed />}<form ref={formRef} onSubmit={submit} className="space-y-8" aria-busy={loading}>
    <fieldset disabled={loading} className="rounded-[var(--radius-photo)] bg-foil p-5 sm:p-7"><legend className="sr-only">Your bottle label</legend><h2 className="text-2xl font-bold">1. Your bottle label</h2>
      <div className="mt-5 flex flex-wrap gap-2"><Chip selected={fields.mode === "ndc"} onClick={() => set("mode", "ndc")}>Use the NDC</Chip><Chip selected={fields.mode === "name"} onClick={() => set("mode", "name")}>Use medicine name</Chip></div>
      <div className="mt-5">{fields.mode === "ndc" ? <Field label="NDC on the label" hint="The medicine's code, often near the bottom. Keep the dashes if printed."><input className={cn(input,"font-mono")} required value={fields.ndc} onChange={e => set("ndc", e.target.value)} placeholder="e.g. 70010-065" maxLength={20} /></Field> : <div className="grid gap-4 sm:grid-cols-2"><Field label="Medicine name"><input className={input} required value={fields.drugName} onChange={e => set("drugName", e.target.value)} placeholder="e.g. Metformin" maxLength={120} /></Field><Field label="Strength"><input className={cn(input,"font-mono")} required value={fields.strength} onChange={e => set("strength", e.target.value)} placeholder="e.g. 1,000 mg" maxLength={40} /></Field></div>}</div>
      <div className="mt-5"><Field label="Form on the label"><select className={input} value={fields.form} onChange={e => set("form", e.target.value)}><option value="tablet">Tablet</option><option value="capsule">Capsule</option></select></Field></div>
    </fieldset>
    <fieldset disabled={loading} className="rounded-[var(--radius-photo)] bg-foil p-5 sm:p-7"><legend className="sr-only">Your pill</legend><h2 className="text-2xl font-bold">2. Your pill</h2><p className="mt-2 text-base text-ink-soft">Look at one pill in good light. Turn it over to check both sides. We need its print, color and shape to be sure.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2"><Field label="Imprint on one side" hint="Letters and numbers printed or stamped on the pill."><input className={cn(input,"font-mono")} value={fields.side1} onChange={e => set("side1", e.target.value)} placeholder="e.g. G or 93" maxLength={40} /></Field><Field label="Other side (optional)"><input className={cn(input,"font-mono")} value={fields.side2} onChange={e => set("side2", e.target.value)} placeholder="Leave blank if none" maxLength={40} /></Field></div>
      <label className="mt-4 flex min-h-12 items-center gap-3 text-base"><input type="checkbox" className="size-5 accent-ink" checked={fields.uncertain} onChange={e => set("uncertain", e.target.checked)} />I&apos;m not sure I can read the letters</label>
      <fieldset className="mt-5"><legend className="mb-3 text-base font-semibold">Color (choose both if two-tone)</legend><div className="flex flex-wrap gap-2">{Object.values(COLOR_CODES).map(c => <Chip key={c.color} selected={fields.colors.includes(c.color)} onClick={() => set("colors", fields.colors.includes(c.color) ? fields.colors.filter(v => v !== c.color) : [...fields.colors, c.color].slice(-2))}><span className="size-4 rounded-full ring-1 ring-current/20" style={{ backgroundColor: c.hex }} aria-hidden />{c.name}</Chip>)}</div></fieldset>
      <fieldset className="mt-6"><legend className="mb-3 text-base font-semibold">Shape</legend><div className="flex flex-wrap gap-2">{["round", "oval", "capsule", "rectangle", "square", "triangle", "diamond"].map(shape => <Chip key={shape} selected={fields.shape === shape} onClick={() => set("shape", fields.shape === shape ? "" : shape)}>{shape[0].toUpperCase() + shape.slice(1)}</Chip>)}</div><details className="mt-3"><summary className="min-h-12 cursor-pointer py-2 text-base font-semibold">Other shapes</summary><div className="mt-2 flex flex-wrap gap-2">{Object.values(SHAPE_CODES).filter(s => !["round", "oval", "capsule", "rectangle", "square", "triangle", "diamond"].includes(s.shape)).map(s => <Chip key={s.shape} selected={fields.shape === s.shape} onClick={() => set("shape", s.shape)}>{s.name}</Chip>)}</div></details></fieldset>
    </fieldset>
    {error && <p role="alert" className="rounded-[var(--radius-row)] bg-foil p-4 font-semibold">{error}</p>}
    <Button type="submit" size="lg" disabled={loading}>{loading ? "Checking FDA records…" : "Check my pill"}</Button>
  </form>{result && <div ref={resultRef} tabIndex={-1} className="outline-none">{noLonger ? <NoLongerSure red={red} onOther={other} /> : <><ResultHeading sample={sample} /><ResultView result={result} />{!sample && <div className="mt-6 empty:hidden"><UnreadNotice red={red} unread={result.unread} screen="one" typed told={told} onAgain={() => void submit()} onRetake={() => { setResult(null); formRef.current?.scrollIntoView({ block: "start" }); formRef.current?.querySelector<HTMLInputElement>("input:not([type=checkbox])")?.focus({ preventScroll: true }); }} /></div>}</>}</div>}</div>;
}
