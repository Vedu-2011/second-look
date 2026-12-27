import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_RESULTS } from "./sample-results";
import { decide } from "./verdict-engine";
const mocks = vi.hoisted(() => ({
  label: vi.fn(),
  pill: vi.fn(),
  check: vi.fn(),
  explain: vi.fn(),
}));
vi.mock("./ai/readers", () => ({
  readLabel: mocks.label,
  readPill: mocks.pill,
}));
vi.mock("./check-service", () => ({ runCheck: mocks.check, resolveLabelData: async () => ({ data: { labelProduct: null, sameDrugProducts: [] } }) }));
vi.mock("./ai/explain", () => ({ explain: mocks.explain }));
import { runPhotoCheck, finishPhotoCheck } from "./photo-check";
import { judgeOnePhoto } from "./one-pill-judge";
const sample = SAMPLE_RESULTS[0].result;
const own2 = sample.labelProduct!.imprintRaw.split(";");
const image = { mediaType: "image/jpeg" as const, base64: "fixture" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.label.mockResolvedValue({ ...sample.label, isPrescriptionLabel: true });
  mocks.pill.mockResolvedValue({
    ...sample.pill,
    pillVisible: true,
    multiplePills: false,
  });
  mocks.check.mockImplementation(async (label, pill) => ({
    ...sample,
    ...decide(label, pill, {
      labelProduct: sample.labelProduct,
      sameDrugProducts: [sample.labelProduct!],
    }),
    label,
    pill,
  }));
  mocks.explain.mockResolvedValue({
    summary: "Computed facts",
    pharmacyScript: "Please check.",
  });
});
describe("optional second-side flow", () => {
  it("asks before explanation when no text is read", async () => {
    mocks.pill.mockResolvedValue({
      ...sample.pill,
      pillVisible: true,
      imprintSides: [],
      imprintConfidence: 0,
    });
    const r = await runPhotoCheck(image, image, () => {}, true);
    expect(r).toMatchObject({
      ok: false,
      reason: expect.any(String),
      flip: { verdict: "UNSURE" },
    });
    expect(mocks.explain).not.toHaveBeenCalled();
  });
  it("keeps sample-builder behavior noninteractive", async () => {
    const r = await runPhotoCheck(image, image);
    expect(r.ok).toBe(true);
  });
  it("skip reuses first reading and does not call a reader", async () => {
    await finishPhotoCheck(sample, null);
    expect(mocks.label).not.toHaveBeenCalled();
    expect(mocks.pill).not.toHaveBeenCalled();
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.explain).toHaveBeenCalledOnce();
  });
  it("reads only the new photo, combines evidence, and reuses the label", async () => {
    const previous = {
      ...sample,
      pill: {
        ...sample.pill,
        imprintSides: [],
        imprintConfidence: 0,
        pillVisible: true,
      },
    };
    const r = await finishPhotoCheck(previous, image);
    expect(mocks.label).not.toHaveBeenCalled();
    expect(mocks.pill).toHaveBeenCalledOnce();
    expect(r.result.pill).toMatchObject({
      viewCount: 2,
      imprintSides: sample.pill.imprintSides,
    });
  });
  it("conflicting second-side appearance remains unsure", async () => {
    // The sample pill is a white metformin oval; a blue second side can't be the same pill.
    mocks.pill.mockResolvedValue({
      ...sample.pill,
      pillVisible: true,
      colors: ["blue"],
    });
    expect((await finishPhotoCheck(sample, image)).result.verdict).toBe(
      "UNSURE",
    );
  });
  it("a red first photo stays red, whatever the other side shows", async () => {
    mocks.pill.mockResolvedValue({ ...sample.pill, pillVisible: true, multiplePills: false });
    const red = { ...sample, verdict: "MISMATCH" as const, reasons: ["No such print."] };
    expect((await finishPhotoCheck(red, image)).result).toMatchObject({ verdict: "MISMATCH", reasons: ["No such print."] });
  });
  it("a first side that shows another print is told at once, not hidden behind the other side", async () => {
    for (const imprintSides of [["H", "102"], ["H 102"], ["21"]]) {
      mocks.pill.mockResolvedValue({ ...sample.pill, pillVisible: true, multiplePills: false, imprintSides, imprintConfidence: 0.95 });
      expect(await runPhotoCheck(image, image, () => {}, true)).toMatchObject({ ok: true, result: { verdict: "MISMATCH" } });
    }
  });
  it("does not ask a person to flip when multiple pills are visible", async () => {
    mocks.pill.mockResolvedValue({
      ...sample.pill,
      pillVisible: true,
      multiplePills: true,
    });
    expect(await runPhotoCheck(image, image, () => {}, true)).toMatchObject({
      ok: false,
      exit: { code: "multiple_pills" },
    });
  });
  describe("more than one pill in the photo", () => {
    const two = (imprintSides: string[], more = {}) => mocks.pill.mockResolvedValue({ ...sample.pill, pillVisible: true, multiplePills: true, imprintSides, imprintConfidence: 0.95, ...more });
    const own = sample.pill.imprintSides;
    it("a print that isn't the label's is told, not asked away", async () => {
      for (const sides of [["TEVA", "5728"], [...own, "TEVA", "5728"], ["TEVA 5728 TEVA 5728"]]) {
        two(sides);
        expect(await runPhotoCheck(image, image, () => {}, true), sides.join()).toMatchObject({ ok: true, result: { verdict: "MISMATCH" } });
      }
    });
    it("two of the right pills are only asked for again", async () => {
      for (const sides of [own, [...own, ...own], [[...own, ...own].join(" ")], []]) {
        two(sides);
        expect(await runPhotoCheck(image, image, () => {}, true), sides.join()).toMatchObject({ ok: false, exit: { code: "multiple_pills" } });
      }
    });
    it("letters without a pill are asked for again, and leave a doubt on the check", async () => {
      const asks = vi.fn(async () => null), attempt = { reads: async () => {}, settle: async (r: typeof sample) => r, asks };
      two(["TEVA", "5728"], { pillVisible: false, multiplePills: false });
      expect(await runPhotoCheck(image, image, () => {}, true, {}, attempt)).toMatchObject({ ok: false, exit: { code: "no_pill" } });
      expect(asks).toHaveBeenCalledOnce();
      expect(await judgeOnePhoto(sample.label, { ...sample.pill, pillVisible: false, imprintSides: ["TEVA", "5728"] })).toBe("doubt");
      expect(await judgeOnePhoto(sample.label, { ...sample.pill, pillVisible: false, imprintSides: [] })).toBeNull();
    });
  });
  it("a wrong print on the other side is told, however unclear the rest of that photo is", async () => {
    const faint = { ...sample, verdict: "UNSURE" as const, pill: { ...sample.pill, pillVisible: true, multiplePills: false, imprintSides: ["H"], imprintConfidence: 0.3 } };
    for (const more of [{}, { multiplePills: true }]) {
      mocks.pill.mockResolvedValue({ ...sample.pill, pillVisible: true, multiplePills: false, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95, ...more });
      expect((await finishPhotoCheck(faint, image)).result.verdict).toBe("MISMATCH");
    }
    mocks.pill.mockResolvedValue({ ...sample.pill, pillVisible: false, imprintSides: ["TEVA", "5728"], imprintConfidence: 0.95 });
    expect((await finishPhotoCheck(faint, image)).result.verdict).toBe("UNSURE");
  });
  it("two pills with the label's own print are no red, however the letters were written down", async () => {
    const [a, b] = own2;
    for (const imprintSides of [[a + b + a + b], [`${a}${b} (x2)`], [`${a} ${b}`, a + b], [b, a]])
      expect(await judgeOnePhoto(sample.label, { ...sample.pill, multiplePills: true, imprintSides }), imprintSides.join()).toBeNull();
    expect(await judgeOnePhoto(sample.label, { ...sample.pill, multiplePills: true, imprintSides: [a, b, "ZI"] })).toBe("doubt");
    for (const imprintSides of [["H", "H"], [a, b, "TEVA"], [a, b, "H"], [a, b, "77"], ["5728"]])
      expect(await judgeOnePhoto(sample.label, { ...sample.pill, multiplePills: true, imprintSides }), imprintSides.join()).toMatchObject({ red: { verdict: "MISMATCH" } });
  });
  it("a red another try had is told instead of a question or a photo to take again", async () => {
    const red = { ...sample, verdict: "MISMATCH" as const }, attempt = { reads: async () => {}, settle: async () => red, asks: async () => red };
    for (const pill of [{}, { imprintSides: [], imprintConfidence: 0 }, { pillVisible: false }, { multiplePills: true }]) {
      mocks.pill.mockResolvedValue({ ...sample.pill, pillVisible: true, multiplePills: false, ...pill });
      expect(await runPhotoCheck(image, image, () => {}, true, {}, attempt)).toMatchObject({ ok: true, result: { verdict: "MISMATCH" } });
    }
    mocks.label.mockResolvedValue({ ...sample.label, isPrescriptionLabel: false });
    expect(await runPhotoCheck(image, image, () => {}, true, {}, attempt)).toMatchObject({ ok: true, result: { verdict: "MISMATCH" } });
  });
});
