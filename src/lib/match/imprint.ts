// Imprint matching: the strongest clue to what a pill is. Pure functions.
//
// FDA imprints (RxNav IMPRINT_CODE) separate sides with ";" ("44;291") and sometimes add descriptor words
// ("Advil;asymmetrical;underline", "logo;M"). A photo usually shows ONE side, so the pill's tokens only need to be
// found among the FDA tokens, in any order.

export type ImprintMatch = "exact" | "close" | "none";

/** Descriptor words the FDA mixes into imprint text. Not things stamped on the pill. No single letters here: "A" can be a real imprint. */
export const IMPRINT_STOPWORDS = new Set([
  "LOGO",
  "UNDERLINE",
  "UNDERLINED",
  "ASYMMETRICAL",
  "SYMMETRICAL",
  "BISECT",
  "BISECTED",
  "SCORE",
  "SCORED",
  "SCORELINE",
  "DEBOSSED",
  "DEBOSS",
  "EMBOSSED",
  "ENGRAVED",
  "PRINTED",
  "IMPRINT",
  "IMPRINTED",
  "SIDE",
  "BLANK",
  "PLAIN",
  "NONE",
  "SYMBOL",
  "IMAGE",
  "DESIGN",
  "AND",
  "THE",
  "WITH",
  "ON",
  "OF",
  "ONE",
  "OTHER",
]);

/** "I-2" / "i 2" / "I.2" → "I2" (one token). */
export function normalizeToken(token: string) {
  return token.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * FDA imprint or pill reading → tokens. Splits sides on ";" and words on spaces/commas, drops descriptor words.
 * Accepts one string or one string per side.
 */
export function tokenizeImprint(raw: string | readonly string[] | null | undefined): string[] {
  if (!raw) return [];
  const sides = typeof raw === "string" ? [raw] : raw;
  return sides
    .flatMap((s) => s.split(/[;,]/))
    .flatMap((side) => {
      const words = side.split(/\s+/).map(normalizeToken).filter(Boolean);
      return words.filter((w) => !IMPRINT_STOPWORDS.has(w));
    });
}

// Characters a camera (or a person) easily mixes up on a tiny stamped pill.
const CONFUSABLE: Record<string, string> = { "0": "O", "1": "I", L: "I", "5": "S", "8": "B", "2": "Z", "6": "G" };

export function foldConfusables(token: string) {
  return [...token].map((c) => CONFUSABLE[c] ?? c).join("");
}

/** True when every pill token is found in the FDA tokens (each FDA token used once). */
function covers(fda: string[], pill: string[]) {
  const pool = [...fda];
  for (const t of pill) {
    const i = pool.indexOf(t);
    if (i === -1) return false;
    pool.splice(i, 1);
  }
  return true;
}

function sameJoined(fda: string[], pill: string[]) {
  // "I 2" read as two tokens vs FDA "I2" (or the other way round).
  return fda.join("") === pill.join("");
}

function tokensMatch(fda: string[], pill: string[]) {
  return covers(fda, pill) || sameJoined(fda, pill) || (pill.length > 1 && fda.some((f) => f === pill.join("")));
}

export type ImprintComparison = {
  result: ImprintMatch;
  /** The pill showed only some of the FDA sides (normal: a photo shows one side). */
  partial: boolean;
  /** A possible look-alike, not enough evidence for a pass. */
  requiresExact?: true;
};

/** A reader's own words about where the print is ("on cap", "(faint)"). They are not stamped on the pill. */
export const WHERE = /\bon (?:the )?(?:(?:white|yellow|orange|pink|red|green|blue|purple|brown|black|gray|grey|beige|tan|turquoise|light|dark|other|top|bottom|left|right|upper|lower) )?(?:cap|body|top|bottom|left|right|half)(?: half)?\b/g;
const IN_BRACKETS = /\([a-z ,-]*\)/g;
/** The words such a note is made of. A bracket with any other word in it ("(teva)") can be a name that was stamped on the pill. */
const NOTE_WORDS = new Set(("a an the of on in at with and or to by is not no very some side sides part partly partially mostly obscured unclear faint fainter blurry blurred worn faded hidden covered cut off "
  + "rotated upside down turned legible illegible readable unreadable visible invisible seen blank plain scored score line lines bar bisect bisected half halves cap body top bottom left right upper lower center middle edge "
  + "inner outer inside between vertical horizontal logo symbol mark marks marking markings icon drawing shape shaped style stylized debossed embossed engraved printed imprint imprinted print text letter letters number numbers "
  + "digit digits character characters rectangle rectangular rounded round oval circle circular square triangle triangular inverted striped hexagon diamond star heart arrow crescent moon hourglass wave leaf arch like looks "
  + "likely possibly maybe probably reading glare shadow blur light dark pale white yellow orange pink red green blue purple brown black gray grey beige tan turquoise company maker manufacturer brand perhaps possible probable unsure uncertain invisible partial guess guessed other else").split(" "));
/** The note words that only say where the print is, or what a drawing looks like. Every other note ("(half)", "(maybe not)", "(faint)") leaves a doubt about the print. */
const PLACE_WORDS = new Set(("a an the of on in at with and to by is side sides rotated upside down turned score scored line lines bar bisect bisected cap body top bottom left right upper lower center middle edge "
  + "inner outer inside between vertical horizontal logo symbol mark marks marking markings icon drawing shape shaped style stylized debossed embossed engraved printed imprint imprinted print text letter letters number numbers "
  + "digit digits character characters rectangle rectangular rounded round oval circle circular square triangle triangular inverted striped hexagon diamond star heart arrow crescent moon hourglass wave leaf arch "
  + "company maker manufacturer brand").split(" "));
export const isNoteWord = (word: string): boolean => NOTE_WORDS.has(word.toLowerCase());
/** A note in brackets that says more than a place or a drawing. "(teva)" is no note: it stays in the print. */
export const hasDoubtNote = (text: string): boolean => (text.match(/\([^()]*\)/g) ?? []).some((note) => (note.match(/[a-z]+/gi) ?? [])
  .some((word) => (isNoteWord(word) || IMPRINT_STOPWORDS.has(word.toUpperCase())) && !PLACE_WORDS.has(word.toLowerCase())));
const withoutNotes = (text: string): string => text.replace(WHERE, " ").replace(IN_BRACKETS, (note) => ((note.match(/[a-z]+/g) ?? []).every(isNoteWord) ? " " : note));
/** Every way one reading can be split into pieces: as written, with "/" and "|" between sides, and with a side that was written twice counted once. */
function readingVariants(pillRaw: string | readonly string[] | null | undefined): string[][] {
  const sides = (!pillRaw ? [] : typeof pillRaw === "string" ? [pillRaw] : [...pillRaw]).map(withoutNotes);
  const split = sides.map((s) => tokenizeImprint(s.replace(/[/|\\]/g, " ")));
  const once = split.filter((tokens, i) => split.findIndex((t) => t.join(" ") === tokens.join(" ")) === i);
  // The FDA writes a strength like 2.5 as two pieces ("LUPIN;2;5"). Only a point that was really read splits it: 25 stays 25.
  const atPoint = sides.flatMap((s) => tokenizeImprint(s.replace(/[/|\\]/g, " ").replace(/(\d)\.(?=\d)/g, "$1 ")));
  return [tokenizeImprint(sides), split.flat(), once.flat(), atPoint];
}

/** Pieces this short say nothing about which side came first, so they are never glued together out of order. */
const MIN_GLUED_PIECE = 2;
/** A piece of the FDA print, with its place in the record. */
type Piece = { text: string; at: number };
/**
 * Whole pieces glued into one word in another order than the FDA's. "TV7152" for "7152;TV" can only be those two sides.
 * But when two pieces hold a number the glued word may be another print altogether ("1193" is not "93;11"), so that is never exact.
 */
const orderUnclear = (used: readonly Piece[]): boolean =>
  used.some((piece, i) => i > 0 && piece.at !== used[i - 1].at + 1) && used.filter((piece) => /\d/.test(piece.text)).length > 1;
/** What is left of the FDA pieces after `word` is spelled from whole pieces, in any order. One answer per way. */
function spelledFrom(word: string, fda: readonly Piece[], unclear: boolean, used: readonly Piece[] = []): Piece[][] {
  if (!word) return unclear || !orderUnclear(used) ? [[...fda]] : [];
  return fda.flatMap((piece, i) => piece.text.length >= MIN_GLUED_PIECE && word.startsWith(piece.text) ? spelledFrom(word.slice(piece.text.length), fda.filter((_, k) => k !== i), unclear, [...used, piece]) : []);
}
function assemblesFrom(fda: readonly Piece[], pill: readonly string[], unclear: boolean): boolean {
  if (!pill.length) return true;
  const joined = pill.some((_, n) => {
    const at = fda.findIndex((piece) => piece.text === pill.slice(0, n + 1).join(""));
    return at >= 0 && assemblesFrom(fda.filter((_f, k) => k !== at), pill.slice(n + 1), unclear);
  });
  return joined || spelledFrom(pill[0], fda, unclear).some((rest) => assemblesFrom(rest, pill.slice(1), unclear));
}
/**
 * True when the reading is made only of whole FDA pieces, each used once: "TV7152" or "7152 T V" for "7152;TV".
 * `unclear` also takes numbers glued in another order, which is never enough for a pass.
 */
const assembles = (fda: readonly string[], pill: readonly string[], unclear = false): boolean => assemblesFrom(fda.map((text, at) => ({ text, at })), pill, unclear);

/** Letters and a number the FDA wrote as one word though they are two pieces on the pill ("DANDAN5059"). Shorter ones ("L484", "IP190") stay whole. */
const GLUED_RECORD = /^([A-Z]{3,})(\d{4,})$/;
/** The FDA record's pieces. */
export const recordPieces = (raw: string | readonly string[] | null | undefined): string[] => tokenizeImprint(raw).flatMap((t) => t.match(GLUED_RECORD)?.slice(1) ?? [t]);

/** Letters and digits that a stamp draws the same way. Only O and 0: B and 8, or I and 1, are told apart on real pills. */
const ohs = (text: string): string => text.replace(/0/g, "O");
/** A print this long is whole enough that a repeat of it, or one O for a 0, can't be another medicine's. */
const LONG_PRINT = 4, LONG_WITH_OH = 6, OTHER_PIECE = 3;
const sorted = (tokens: readonly string[]): string => [...tokens].sort().join(";");
/** "G 0522 G 0522": all of the record's print, stamped around the pill more than once. "93 93 2263" is not that. */
function isWholeRepeated(whole: string, side: string): boolean {
  const text = tokenizeImprint(side).join("");
  return whole.length >= LONG_PRINT && text.length > whole.length && text.length % whole.length === 0 && whole.repeat(text.length / whole.length) === text;
}
/**
 * The same print in the record's own spelling, when the reader only wrote it down another way. Every character still has to be there:
 * "2½" for "2;1;2", a line for the score in "3 | 20", the whole print twice, "977 GG" for "GG977", and "832 BMO5" for "832;BM05" when all the rest is right.
 */
export function inRecordSpelling(fdaRaw: string | readonly string[] | null | undefined, sides: readonly string[]): string[] {
  const fda = tokenizeImprint(fdaRaw), whole = fda.join("");
  const halves = fda.some((t, i) => t === "1" && fda[i + 1] === "2") ? sides.map((s) => s.replace(/½|(?<!\d)1\s*\/\s*2(?!\d)/g, " 1 2")) : [...sides];
  const plain = halves.map((s) => s.replace(/(\d+)\s*\|\s*(?=(\d+))/g, (all, a: string, b: string) => (a.length + b.length >= 3 && fda.includes(a + b) ? `${a} ` : all)))
    .map((s) => (isWholeRepeated(whole, withoutNotes(s)) ? fda.join(" ") : s));
  const read = tokenizeImprint(plain.map(withoutNotes)), text = read.join("");
  if (sorted(read) === sorted(fda)) return plain;
  const split = fda.flatMap((t) => t.match(/^([A-Z]{2,})(\d{3,})$/)?.slice(1) ?? [t]);
  const turnedRound = sorted(read) === sorted(split);
  const oh = text.length >= LONG_WITH_OH && sorted(read.map(ohs)) === sorted(fda.map(ohs)) && fda.some((t) => t.length >= OTHER_PIECE && /\d/.test(t) && !/[0O]/.test(t) && read.includes(t));
  return turnedRound || oh ? [fda.join(" ")] : plain;
}

/** Compare what we read on the pill with an FDA imprint. Side order and separators don't matter. */
export function compareImprint(
  fdaRaw: string | readonly string[] | null | undefined,
  asRead: string | readonly string[] | null | undefined,
  fold = true,
): ImprintComparison {
  const fda = recordPieces(fdaRaw), pillRaw = asRead ? inRecordSpelling(fdaRaw, typeof asRead === "string" ? [asRead] : asRead) : asRead;
  const pill = tokenizeImprint(pillRaw);
  if (fda.length === 0 || pill.length === 0) return { result: "none", partial: false };

  const partial = pill.join("").length < fda.join("").length;
  if (tokensMatch(fda, pill)) return { result: "exact", partial };
  const same = readingVariants(pillRaw).find((v) => v.length > 0 && (tokensMatch(fda, v) || assembles(fda, v)));
  if (same) return { result: "exact", partial: same.join("").length < fda.join("").length };
  const glued = readingVariants(pillRaw).find((v) => v.length > 0 && assembles(fda, v, true));
  if (glued) return { result: "close", partial: glued.join("").length < fda.join("").length, requiresExact: true };
  if (!fold) return { result: "none", partial: false };
  const foldAll = (tokens: readonly string[]): string[] => tokens.map(foldConfusables);
  if (tokensMatch(foldAll(fda), foldAll(pill))) {
    // Phase 6 explicitly retains the complete I2/12 legacy case. It is NOT
    // permission to fold a short side of a longer imprint (e.g. 598;S vs 5).
    const fullI2 = !partial && [fda.join(""), pill.join("")].sort().join("|") === "12|I2";
    const shortTokens = (tokens: string[]) => tokens.filter((t) => t.length <= 2).sort().join(";");
    const shortFold = shortTokens(fda) !== shortTokens(pill);
    if (partial || (!fullI2 && shortFold)) return { result: "close", partial, requiresExact: true };
    return { result: "close", partial };
  }
  // Look-alike characters AND another order: two loose steps at once, so it is never enough for a pass.
  const alike = readingVariants(pillRaw).find((v) => v.length > 0 && assembles(foldAll(fda), foldAll(v), true));
  if (alike) return { result: "close", partial: alike.join("").length < fda.join("").length, requiresExact: true };
  return { result: "none", partial: false };
}

/** The FDA print must be at least this long, with a number in it, before extra letters beside it can be a maker's name. */
const MIN_WHOLE_PRINT = 3;
/**
 * The whole FDA print is there, plus letters its record leaves out ("PAD 112" for "112"). This is never a match.
 * It only says that a red mark would be unfair.
 */
export function hasExtraLettersOnly(fdaRaw: string | null | undefined, pillRaw: readonly string[]): boolean {
  const fda = tokenizeImprint(fdaRaw), whole = fda.join("");
  if (whole.length < MIN_WHOLE_PRINT || !/\d/.test(whole)) return false;
  return readingVariants(pillRaw).some((pill) => {
    if (!covers(pill, fda)) return false;
    const extra = fda.reduce<string[]>((left, token) => left.filter((_, i) => i !== left.indexOf(token)), pill);
    return extra.length > 0 && extra.every((token) => /^[A-Z]+$/.test(token));
  });
}

/** "44;291" → "44 / 291" for display. Descriptor words are left out. */
export function displayImprint(raw: string | readonly string[] | null | undefined) {
  if (!raw) return "";
  const sides = (typeof raw === "string" ? raw.split(";") : [...raw])
    .map((side) =>
      side
        .split(/[\s,]+/)
        .filter((w) => normalizeToken(w) && !IMPRINT_STOPWORDS.has(normalizeToken(w)))
        .join(" "),
    )
    .filter(Boolean);
  return sides.join(" / ");
}
