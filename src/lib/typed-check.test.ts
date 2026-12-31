import { describe, expect, it } from "vitest";
import { EMPTY_TYPED, typedAnswer, typedPills, typedProblem, typedRequest } from "./typed-check";
import { verifyInputSchema } from "./verify-schema";
import { recordedLead } from "./recorded-lead";

describe("public typed check", () => {
  it("sends the NDC instead of stale name fields", () => {
    const request = typedRequest({ ...EMPTY_TYPED, ndc: " 0113-0517 ", drugName: "Wrong", side1: " I2 ", colors: ["orange"], shape: "oval" });
    expect(request.label).toEqual({ ndc: "0113-0517", form: "tablet" }); expect(request.pill.imprintSides).toEqual(["I2"]); expect(verifyInputSchema.safeParse(request).success).toBe(true);
  });
  it("says which bottle the pill is from, and whether that one was red; a saved sample is nobody's bottle", () => {
    const number = crypto.randomUUID(), request = typedRequest(EMPTY_TYPED, { own: number, also: [crypto.randomUUID()], red: true });
    expect(request).toMatchObject({ bottleId: number, foundRed: true }); expect(verifyInputSchema.safeParse({ ...request, label: { ndc: "0113-0517" } }).data).toMatchObject({ bottleId: number, sameBottles: request.sameBottles }); expect(request.sameBottles).toHaveLength(1);
    expect(typedRequest(EMPTY_TYPED)).not.toHaveProperty("bottleId"); expect(typedRequest(EMPTY_TYPED, { own: number, also: [], red: false })).toEqual({ ...typedRequest(EMPTY_TYPED), bottleId: number });
  });
  it("says what became of a pill nobody could read, and the server takes it", () => {
    const own = crypto.randomUUID(), unread = { same: [crypto.randomUUID()], out: [crypto.randomUUID()] }, request = typedRequest({ ...EMPTY_TYPED, ndc: "0113-0517", side1: "I2" }, { own, also: [], red: false, unread });
    expect(verifyInputSchema.safeParse(request).data).toMatchObject({ unread }); expect(verifyInputSchema.safeParse({ ...request, unread: { out: ["all"] } }).success).toBe(false);
  });
  it("sends the medicine name without a stale NDC", () => {
    expect(typedRequest({ ...EMPTY_TYPED, mode: "name", ndc: "0113-0517", drugName: "Ibuprofen", strength: "200 mg" }).label).toEqual({ drugName: "Ibuprofen", strength: "200 mg", form: "tablet" });
  });
  it("retains uncertainty instead of treating unreadable letters as certain", () => {
    const request = typedRequest({ ...EMPTY_TYPED, uncertain: true });
    expect(request.pill.imprintConfidence).toBe(0.4); expect(request.pill.colorConfidence).toBe(0); expect(request.pill.shapeConfidence).toBe(0);
  });
  it("gets an acetaminophen lead from an exact recorded FDA imprint", () => {
    const pill = typedRequest({ ...EMPTY_TYPED, side1: "L484" }).pill;
    expect(recordedLead(pill)?.drugName.toLowerCase()).toContain("acetaminophen");
    expect(recordedLead({ ...pill, imprintSides: ["1484"] })).toBeNull();
    expect(recordedLead({ ...pill, imprintConfidence: 0.4 })).toBeNull();
  });
});

describe("the answer to a typed check", () => {
  const problem = (response: Response) => typedAnswer(response).then(() => "none", typedProblem);
  it("an answer cut off on the way is told in our own words, never as a raw error", async () => {
    expect(await problem(new Response('{"verdict":"MATCH","ti'))).toBe("We lost the connection before the check was done. Try again.");
    expect(await problem(new Response("<html>Bad gateway</html>", { status: 502 }))).toBe("We lost the connection before the check was done. Try again.");
    expect(typedProblem(new TypeError("Failed to fetch"))).toBe("We lost the connection before the check was done. Try again.");
  });
  it("what our own server says is shown as it is", async () => {
    expect(await problem(Response.json({ error: "Type the medicine name." }, { status: 400 }))).toBe("Type the medicine name.");
    expect(await problem(Response.json({}, { status: 500 }))).toBe("We couldn't finish the check. Try again.");
    expect(await problem(Response.json({ error: { code: 7 } }, { status: 500 }))).toBe("We couldn't finish the check. Try again.");
  });
  it("a typed pill keeps its number until it was answered, and an answer on hold is asked for again about the same one", () => {
    const pill = typedPills(), first = pill.next(); expect(pill.next()).toBe(first); // the answer was lost
    pill.answered(); expect(pill.next(true)).toBe(first); pill.answered(); // "It is this same pill"
    const second = pill.next(); expect(second).not.toBe(first); expect(pill.next(true)).toBe(second); expect(pill.next()).toBe(second);
  });
  it("a whole answer comes back unchanged", async () => {
    expect(await typedAnswer(Response.json({ verdict: "UNSURE" }))).toEqual({ verdict: "UNSURE" });
  });
});
