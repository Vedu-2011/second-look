// Presentation only. None of these states participate in verdicts, quota or follow-up planning.
import type { BottleClump, BottlePill, BottleResult } from './types';
export type BottleDisplayState = 'match' | 'matchedEarlier' | 'mismatch' | 'faceDown' | 'odd' | 'unsure' | 'looksLike' | 'readAs';
/** A pill the way it is shown. `openBefore`: another photo of this bottle left a red or a doubt, so no pill of it gets a tick. */
type ShownPill = BottlePill & { openBefore?: true };
/** Whether that photo's answer was a fine one. A saved page never repeats it. */
export const wasFine = ({ decision: { verdict } }: BottleResult): boolean => verdict === 'MATCH' || verdict === 'LOOKS_RIGHT';
/** The result as it is shown: with something still open from another photo, a pill that was read as the label's is only that. */
export function shownResult(result: BottleResult): BottleResult {
  const { earlier, decision } = result, fine = decision.verdict === 'MATCH' || decision.verdict === 'LOOKS_RIGHT';
  return !fine && (earlier?.red || earlier?.question || earlier?.held) ? { ...result, pills: result.pills.map((p): ShownPill => ({ ...p, openBefore: true })) } : result;
}
/** On a saved page: whatever was read that day says nothing about the pills in the bottle now, so none of them gets a tick. */
export const savedResult = (result: BottleResult): BottleResult => ({ ...result, pills: result.pills.map((p): ShownPill => ({ ...p, openBefore: true })) });
export function bottleDisplayState(p: ShownPill): BottleDisplayState {
  const state = ownState(p);
  return p.openBefore && (state === 'match' || state === 'matchedEarlier' || state === 'looksLike') ? 'readAs' : state;
}
function ownState(p: BottlePill): BottleDisplayState {
  if (p.carried) return p.previousVerdict === 'MATCH' || p.previousVerdict === 'SAME_MEDICINE_DIFFERENT_MAKER' ? 'matchedEarlier' : 'unsure';
  if (p.result.verdict === 'MISMATCH') return 'mismatch';
  if (p.consensus) return 'looksLike';
  if (p.faceDown) return 'faceDown';
  if (p.odd) return 'odd';
  return p.result.verdict === 'UNSURE' ? 'unsure' : 'match';
}
/** A wrong pill's row leads with what its print says (phase 11b). Words only; the verdict is the engine's. */
export function mismatchLead(p: BottlePill): string | null {
  if (p.aiFlag && p.result.verdict === 'MISMATCH') return "The AI looked at all the pills together and picked this one out as another medicine. We couldn't read a print that says which one.";
  const print = p.result.pill.imprintSides.join(' / ');
  if (p.result.verdict !== 'MISMATCH' || !print) return null;
  const drug = (p.result.label.drugName ?? '').split(/\s+/)[0] ?? '';
  const named = drug ? drug[0].toUpperCase() + drug.slice(1).toLowerCase() : '';
  if (p.result.identifiedAs?.title) return `Its print says ${print}. That's ${p.result.identifiedAs.title}, not your ${named || 'medicine'}.`;
  if (!named) return `Its print says ${print}. That's not on any version of your medicine.`;
  return `Its print says ${print}. That's not on any ${named.toLowerCase()}${p.result.label.strength ? ` ${p.result.label.strength}` : ''}.`;
}
export const BOTTLE_SYMBOL = { match: '✓', matchedEarlier: '✓', mismatch: '×', faceDown: '↻', odd: '!', unsure: '?', looksLike: '≈', readAs: '•' } as const;
export const BOTTLE_WORD = { match: 'Matches', matchedEarlier: 'Matched in your first photo', mismatch: "Doesn't match", faceDown: 'Writing face-down', odd: 'Looks different', unsure: "Can't tell", looksLike: "Looks like the confirmed ones", readAs: "Read as your medicine in this photo" } as const;
export const BOTTLE_LEGEND = { ...BOTTLE_WORD, matchedEarlier: 'Matched earlier' } as const;
export const needsAttention = (p: BottlePill) => !['match', 'matchedEarlier', 'looksLike', 'readAs'].includes(bottleDisplayState(p)) || Boolean(p.odd || p.appearanceWarning);
export function bottleSummary(pills: readonly BottlePill[]) {
  const readAs = pills.filter(p => bottleDisplayState(p) === 'readAs').length;
  const current = pills.filter(p => bottleDisplayState(p) !== 'readAs' && !p.carried && ['MATCH','SAME_MEDICINE_DIFFERENT_MAKER'].includes(p.result.verdict)).length;
  const earlier = pills.filter(p => bottleDisplayState(p) === 'matchedEarlier').length;
  const wrong = pills.filter(p => !p.carried && p.result.verdict === 'MISMATCH').length;
  const looks = pills.filter(p => bottleDisplayState(p) === 'looksLike').length;
  const unsure = pills.length - current - earlier - wrong - looks - readAs;
  return [readAs ? `${readAs} read as your medicine in this photo` : '', looks ? `${looks} look alike` : '', current ? `${current} match` : '', wrong ? (earlier ? `${wrong} ${wrong === 1 ? "mismatch" : "mismatches"}` : `${wrong} ${wrong === 1 ? "doesn't" : "don't"} match`) : '', earlier ? `${earlier} matched earlier` : '', unsure ? `${unsure} ${earlier ? "unsure" : "can't tell"}` : ''].filter(Boolean).join(' · ');
}
const numbers = (ns: number[]) => ns.length > 1 ? `${ns.slice(0,-1).join(', ')} and ${ns.at(-1)}` : String(ns[0]);
export function followUpDisplayNote(result: BottleResult) {
  const f = result.followUp;
  if (!f) return null;
  if (f.mode === 'fresh') return f.note;
  if (!f.reread.length) return 'These readings are from your first photo. We did not read them again.';
  const read = f.reread.length === result.pills.length ? `We read all ${f.reread.length} pills again.` : `We read ${f.reread.length === 1 ? 'pill' : 'pills'} ${numbers(f.reread)} again.`;
  return `${read}${f.reused ? ` The other ${f.reused} ${f.reused === 1 ? 'is' : 'are'} from your first photo.` : ''}`;
}

const confirmedNow = (p: ShownPill) => !p.openBefore && !p.carried && ['MATCH', 'SAME_MEDICINE_DIFFERENT_MAKER'].includes(p.result.verdict);
export const isRedMode = (pills: readonly BottlePill[]) => pills.some(p => !p.carried && p.result.verdict === 'MISMATCH');
/** Red mode: the screen is about the wrong pill. Other pins dim; a confirmed match keeps its ✓. */
export type MarkerState = BottleDisplayState | 'dimMatch' | 'dim';
export function markerState(p: BottlePill, red: boolean): MarkerState {
  const s = bottleDisplayState(p);
  if (!red || s === 'mismatch') return s;
  return s === 'readAs' ? s : confirmedNow(p) ? 'dimMatch' : 'dim';
}
export const MARKER_SYMBOL: Record<MarkerState, string> = { ...BOTTLE_SYMBOL, dimMatch: '✓', dim: '' };
/** "The other 9 pills: 7 match, 2 not fully checked. It doesn't matter now, this bottle has a wrong pill." */
export function otherPillsLine(pills: readonly BottlePill[]) {
  const others = pills.filter(p => !(p.result.verdict === 'MISMATCH' && !p.carried));
  if (!others.length) return null;
  const match = others.filter(confirmedNow).length, readAs = others.filter(p => bottleDisplayState(p) === 'readAs').length, rest = others.length - match - readAs;
  const parts = [match ? `${match} match` : '', readAs ? `${readAs} read as your medicine in this photo` : '', rest ? `${rest} not fully checked` : ''].filter(Boolean).join(', ');
  return `The other ${others.length} ${others.length === 1 ? 'pill' : 'pills'}: ${parts}. It doesn't matter now, this bottle has a wrong pill.`;
}
/** Every mark that appears on screen, in a fixed order, including the dashed "Not read" circle. */
export function bottleLegend(pills: readonly BottlePill[], clumps: readonly BottleClump[], red: boolean) {
  const order: MarkerState[] = red ? ['mismatch', 'dimMatch', 'readAs', 'dim'] : ['match', 'mismatch', 'unsure', 'odd', 'faceDown', 'matchedEarlier', 'looksLike', 'readAs'];
  const words: Record<MarkerState, string> = { ...BOTTLE_LEGEND, dimMatch: 'Matches', dim: 'Not fully checked' };
  const present = new Set(pills.map(p => markerState(p, red)));
  const items: { key: MarkerState | 'notRead'; symbol: string; label: string }[] = order.filter(s => present.has(s)).map(s => ({ key: s, symbol: MARKER_SYMBOL[s], label: words[s] }));
  if (clumps.some(c => !c.pile && !c.minor && !c.readAsOne)) items.push({ key: 'notRead', symbol: '◌', label: 'Not read' });
  return items;
}
/** Where in this photo the app itself saw no pill, so the person knows which thing they are asked about. */
export function noPillWhere({ pills, clumps = [] }: BottleResult): string | undefined {
  const at = pills.filter(p => p.noPill).map(p => p.number), dashed = clumps.filter(c => !c.pile && !c.minor && !c.readAsOne), empty = dashed.filter(c => c.noPill).length;
  const circles = !empty ? '' : dashed.length === 1 ? 'in the dashed circle' : empty === dashed.length ? 'in the dashed circles' : `in ${empty} of the ${dashed.length} dashed circles`;
  const spots = [at.length ? `at ${at.length === 1 ? 'number' : 'numbers'} ${numbers(at)}` : '', circles].filter(Boolean).join(' and ');
  return spots ? `We saw no pill ${spots}.` : undefined;
}
