// One pill lying alone is one pill, even when its outline has a waist, is much bigger than the rest, or is half seen.
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { isOneBigPill, isOneFaintPill, type Region } from "./lone-pill";
import { segmentBottle } from "./segment";
import { grid, layout } from "./test-scenes";

const region = (over: Partial<Region> = {}): Region => ({ x: 500, y: 500, width: 30, height: 40, area: 1000, solidity: 0.9, neck: false, ...over });

describe("one pill on its own", () => {
  it("a pill three times the size of the rest gets its own number", async () => {
    const found = await segmentBottle(await layout([...grid([], { rx: 40, ry: 28 }).slice(0, 8), { cx: 970, cy: 780, rx: 95, ry: 45 }]));
    expect(found.boxes).toHaveLength(9);
    expect(found.clumps).toEqual([]);
  });
  it("a small pill that only partly stands out gets its own number and a crop with room around it", async () => {
    const found = await segmentBottle(await layout([...grid().slice(0, 8), { cx: 970, cy: 780, rx: 24, ry: 20 }]));
    expect(found.boxes).toHaveLength(9);
    const last = await sharp(found.crops[8]).metadata();
    expect(last.width).toBeGreaterThan(48 * 1.5);
  });
  it("two or three pills that touch are still circled, whatever way they lie", async () => {
    const pairs = [
      [{ cx: 930, cy: 780 }, { cx: 1040, cy: 780 }], [{ cx: 970, cy: 760 }, { cx: 970, cy: 822 }],
      [{ cx: 970, cy: 730 }, { cx: 970, cy: 792 }, { cx: 970, cy: 854 }],
    ];
    for (const pair of pairs) {
      const found = await segmentBottle(await layout([...grid().slice(0, 8), ...pair]));
      expect(found.boxes).toHaveLength(8);
      expect(found.clumps).toEqual([expect.objectContaining({ kind: "touching" })]);
    }
  });
  it("a capsule read as one pill has a measured size and color like every other pill", async () => {
    const waist = `<rect x="905" y="752" width="65" height="56" rx="26" fill="#f2f0ea"/><rect x="968" y="762" width="8" height="36" fill="#f2f0ea"/><rect x="974" y="752" width="65" height="56" rx="26" fill="#f2f0ea"/>`;
    const base = await layout(grid().slice(0, 8));
    const photo = await sharp(base).composite([{ input: Buffer.from(`<svg width="1200" height="1000">${waist}</svg>`) }]).png().toBuffer();
    const found = await segmentBottle(photo);
    expect(found.clumps).toHaveLength(1);
    expect(found.clumpFeatures?.[0]?.relativeArea).toBeCloseTo(found.clumps[0].relativeArea!, 1);
  });
});

describe("the rules", () => {
  it("a waist or a dent is never one big pill", () => {
    expect(isOneBigPill(region({ solidity: 1.01 }))).toBe(true);
    expect(isOneBigPill(region({ solidity: 1.01, neck: true }))).toBe(false);
    expect(isOneBigPill(region({ solidity: 0.97 }))).toBe(false);
  });
  it("a small piece next to something else, a crumb, or a ragged piece is not one faint pill", () => {
    const near = region({ x: 535 }), far = region({ x: 900 });
    expect(isOneFaintPill(region(), [far], 4000)).toBe(true);
    expect(isOneFaintPill(region(), [near], 4000)).toBe(false);
    expect(isOneFaintPill(region({ area: 200 }), [far], 4000)).toBe(false);
    expect(isOneFaintPill(region({ solidity: 0.7 }), [far], 4000)).toBe(false);
  });
});
