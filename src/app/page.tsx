/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { ButtonLink } from "@/components/button";
import { HomeTry } from "@/components/home-try";
import { PillDrawing, type PillHighlight } from "@/components/pill-drawing";
import { instructionFor } from "@/components/result-view";
import { VerdictField } from "@/components/verdict-field";
import type { CheckResult } from "@/lib/check-service";
import { productName } from "@/lib/fda/concept";
import { dailyMedUrl, formatDate } from "@/lib/fda/fixtures";
import { drugGroup } from "@/lib/fda/rxnav";
import type { Product } from "@/lib/fda/types";
import { displayImprint } from "@/lib/match/imprint";
import { readingAppearance } from "@/lib/match/reading";
import { SAMPLE_RESULTS } from "@/lib/sample-results";
import { SAMPLES } from "@/lib/samples";
import { VERDICT_COPY } from "@/lib/verdict";

// Right pill: the saved PHOTO check. Wrong pill: the computed check from typed pill details, because the saved
// photo of that pill came back "We can't tell". Never show that photo beside "Doesn't match".
const right = SAMPLES.find((s) => s.scenario.id === "match")!.result;
const wrong = SAMPLE_RESULTS.find((s) => s.scenario.id === "mismatch")!.result;
const maker = SAMPLE_RESULTS.find((s) => s.scenario.id === "different-maker")!.result;

// The FDA's ";" can mean "other side" or "next line" (see decide-bottle.ts). The real photo shows G and 12 on one face,
// so the record is drawn on one face too.
function FdaPill({ p, highlight }: { p: Product; highlight?: PillHighlight }) {
  return <PillDrawing shapeCode={p.shapeCode ?? ""} colorCodes={p.colorCodes} sizeMm={p.sizeMm ?? 12} imprintSides={[displayImprint(p.imprintRaw).split(" / ").join(" ")]} score={p.scored ? 2 : 1} highlight={highlight} pxPerMm={11} />;
}

function LabelLink({ result: r, setId }: { result: CheckResult; setId?: string }) {
  if (!setId) return null;
  const date = r.labels[setId]?.publishedDate;
  return <a className="home-source" href={dailyMedUrl(setId)} target="_blank" rel="noreferrer">FDA DailyMed label{date ? `, published ${formatDate(date)}` : ""}<span className="sr-only"> (opens in a new tab)</span></a>;
}

function HomeResult({ result: r, pill, note, more }: { result: CheckResult; pill: ReactNode; note: string; more?: ReactNode }) {
  const reference = r.matchedProduct ?? r.expected;
  return <>
    <VerdictField verdict={r.verdict} instruction={instructionFor(r)} live={false} />
    <p className="home-note">{note} {more}</p>
    <div className="home-compare">
      <figure><figcaption>What&apos;s in your bottle</figcaption><div className="home-pill">{pill}</div><p className="font-mono">{r.pill.imprintSides.join(" / ")}</p>{r.identifiedAs && <><p className="home-listed">Listed for {productName(r.identifiedAs)}</p><LabelLink result={r} setId={r.identifiedAs.setId} /></>}</figure>
      {reference && <figure><figcaption>What the FDA says it should look like</figcaption><div className="home-pill"><FdaPill p={reference} highlight={r.highlight} /></div><p>{productName(reference)}</p><LabelLink result={r} setId={reference.setId} /></figure>}
    </div>
  </>;
}

async function VersionCount() {
  await connection();
  const group = await drugGroup("310965").catch(() => null);
  return <strong>{group ? group.products.length.toLocaleString("en-US") : "Many"}</strong>;
}

export default function Home() {
  const look = readingAppearance(wrong.pill);
  return <div className="home-page">
    <section className="home-hero">
      <h1>Is this the<br className="sm:hidden" /> right pill?</h1>
      <p className="hero-line">For anyone with a new refill: snap the pharmacy label and one pill, and see if the pill matches the FDA record for your medicine.</p>
      <HomeTry
        rightText={`${VERDICT_COPY[right.verdict].word}. ${instructionFor(right)}`}
        wrongText={`${VERDICT_COPY[wrong.verdict].word}. ${instructionFor(wrong)}`}
        right={<HomeResult result={right} pill={<img src="/home/right-pill.webp" width={500} height={330} alt="Photo of a white oval pill stamped G and 12" />} note="Real pill photo, made-up label, real FDA record." more={<Link href="/samples/match">See the full check</Link>} />}
        wrong={<HomeResult result={wrong} pill={<PillDrawing shapeCode={look.shapeCode} colorCodes={look.colorCodes} sizeMm={wrong.identifiedAs?.sizeMm ?? 12} imprintSides={wrong.pill.imprintSides} highlight={wrong.highlight} pxPerMm={11} />} note="Typed pill details, not a photo. Size isn't measured. Made-up label, real FDA records." more={<Link href="/type">Type in your own</Link>} />}
      />
    </section>

    <section className="home-band"><div className="home-container home-section">
      <h2 className="home-stat"><span>51.5 million</span> pharmacy dispensing errors a year in the US.</h2>
      <a href="https://pubmed.ncbi.nlm.nih.gov/12688437/" className="home-text-link">Flynn et al., 2003 <span aria-hidden>›</span></a>
      <p className="home-lead">A refill that looks different can change more than your routine. Color changes were linked to <strong>34%</strong> higher odds of stopping heart medicine; shape changes, <strong>66%</strong>. <a href="https://pubmed.ncbi.nlm.nih.gov/25023248/">Kesselheim et al., 2014 <span aria-hidden>›</span></a></p>
    </div></section>

    <section className="home-section home-container">
      <h2 className="section-title">AI reads. Code decides.</h2>
      <p className="home-lead">Claude reads the visible text and appearance in your photos. Plain code compares them with every maker&apos;s FDA record and makes the decision. Explanations are checked against the facts.</p>
      <dl className="home-facts">
        <div><dt>Same medicine, new look</dt><dd>Refills can change appearance. A softgel stamped IB 200 can be the same medicine and strength as Advil. The IB 200 version is sold by {maker.matchingListings?.sellers.length ?? "several"} companies.</dd></div>
        <div><dt>Every maker, every version</dt><dd><Suspense fallback={<strong>Many</strong>}><VersionCount /></Suspense> versions of ibuprofen 200 mg, from every maker. <Link href="/sources">Live record counts <span aria-hidden>›</span></Link></dd></div>
        <div><dt>“Can&apos;t tell” beats guessing</dt><dd>If the photo or the records aren&apos;t clear, we say so. Your pharmacist is the next step.</dd></div>
      </dl>
    </section>

    <section className="home-band"><div className="home-section home-container">
      <h2 className="section-title">Tested on 150 photos it had never seen.</h2>
      <div className="tested-numbers"><div><strong>83 of 88</strong><p>right when it answered</p></div><div><strong>4 vs 9</strong><p>false alarms versus asking AI directly</p></div></div>
      <Link href="/research" className="home-text-link">Read the research <span aria-hidden>›</span></Link>
    </div></section>

    <section className="home-section home-container home-final">
      <h2 className="section-title">Take a second look.</h2>
      <ButtonLink href="/check">Check a pill</ButtonLink>
      <Link href="/type" className="home-text-link">No camera? Type what&apos;s on your pill <span aria-hidden>›</span></Link>
    </section>
  </div>;
}
