// The words and the amounts on a label, read the same way everywhere: against the FDA record (label-agreement.ts) and against
// another photo of the same label (bottle/label-merge.ts).

/** Words on a label that say nothing about which medicine it is. */
export const FILLER: ReadonlySet<string> = new Set("tablet tablets tab tabs caplet caplets capsule capsules cap caps softgel softgels oral film coated generic for usp mg mcg g ml and release acting".split(" "));
/** The salt a medicine is made with ("hydrochloride") says nothing about which medicine it is. */
export const SALTS: ReadonlySet<string> = new Set(("hydrochloride dihydrochloride hydrobromide sodium disodium potassium calcium magnesium sulfate succinate tartrate bitartrate maleate besylate mesylate tosylate phosphate acetate "
  + "citrate fumarate hemifumarate hyclate nitrate mononitrate dinitrate bromide chloride pamoate gluconate lactate monohydrate dihydrate trihydrate anhydrous hydrate medoxomil axetil").split(" "));
/** Unless the salt is the medicine itself ("potassium chloride"). */
export const withoutSalts = (words: readonly string[]): string[] => { const core = words.filter((w) => !SALTS.has(w)); return core.length ? core : [...words]; };

/** Units we can compare: how many milligrams (or units, or mEq) one of them is. */
const UNITS: Readonly<Record<string, readonly [kind: string, factor: number]>> = {
  mg: ["mg", 1], g: ["mg", 1000], gm: ["mg", 1000], mcg: ["mg", 0.001], ug: ["mg", 0.001], unit: ["unit", 1], unt: ["unit", 1], iu: ["unit", 1], meq: ["meq", 1],
};
export const AMOUNT = /(\d+(?:\.\d+)?|\.\d+)\s*(?:(mg|mcg|ug|gm|g|ml|hr|hour|unit|unt|iu|meq|%)s?)?(?![a-z\d])/gi;
/** "500 24HR" is 500 mg for 24 hours: the hours are no unit for the number before them. */
const HOURS = /^(?:hr|hour)$/i;
const DIGITS_KEPT = 9;
/** Wide letters, the micro sign and units in full, all written the short way. */
export const plain = (text: string): string => text.normalize("NFKC").replace(/\u03bcg/gi, "mcg").replace(/\bmilligrams?\b/gi, "mg").replace(/\bmicrograms?\b/gi, "mcg").replace(/\bgrams?\b/gi, "g");

/** Letters of every alphabet count, so a name in another one is a name we don't know, not an empty one. */
export const wordsOf = (text: string): string[] => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\bhcl\b/g, "hydrochloride").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** "5-325 mg" is 5 mg and 325 mg: a number without a unit has the next one's. Hours and mL are not amounts we can compare. */
export function amountsIn(text: string, bareIsMilligrams = false): string[] {
  const found = [...text.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(AMOUNT)];
  const unitAt = (i: number): string | undefined => (found[i][2] ?? found.slice(i).find((m) => m[2] && !HOURS.test(m[2]))?.[2])?.toLowerCase() ?? (bareIsMilligrams ? "mg" : undefined);
  return found.flatMap((m, i) => { const unit = UNITS[unitAt(i) ?? ""]; return unit ? [`${Number((Number(m[1]) * unit[1]).toPrecision(DIGITS_KEPT))} ${unit[0]}`] : []; });
}
const OTHER_UNIT = /^(?:ml|hr|hour|%)$/i;
/** The numbers with a unit that is no amount of the medicine: how many mL it is in, how many hours it works, a percentage. */
export const othersIn = (text: string): string[] => [...text.matchAll(AMOUNT)].flatMap((m) => (m[2] && OTHER_UNIT.test(m[2]) ? [`${Number(m[1])} ${m[2].toLowerCase()}`] : []));
export const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.every((one) => b.includes(one)) && b.every((one) => a.includes(one));
