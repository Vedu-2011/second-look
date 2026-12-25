import { describe, expect, test } from "vitest";
import { isAccountTrouble, usdOf, type KeyPour } from "./common";
import { byPour, pairPoints, percentile, scoreApp, scorePlain, table, wilson, type AppPill } from "./score-lib";

const size = { width: 1000, height: 1000 };
/** Three pills in a row; the last is wrong. */
const pour: KeyPour = { id: "p1", kind: "alike", labelNdc: "n", labelName: "m", sha256: "s", bytes: 1,
  pills: [100, 400, 700].map((x, i) => ({ role: i === 2 ? "wrong" : "right", ndc: "n", side: 0, turn: 0, box: [x, 100, 100, 100] })) };
const clean: KeyPour = { ...pour, id: "p2", kind: "none", pills: pour.pills.map((p) => ({ ...p, role: "right" })) };
const mark = (x: number, state: string, y = 0.1): AppPill => ({ box: { x, y, width: 0.1, height: 0.1 }, state });
const app = (pills: AppPill[], id = "p1") => ({ id, seconds: 2, resumed: false, usage: [{ input: 1e6, output: 1e5 }], pills });

describe("app marks", () => {
  test("each state lands on the pill under its middle", () => {
    const s = scoreApp(pour, app([mark(0.1, "match"), mark(0.4, "faceDown"), mark(0.7, "mismatch")]), size, usdOf);
    expect(s).toMatchObject({ told: ["fine", "cantTell", "red"], listed: 3, extraRed: 0, usd: 3, seconds: 2 });
  });
  test("a pill with no mark is missed, and a red mark on bare towel is counted apart", () => {
    const s = scoreApp(pour, app([mark(0.1, "looksLike"), mark(0.1, "mismatch", 0.8)]), size, usdOf);
    expect(s).toMatchObject({ told: ["fine", "missed", "missed"], extraRed: 1 });
  });
  test("two marks on one pill: red wins", () => {
    expect(scoreApp(pour, app([mark(0.1, "match"), mark(0.12, "mismatch")]), size, usdOf).told[0]).toBe("red");
  });
  test("a retake leaves every pill unread, and a resumed pour has no time", () => {
    const s = scoreApp(pour, { id: "p1", seconds: 9, resumed: true, usage: [], retake: "blur" }, size, usdOf);
    expect(s).toMatchObject({ told: ["missed", "missed", "missed"], listed: 0, seconds: null });
  });
  test("an unknown state stops the scoring", () => expect(() => scoreApp(pour, app([mark(0.1, "new")]), size, usdOf)).toThrow());
});

describe("plain answers", () => {
  const row = (pills: { x: number; y: number; answer: "does_not_match" | "matches" | "cant_tell" }[] | null) =>
    ({ id: "p1", seconds: 1, usage: [], answer: pills && { pills: pills.map((p) => ({ ...p, print: "" })) } });
  test("points go to the nearest free pill", () => {
    const s = scorePlain(pour, row([{ x: 0.76, y: 0.16, answer: "does_not_match" }, { x: 0.16, y: 0.1, answer: "matches" }, { x: 0.5, y: 0.2, answer: "cant_tell" }]), size, usdOf);
    expect(s.told).toEqual(["fine", "cantTell", "red"]);
  });
  test("a far point is on no pill", () => expect(scorePlain(pour, row([{ x: 0.5, y: 0.9, answer: "does_not_match" }]), size, usdOf)).toMatchObject({ told: ["missed", "missed", "missed"], extraRed: 1 }));
  test("no usable answer is can't tell for all", () => expect(scorePlain(pour, row(null), size, usdOf).told).toEqual(["cantTell", "cantTell", "cantTell"]));
  test("pairing takes the best total, not the first come", () => expect(pairPoints([[2, 0], [0, 0]], [[1, 0], [4, 0]], 10)).toEqual([1, 0]));
});

describe("ranges and table", () => {
  test("Wilson matches known values", () => {
    const r = wilson(8, 10);
    expect([r.low.toFixed(4), r.high.toFixed(4)]).toEqual(["0.4902", "0.9433"]);
    expect(wilson(0, 40)).toMatchObject({ low: 0 });
    expect(wilson(0, 40).high).toBeCloseTo(0.0876, 3);
  });
  test("percentile is nearest rank", () => expect([percentile([3, 1, 2, 4], 0.5), percentile([1, 2, 3, 4], 0.95)]).toEqual([2, 4]));
  test("redraw by pour repeats with one seed and holds the rate", () => {
    const groups = [{ k: 0, n: 8 }, { k: 8, n: 8 }, { k: 4, n: 8 }], a = byPour(groups, 7, 500);
    expect(a).toEqual(byPour(groups, 7, 500));
    expect(a).toMatchObject({ k: 12, n: 24, rate: 0.5 });
  });
  test("never seen in 40 pours still leaves room above zero", () => {
    const r = byPour(Array.from({ length: 40 }, () => ({ k: 0, n: 8 })), 1);
    expect(r).toMatchObject({ k: 0, n: 320, low: 0 });
    expect(r.high).toBeCloseTo(0.0876, 3);
  });
  test("rows count the wrong pill, the right pills and false alarms", () => {
    const scored = [scoreApp(pour, app([mark(0.1, "match"), mark(0.4, "unsure"), mark(0.7, "match")]), size, usdOf), scoreApp(clean, app([mark(0.1, "mismatch"), mark(0.4, "match")], "p2"), size, usdOf)];
    const rows = Object.fromEntries(table([pour, clean], scored, 1).map((r) => [r.name, `${r.range.k}/${r.range.n}`]));
    expect(rows).toMatchObject({ "Wrong pill ringed red": "0/1", "Wrong pill called fine": "1/1", "Right pills falsely ringed red": "1/5", "Right pills \"can't tell\"": "1/5",
      "Right pills never read or found": "1/5", "Pours with the right pill count": "1/2", "Clean pour: at least one red mark (false alarm)": "1/1", "Wrong pour: at least one red mark anywhere": "0/1" });
  });
});
describe("what is not an answer", () => {
  test("a dropped connection stops the run, a bad or slow reading counts", () => {
    expect(isAccountTrouble(new Error("The AI reading was not valid after one retry: Connection error."))).toBe(true);
    expect(isAccountTrouble(new Error("The AI reading was not valid after one retry: 429 rate_limit_error"))).toBe(true);
    expect(isAccountTrouble(new Error("The AI reading was not valid after one retry: Request timed out."))).toBe(false);
    expect(isAccountTrouble(new Error("The AI reading was not valid after one retry: no tool call"))).toBe(false);
  });
});
