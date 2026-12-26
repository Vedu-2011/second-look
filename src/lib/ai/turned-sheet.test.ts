import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
const { readPill } = await import("./readers");
const { turnedSheet } = await import("./turned-sheet");
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

/** Gray, with a red square in the top left corner, so each turn can be told apart. */
async function crop(width = 100, height = 100): Promise<{ mediaType: "image/png"; base64: string }> {
  const red = await sharp({ create: { width: 30, height: 30, channels: 3, background: "#ff0000" } }).png().toBuffer();
  return { mediaType: "image/png", base64: (await sharp({ create: { width, height, channels: 3, background: "#808080" } }).composite([{ input: red, left: 0, top: 0 }]).png().toBuffer()).toString("base64") };
}
const redAt = async (sheet: { base64: string }, left: number, top: number): Promise<boolean> => {
  const [r, g] = await sharp(Buffer.from(sheet.base64, "base64")).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  return r > 200 && g < 60;
};

describe("a close-up shown four ways up", () => {
  it("shows the same pill four times, each a quarter turn further", async () => {
    const sheet = await turnedSheet(await crop(), "quarters");
    expect(await sharp(Buffer.from(sheet.base64, "base64")).metadata()).toMatchObject({ width: 840, height: 840 });
    // Copies: 0 degrees top left, 90 top right, 180 bottom left, 270 bottom right. The red corner turns with each one.
    expect([await redAt(sheet, 40, 40), await redAt(sheet, 800, 40), await redAt(sheet, 380, 800), await redAt(sheet, 460, 800)]).toEqual([true, true, true, true]);
    expect([await redAt(sheet, 380, 40), await redAt(sheet, 460, 40), await redAt(sheet, 40, 800), await redAt(sheet, 800, 800)]).toEqual([false, false, false, false]);
  });
  it("gives a second reading other pixels, and takes a crop of any shape", async () => {
    const image = await crop(160, 60);
    expect((await turnedSheet(image, "between")).base64).not.toBe((await turnedSheet(image, "quarters")).base64);
  });
  it("is sent with a note that it is one pill, and only when asked for", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    create.mockResolvedValue({ content: [{ type: "tool_use", input: { imprintSides: ["10"], imprintConfidence: 0.9, colors: ["white"], colorConfidence: 0.9, shape: "oval", shapeConfidence: 0.9, form: "tablet", pillVisible: true, multiplePills: false, photoProblems: [], scored: null, guess: null } }], usage: { input_tokens: 1, output_tokens: 1 } });
    const image = await crop();
    await readPill(image);
    await readPill(image, { turns: "quarters" });
    const [plain, turned] = create.mock.calls.map(([request]) => request as { system: string; messages: { content: { source?: { data: string } }[] }[] });
    expect(plain.messages[0].content[0].source?.data).toBe(image.base64);
    expect(turned.messages[0].content[0].source?.data).not.toBe(image.base64);
    expect(turned.system.startsWith(plain.system)).toBe(true);
    expect(turned.system).toContain("ONE pill four times");
  });
});
