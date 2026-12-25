import { ArrowUpRight } from "lucide-react";
import { pageMeta } from "@/lib/page-meta";
import { PRIVACY_CONTACT, PRIVACY_LEAD, PRIVACY_LINKS, PRIVACY_REMOVE, PRIVACY_SECTIONS, PRIVACY_UPDATED } from "@/lib/privacy-words";

export const metadata = pageMeta({ title: "Privacy", description: "What happens to your label and pill photos, what Second Look keeps, for how long, and which companies are involved.", path: "/privacy" });

const chip = "inline-flex min-h-12 items-center gap-1.5 rounded-full bg-foil px-4 text-base font-semibold text-ink hover:bg-foil-deep";

export default function PrivacyPage() {
  return (
    <div className="mx-auto w-full max-w-[45rem] px-5 pt-10 sm:px-8 sm:pt-14">
      <h1 className="text-4xl font-bold tracking-[-0.025em] text-ink">Privacy</h1>
      <p className="mt-4 text-lg text-pretty text-ink">{PRIVACY_LEAD}</p>
      <p className="mt-3 text-base text-ink-soft">Last updated {PRIVACY_UPDATED}.</p>
      {PRIVACY_SECTIONS.map((s) => (
        <section key={s.id} id={s.id} className="mt-12">
          <h2 className="text-2xl font-bold tracking-[-0.01em] text-ink">{s.title}</h2>
          <div className="mt-3 flex flex-col gap-3">
            {s.points.map((p) => <p key={p} className="text-lg text-pretty text-ink">{p}</p>)}
          </div>
        </section>
      ))}
      <section id="ask" className="mt-12 rounded-[var(--radius-photo)] bg-foil p-5 sm:p-7">
        <h2 className="text-2xl font-bold tracking-[-0.01em] text-ink">To get something removed, or ask me something</h2>
        {PRIVACY_REMOVE.map((p) => <p key={p} className="mt-3 text-lg text-pretty text-ink">{p}</p>)}
        <a href={PRIVACY_CONTACT} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-12 items-center gap-1.5 rounded-full bg-white px-4 text-base font-semibold text-ink hover:bg-foil-deep">Write on GitHub<ArrowUpRight className="size-4 text-ink-soft" aria-hidden /></a>
      </section>
      <h2 className="mt-12 text-2xl font-bold tracking-[-0.01em] text-ink">Their own rules</h2>
      <ul className="mt-4 flex flex-wrap gap-2">
        {PRIVACY_LINKS.map((l) => <li key={l.href}><a href={l.href} target="_blank" rel="noreferrer" className={chip}>{l.label}<ArrowUpRight className="size-4 text-ink-soft" aria-hidden /></a></li>)}
      </ul>
    </div>
  );
}
