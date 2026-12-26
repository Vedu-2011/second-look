// Which "touching" regions are really one pill lying alone. The outline test for "touching" (a waist, a dent, or a big
// area) also catches a single two-tone capsule, a single pill much bigger than the rest, and a dark see-through softgel
// of which only the shiny part stands out. None of these rules may take in two pills that touch: round ones leave a dent, and flat-sided ones
// make a rectangle (isFlatBlock).
export type Region = { x: number; y: number; width: number; height: number; area: number; solidity: number; neck: boolean };

/** Two round, oval or capsule pills that touch always leave a dent, so they stay well under this (area / hull area). */
const FULLY_ROUNDED = 1;
/** A small region this full (area / hull area), with open space all around it, is one pill that we only partly see. */
const SMALL_SOLIDITY = 0.8, SMALL_MIN_AREA = 0.12, SMALL_MAX_AREA = 0.5;
/** The open space it needs, in widths of a typical pill. */
const OPEN_SPACE = 0.5;

const gap = (a: Region, b: Region): number => Math.max(
  Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width),
  Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height),
);
const alone = (c: Region, others: readonly Region[], typicalArea: number): boolean =>
  others.every((o) => o === c || gap(c, o) >= OPEN_SPACE * Math.sqrt(typicalArea));

/** One pill, bigger than the rest: no waist and no dent anywhere on its outline. */
export const isOneBigPill = (c: Region): boolean => !c.neck && c.solidity >= FULLY_ROUNDED;
/** Two flat-sided pills side by side cover at least this much, in typical pills. */
const BLOCK_MIN_SIZE = 1.6;
/** How much of its tightest rectangle a block of flat-sided pills fills. A capsule or an oval fills less, however long it is. */
const BLOCK_MIN_FILL = 0.95;
/** Flat-sided pills pushed together leave no dent, only a rectangle too big for one pill. It may be one big pill; we can't tell. */
export const isFlatBlock = (c: Region & { rectFill: number }, typicalArea: number): boolean => c.area >= typicalArea * BLOCK_MIN_SIZE && c.rectFill >= BLOCK_MIN_FILL;
/** One pill, of which only a part stood out from the surface. */
export const isOneFaintPill = (c: Region, others: readonly Region[], typicalArea: number): boolean => {
  const size = c.area / typicalArea;
  return !c.neck && size >= SMALL_MIN_AREA && size < SMALL_MAX_AREA && c.solidity >= SMALL_SOLIDITY && alone(c, others, typicalArea);
};
