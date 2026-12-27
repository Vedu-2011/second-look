import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { segmentBottle } from "./segment";
import { grid, layout, type ScenePill } from "./test-scenes";
import type { NormalizedBox } from "./types";

/** Eight pills of one color and one of another in the middle of the photo. */
const withOne = (color: string, odd: string, background: string, over: Partial<ScenePill> = {}) => layout(grid([{}, {}, {}, {}, { color: odd, ...over }], { color }), { background });
/** A photo is never perfectly even: grain on every pixel. */
async function grainy(photo: Buffer, amount: number) {
  const { data, info } = await sharp(photo).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let seed = 7;
  for (let i = 0; i < data.length; i++) { seed = (seed * 1103515245 + 12345) % 2147483648; data[i] = Math.max(0, Math.min(255, data[i] + Math.round((seed / 2147483648 - 0.5) * 2 * amount))); }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
}
const holds = (box: NormalizedBox, x: number, y: number) => box.x < x && box.x + box.width > x && box.y < y && box.y + box.height > y;
const MIDDLE = [600 / 1200, 490 / 1000] as const;

describe("a pill that hardly stands out from the table is never passed over in silence", () => {
  it.each([
    ["dark brown", "#ffffff", "#4a2c20", "#26262a"], ["dark green", "#ffffff", "#20402c", "#26262a"], ["dark purple", "#ffffff", "#3c2850", "#26262a"], ["dark grey", "#ffffff", "#48484c", "#26262a"],
    ["pale", "#2850b0", "#f0e4c4", "#ffffff"], ["beige", "#2850b0", "#f4ece0", "#d8c4a4"], ["light grey", "#2850b0", "#c4c4c4", "#a4a4a8"],
  ])("a %s one among the others is numbered or circled", async (_name, color, odd, background) => {
    const found = await segmentBottle(await grainy(await withOne(color, odd, background), 3));
    const all = [...found.boxes, ...found.clumps.map((c) => c.box)];
    expect(all.some((b) => holds(b, ...MIDDLE))).toBe(true);
    expect(all).toHaveLength(9);
  });
  it("is read as one pill when it is as big as one, so its own print and color can count", async () => {
    const found = await segmentBottle(await grainy(await withOne("#ffffff", "#4a2c20", "#26262a"), 3));
    const at = found.clumps.findIndex((c) => holds(c.box, ...MIDDLE));
    expect(found.clumps[at]).toMatchObject({ kind: "touching" });
    expect(found.clumpCrops?.[at]).toBeInstanceOf(Buffer);
    expect(found.clumpOutlines?.[at]).toBeTruthy();
  });
  it("is kept as cut off when it lies at the edge of the photo", async () => {
    const found = await segmentBottle(await grainy(await layout([...grid([], { color: "#ffffff" }), { cx: 1175, cy: 640, color: "#4a2c20" }], { background: "#26262a" }), 3));
    expect(found.boxes).toHaveLength(9);
    expect(found.clumps).toEqual([expect.objectContaining({ kind: "cutoff" })]);
  });
});

describe("a clean photo stays clean", () => {
  it.each([["white", "#ffffff", "#26262a"], ["blue", "#2850b0", "#ffffff"], ["beige", "#e4d4b0", "#5a3c28"]])("%s pills, grain and all", async (_name, color, background) => {
    const found = await segmentBottle(await grainy(await layout(grid([], { color }), { background }), 5));
    expect(found.boxes).toHaveLength(9);
    expect(found.clumps).toEqual([]);
  });
  it("slow shading and folds in the cloth are not pills", async () => {
    const found = await segmentBottle(await grainy(await layout(grid(), { gradient: true, folds: true }), 4));
    expect(found.boxes).toHaveLength(9);
    expect(found.clumps).toEqual([]);
  });
});
