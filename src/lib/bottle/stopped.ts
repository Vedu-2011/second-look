// What was already read when a check stops half-way (a limit is used up, the storage goes away, the page is closed).
// An error must not make a wrong print disappear: the bottle keeps the doubt, and no later photo of it is called fine.
import type { ResolvedLabelData } from "@/lib/check-service";
import * as readers from "@/lib/ai/readers";
import type { Product } from "@/lib/fda/types";
import type { PillReading } from "@/lib/verdict-engine";
import { foreignPrint, type FlagReader } from "./ai-flag";
import type { BottleDependencies } from "./check-bottle";
import { speaksAgainstAll } from "./green-gate";
import { productsIn } from "./look-differs";
import type { PhotoReader } from "./photo-look";
import { againstMatched, lookOf, matchedIn, withLooks } from "./seen-looks";
import type { BottlePill, EarlierPhoto, SeenLook } from "./types";

/** What a stopped check that read something wrong leaves on its bottle: only a new check gets past it. */
export const STOPPED: EarlierPhoto = { red: false, question: false, held: true, pills: 0 };
/** How long a stopped check waits for answers that are already on their way. */
const LAST_ANSWERS_MS = 3_000;

/** What a check hears on the way: it says which records may be right, and asks what was said against them. */
export type Hearing = { known: (records: ResolvedLabelData, labelName?: string | null) => void;
  /** A look, now or in a photo before this one, speaks against the label's medicine or against the records these pills were matched to. */
  against: (pills: readonly BottlePill[]) => boolean;
  looks: () => SeenLook[] };
/** Runs a check and calls `onDoubt` the moment an answer comes back that doesn't fit the label's medicine. `before`: the looks of the photos it follows. */
export async function hearDoubts<T>(dependencies: BottleDependencies, run: (dependencies: BottleDependencies, hearing: Hearing) => Promise<T>, before: readonly SeenLook[] = []): Promise<T> {
  const { onDoubt = () => {}, readPill = readers.readPill, readPillGroup = readers.readPillGroup } = dependencies;
  const readPhoto: PhotoReader = (...args) => (dependencies.readPhoto ?? readers.readPhoto)(...args), readFlags: FlagReader = (...args) => (dependencies.readFlags ?? readers.readFlags)(...args);
  const waiting = new Set<Promise<unknown>>();
  let versions: string[] = [], products: readonly Product[] = [], name: string | null | undefined, heard = false, spoke = false;
  const seen: PillReading[] = [], looks = (): SeenLook[] => withLooks(before, seen.map(lookOf));
  const doubt = (found: boolean): void => { if (found && !heard) { heard = true; onDoubt(); } };
  /** Without any FDA record there is nothing to compare a print with, and then no check can end fine anyway. */
  const foreign = (sides: readonly string[]): boolean => versions.length > 0 && foreignPrint(sides, versions);
  const wrong = (reading: PillReading): boolean => { seen.push(reading); return says(foreign(reading.imprintSides)) || speaksAgainstAll(reading, products, name); };
  /** Speaks against every maker's version, so it doesn't matter which one the pills turn out to be. */
  const says = (against: boolean): boolean => { if (against) spoke = true; return against; };
  /** Same answer, same errors; we only listen along. */
  const listen = <A extends unknown[], R>(reader: (...args: A) => Promise<R>, speaksAgainst: (answer: R) => boolean) => ((...args: A): Promise<R> => {
    const answer = reader(...args).then((r) => { doubt(speaksAgainst(r)); return r; }), done = answer.catch(() => {});
    waiting.add(done); void done.then(() => waiting.delete(done));
    return answer;
  });
  const heardReaders = {
    readPill: listen(readPill, wrong),
    readPillGroup: listen(readPillGroup, (group) => says(Boolean(group.lost)) || group.pills.filter((p) => wrong({ ...p, pillVisible: true } as PillReading)).length > 0),
    readPhoto: listen(readPhoto, (look) => says(Boolean(look.lost)) || look.pills.filter((p) => wrong({ ...p, pillVisible: true } as PillReading)).length > 0),
    readFlags: listen(readFlags, (flags) => says(Boolean(flags.lost) || flags.pills.some((f) => f.answer === "does_not_match" || Boolean(f.unclear) || foreign([f.print])))),
  };
  try {
    return await run({ ...dependencies, ...heardReaders }, { looks, known: ({ data }, labelName) => {
      name = labelName;
      // Without an NDC on the label any maker's version may be the right one.
      products = data?.labelProduct ? [data.labelProduct] : data?.sameDrugProducts ?? [];
      versions = [...(data?.labelProduct ? [data.labelProduct] : []), ...(data?.sameDrugProducts ?? [])].flatMap((p) => (p.imprintRaw ? [p.imprintRaw] : []));
    }, against: (pills) => {
      const matched = productsIn(pills);
      return spoke || seen.some((reading) => speaksAgainstAll(reading, matched.length ? matched : products, name)) || againstMatched(looks(), matchedIn(pills), name);
    } });
  } catch (error) {
    if (!heard && waiting.size) await Promise.race([Promise.all(waiting), new Promise((done) => setTimeout(done, LAST_ANSWERS_MS))]);
    // Not a word against the label yet, but the next photo may show which version is in the bottle.
    dependencies.onStopped?.(looks());
    throw error;
  }
}
