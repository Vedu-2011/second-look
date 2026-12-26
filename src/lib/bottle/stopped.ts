// What was already read when a check stops half-way (a limit is used up, the storage goes away, the page is closed).
// An error must not make a wrong print disappear: the bottle keeps the doubt, and no later photo of it is called fine.
import type { ResolvedLabelData } from "@/lib/check-service";
import type { PillReading } from "@/lib/verdict-engine";
import { foreignPrint } from "./ai-flag";
import type { BottleDependencies } from "./check-bottle";
import { looksUnlike } from "./look-differs";
import type { EarlierPhoto } from "./types";

/** What a stopped check that read something wrong leaves on its bottle: only a new check gets past it. */
export const STOPPED: EarlierPhoto = { red: false, question: false, held: true, pills: 0 };
/** How long a stopped check waits for answers that are already on their way. */
const LAST_ANSWERS_MS = 3_000;

/** Runs a check and calls `onDoubt` the moment an answer comes back that doesn't fit the label's medicine. */
export async function hearDoubts<T>(dependencies: BottleDependencies, run: (dependencies: BottleDependencies, known: (records: ResolvedLabelData) => void) => Promise<T>): Promise<T> {
  const { onDoubt, readPill, readPillGroup, readPhoto, readFlags } = dependencies;
  if (!onDoubt) return run(dependencies, () => {});
  const waiting = new Set<Promise<unknown>>();
  let versions: string[] = [], products: Parameters<typeof looksUnlike>[1] = [], heard = false;
  const doubt = (found: boolean): void => { if (found && !heard) { heard = true; onDoubt(); } };
  /** Without any FDA record there is nothing to compare a print with, and then no check can end fine anyway. */
  const foreign = (sides: readonly string[]): boolean => versions.length > 0 && foreignPrint(sides, versions);
  const wrong = (reading: PillReading): boolean => foreign(reading.imprintSides) || looksUnlike(reading, products);
  /** Same answer, same errors; we only listen along. */
  const listen = <A extends unknown[], R>(reader: ((...args: A) => Promise<R>) | undefined, speaksAgainst: (answer: R) => boolean) => reader && ((...args: A): Promise<R> => {
    const answer = reader(...args).then((r) => { doubt(speaksAgainst(r)); return r; }), done = answer.catch(() => {});
    waiting.add(done); void done.then(() => waiting.delete(done));
    return answer;
  });
  const heardReaders = {
    readPill: listen(readPill, wrong),
    readPillGroup: listen(readPillGroup, (group) => group.pills.some((p) => wrong({ ...p, pillVisible: true } as PillReading))),
    readPhoto: listen(readPhoto, (look) => Boolean(look.lost) || look.pills.some((p) => wrong({ ...p, pillVisible: true } as PillReading))),
    readFlags: listen(readFlags, (flags) => Boolean(flags.lost) || flags.pills.some((f) => f.answer === "does_not_match" || Boolean(f.unclear) || foreign([f.print]))),
  };
  try {
    return await run({ ...dependencies, ...Object.fromEntries(Object.entries(heardReaders).filter(([, reader]) => reader)) }, ({ data }) => {
      products = data?.labelProduct ? [data.labelProduct] : [];
      versions = [...products, ...(data?.sameDrugProducts ?? [])].flatMap((p) => (p.imprintRaw ? [p.imprintRaw] : []));
    });
  } catch (error) {
    if (!heard && waiting.size) await Promise.race([Promise.all(waiting), new Promise((done) => setTimeout(done, LAST_ANSWERS_MS))]);
    throw error;
  }
}
