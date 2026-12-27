import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }));
const { consumeCheckLimit, consumePreparationLimit, readLabel } = vi.hoisted(() => ({
  consumeCheckLimit: vi.fn(async (): Promise<unknown> => ({ allowed: true, count: 1 })),
  consumePreparationLimit: vi.fn(async (): Promise<unknown> => ({ allowed: true, count: 1 })),
  readLabel: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({ consumeCheckLimit, consumePreparationLimit }));
vi.mock("@/lib/ai/client", () => ({
  AiUnavailableError: class AiUnavailableError extends Error {},
}));
vi.mock("@/lib/ai/readers", () => ({
  readLabel: readLabel.mockImplementation(async () => ({
    drugName: "Ibuprofen",
    strength: "200 mg",
    form: "tablet",
    ndc: "0113-0517",
    isPrescriptionLabel: true,
    confidence: { drugName: 1, strength: 1, ndc: 1, form: 1 },
  })),
  readPill: async () => ({
    imprintSides: ["I2"],
    imprintConfidence: 1,
    colors: ["orange"],
    colorConfidence: 1,
    shape: "oval",
    shapeConfidence: 1,
    form: "tablet",
    pillVisible: true,
    multiplePills: false,
    photoProblems: [],
    guess: null,
  }),
}));
vi.mock("@/lib/check-service", () => ({
  resolveLabelData: async () => ({ data: { labelProduct: null, sameDrugProducts: [] } }),
  runCheck: async () => ({
    verdict: "MATCH",
    timings: { label: 1, drug: 1, guess: 0, dailymed: 1, total: 3 },
    evidence: [],
    features: [],
    reasons: [],
    expected: null,
    expectedIsTypical: false,
    matchedProduct: null,
    identifiedAs: null,
    labelTitle: "Ibuprofen 200 mg",
    productsCompared: 1,
    label: {},
    pill: {},
    labelProduct: null,
    labels: {},
    checkedAt: new Date().toISOString(),
  }),
}));
vi.mock("@/lib/ai/explain", () => ({
  explain: async () => ({
    summary: "It matches.",
    pharmacyScript: "It matches my label.",
  }),
}));
vi.mock("@/lib/result-store", () => ({
  saveResult: async () => "test-result",
}));
vi.mock("@/lib/flip-store", () => ({
  getFlip: vi.fn(async () => null),
  saveFlip: async () => "11111111-1111-4111-8111-111111111111",
  noteFlip: async (_id: string, note: unknown) => ({ notes: [note], complete: true }),
}));

const square = sharp({
  create: { width: 24, height: 24, channels: 3, background: "white" },
});
const dataUrl = (bytes: Buffer, type = "image/png") =>
  `data:${type};base64,${bytes.toString("base64")}`;
const png = dataUrl(await square.clone().png().toBuffer());
const send = async (body: unknown, headers: Record<string, string> = {}) => {
  const { POST } = await import("./route");
  return POST(
    new Request("http://localhost/api/check", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
    }),
  );
};
const photos = (dataUrl: string) => ({
  labelImage: { dataUrl },
  pillImage: { dataUrl },
});

describe("what /api/check refuses before any paid reading", () => {
  beforeEach(() => {
    consumeCheckLimit.mockClear();
    readLabel.mockClear();
  });
  const nothingSpent = () => {
    expect(consumeCheckLimit).not.toHaveBeenCalled();
    expect(readLabel).not.toHaveBeenCalled();
  };
  it("a body over 4 MB, without holding all of it", async () => {
    expect((await send(`"${"a".repeat(4_100_000)}"`)).status).toBe(413);
    nothingSpent();
  });
  it("a form another website could send without asking", async () => {
    expect((await send(photos(png), { "content-type": "text/plain" })).status).toBe(415);
    expect((await send(photos(png), { "sec-fetch-site": "cross-site" })).status).toBe(403);
    nothingSpent();
  });
  it("a file that isn't the photo it says it is", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
    for (const bytes of [svg, Buffer.alloc(80, 7)])
      expect((await send(photos(dataUrl(bytes)))).status).toBe(400);
    nothingSpent();
  });
  it("anyone over the preparation limit, before reading the photos", async () => {
    consumePreparationLimit.mockResolvedValueOnce({ allowed: false, message: "Wait" });
    expect((await send("not json at all")).status).toBe(429);
    nothingSpent();
  });
  it("sends a photo on without the place and phone it was taken with", async () => {
    const tagged = await square.clone().jpeg().withExif({ IFD0: { Make: "SecretPhone" } }).toBuffer();
    expect(tagged.includes("SecretPhone")).toBe(true);
    const response = await send(photos(dataUrl(tagged, "image/png")));
    await response.text();
    const sent = readLabel.mock.calls[0][0] as { base64: string; mediaType: string };
    expect(sent.mediaType).toBe("image/jpeg");
    expect(Buffer.from(sent.base64, "base64").includes("SecretPhone")).toBe(false);
  });
});

describe("POST /api/check", () => {
  it("rejects an expired continuation without starting a stream", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/check", {
        method: "POST",
        body: JSON.stringify({
          continuationId: "11111111-1111-4111-8111-111111111111",
          skipFlip: true,
        }),
        headers: { "content-type": "application/json" },
      }),
    );
    expect(response.status).toBe(410);
    expect((await response.json()).error).toContain("expired");
  });
  it("completes a server-owned continuation when skipped", async () => {
    const { getFlip } = await import("@/lib/flip-store");
    const { SAMPLE_RESULTS } = await import("@/lib/sample-results");
    vi.mocked(getFlip).mockResolvedValueOnce({ result: SAMPLE_RESULTS[0].result, check: "22222222-2222-4222-8222-222222222222" });
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/check", {
        method: "POST",
        body: JSON.stringify({
          continuationId: "11111111-1111-4111-8111-111111111111",
          skipFlip: true,
        }),
        headers: { "content-type": "application/json" },
      }),
    );
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events.at(-1).type).toBe("result");
    expect(events.some((e) => e.type === "reading")).toBe(false);
  });
  it("streams the four real progress steps in order and ends with a result", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/check", {
        method: "POST",
        body: JSON.stringify({
          labelImage: { dataUrl: png },
          pillImage: { dataUrl: png },
        }),
        headers: { "content-type": "application/json" },
      }),
    );
    const text = await response.text();
    const events = text
      .trim()
      .split("\n")
      .map((item) => JSON.parse(item));
    expect(
      events
        .filter((e) => e.type === "step")
        .map((e) => `${e.step}:${e.state}`),
    ).toEqual([
      "0:working",
      "1:working",
      "0:done",
      "1:done",
      "2:working",
      "2:done",
      "3:working",
      "3:done",
    ]);
    expect(events.at(-1).type).toBe("result");
  });
});
