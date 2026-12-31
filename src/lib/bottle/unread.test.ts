import { describe, expect, it } from "vitest";
import type { BottleNote } from "./earlier-photo";
import { cantRead, holdsUnread, maybeNoPill, onlyUnread, othersUnread, saidSchema, settling, stillUnread, tooFew, UNREAD, type Settled } from "./unread";
import type { BottleDecision, EarlierPhoto } from "./types";

const note = (id: string, open: EarlierPhoto | null, more: Partial<BottleNote> = {}): BottleNote => ({ id, pile: id, after: [], open, ...more });
const pile = (blank: number, pills: number): EarlierPhoto => ({ red: false, question: false, unread: true, blank, pills });
const says = (id: string, settles: Settled[]) => note(id, null, { settles });
const ids = (notes: BottleNote[]) => stillUnread(notes).open.map((one) => [one.id, one.left]);

describe("pills nobody could read", () => {
  it("one pill without a clear print; not a red, a doubt or a photo with no pill or several", () => {
    const pill = { imprintSides: ["A 1"], imprintConfidence: 0.9 } as never as Parameters<typeof cantRead>[0] & object;
    expect(cantRead(pill)).toBe(false); expect(cantRead({ ...pill, imprintSides: [] })).toBe(true); expect(cantRead({ ...pill, imprintConfidence: 0.4 })).toBe(true);
    expect(cantRead({ ...pill, imprintSides: [], multiplePills: true })).toBe(false); expect(cantRead({ ...pill, imprintSides: [], pillVisible: false })).toBe(false); expect(cantRead(null)).toBe(false);
    for (const open of [{ ...UNREAD, red: true }, { ...UNREAD, question: true }, { ...UNREAD, held: true as const }, { ...UNREAD, blank: undefined }, null]) expect(onlyUnread(open)).toBe(false);
    expect(onlyUnread(UNREAD)).toBe(true);
  });
  it("stay open until each is spoken for, once per check", () => {
    const three = note("p", pile(3, 6)); expect(ids([three, note("fine", null)])).toEqual([["p", 3]]);
    expect(ids([three, says("a", [{ id: "p", by: "one" }]), says("b", [{ id: "p", by: "one" }])])).toEqual([["p", 2]]);
    expect(ids([three, ...["1", "2", "3"].map((by) => says(by, [{ id: "p", by }]))])).toEqual([]);
    expect(ids([three, says("a", [{ id: "p", by: "a", all: true }])])).toEqual([]);
  });
  it("checks that share a photo, on either side and in any order, were about one pill", () => {
    const four = note("p", pile(4, 6)), shot = (id: string, check: string, photos: string) => ({ ...note(id, null), check, photos }), all = ["1", "2", "3", "4"].map((by) => says(by, [{ id: "p", by }]));
    expect(ids([four, ...all, shot("a", "1", "x"), shot("b", "2", "y"), shot("c", "3", "z"), shot("d", "4", "w")])).toEqual([]);
    expect(ids([four, ...all, shot("a", "1", "x"), shot("b", "2", "x")])).toEqual([["p", 1]]);
    const chain = [shot("a", "1", "x"), shot("b", "2", "y"), shot("c", "3", "x"), shot("d", "3", "y")]; // the third check has a side of each
    for (const notes of [chain, [...chain].reverse(), [chain[2], chain[0], chain[3], chain[1]]]) expect(ids([four, ...all, ...notes])).toEqual([["p", 2]]);
    expect(ids([note("p", UNREAD), says("1", [{ id: "p", by: "1" }]), shot("a", "9", "x")])).toEqual([]);
  });
  it("\"that was no pill\" closes only what the app itself saw no pill in, and nothing in a note without such a thing", () => {
    const packet = note("p", { ...pile(1, 5), without: { blank: 0, pills: 4 } }), mixed = note("m", { ...pile(3, 7), without: { blank: 2, pills: 6 } }), read = note("r", pile(1, 5));
    const no = says("n", ["p", "m", "r"].map((id) => ({ id, by: "n", none: true as const })));
    const left = stillUnread([packet, mixed, read, no]); expect(left.open.map((one) => [one.id, one.left, one.pills, one.doubted])).toEqual([["m", 2, 6, 0], ["r", 1, 5, 0]]); expect(left.out).toBe(false);
    // One pill of it was photographed again too, before or after that word. The word itself is about no pill, however often it is said.
    expect(ids([mixed, says("one", [{ id: "m", by: "one" }]), no, says("n2", [{ id: "m", by: "n2", none: true }])])).toEqual([["m", 1]]);
    expect(ids([note("one", UNREAD), says("n", [{ id: "one", by: "n", none: true }])])).toEqual([["one", 1]]);
  });
  it("what the person says is no pill is passed on only where the app doubted it, also from a photo that shows no pill itself", () => {
    const { open } = stillUnread([note("p", { ...pile(1, 5), without: { blank: 0, pills: 4 } }), note("m", { ...pile(3, 7), without: { blank: 2, pills: 6 } }), note("r", pile(1, 5))]), none = ["p", "m", "r", "made up"];
    for (const silent of [false, true]) expect(settling(open, { none }, { id: "n", by: "n", silent })).toEqual([{ id: "p", by: "n", none: true }, { id: "m", by: "n", none: true }]);
    // The photo needn't show the packet again: six pills are all there were.
    const both = { none: ["m"], same: ["m"] }; expect(tooFew(open, both, 6)).toBeUndefined(); expect(tooFew(open, both, 5)).toBe(6); expect(tooFew(open, { same: ["m"] }, 6)).toBe(7);
    expect(settling(open, both, { id: "n", by: "n", pills: 6 })).toEqual([{ id: "m", by: "n", none: true }, { id: "m", by: "n", all: true }]);
    expect(settling(open, both, { id: "n", by: "n", pills: 5 })).toEqual([{ id: "m", by: "n", none: true }]);
  });
  it("of notes that took each other over, one stays open: the same photo sent twice, or more often, that ended at the same moment", () => {
    const takes = (id: string, ...others: string[]) => note(id, UNREAD, { settles: others.map((one) => ({ id: one, by: id, all: true as const })) });
    for (const ring of [[takes("a", "b"), takes("b", "a")], [takes("b", "a"), takes("a", "b")], [takes("a", "b"), takes("b", "c"), takes("c", "a")], [takes("a", "b", "c"), takes("b", "a", "c"), takes("c", "a")], [takes("a", "b", "c"), takes("b", "a", "c"), takes("c", "a", "b")]]) {
      expect(ids(ring)).toHaveLength(1);
      const [[left]] = ids(ring) as [[string, number]]; expect(ids([...ring, says("z", [{ id: left, by: "z", all: true }])])).toEqual([]); // A later photo takes that one over, and it is done.
      expect(ids([...ring, takes("0", left)])).toEqual([["0", 1]]); expect(ids([...ring, note("lone", UNREAD)])).toHaveLength(2);
    }
    expect(ids([takes("c", "b"), takes("b", "a"), takes("a")])).toEqual([["c", 1]]); expect(ids([takes("a", "a")])).toEqual([["a", 1]]);
  });
  it("a photo that took over a pill somebody saw can't say that its own thing was no pill: the thing may stand where that pill was", () => {
    const thing = (id: string, ...took: string[]) => note(id, { ...pile(1, 5), without: { blank: 0, pills: 4 } }, { settles: took.map((one) => ({ id: one, by: id, all: true as const })) }), no = (...of: string[]) => says("n", of.map((id) => ({ id, by: "n", none: true as const })));
    const doubted = (notes: BottleNote[]) => stillUnread(notes).open.map((one) => [one.id, one.left, one.doubted]);
    const seen = note("s", pile(1, 5)), some = note("m", { ...pile(2, 6), without: { blank: 1, pills: 5 } });
    for (const first of [seen, some, note("s1", UNREAD)]) { expect(doubted([first, thing("t", first.id)])).toEqual([["t", 1, 0]]); expect(doubted([first, thing("t", first.id), no("t", first.id)])).toEqual([["t", 1, 0]]); }
    expect(doubted([seen, thing("t", "s"), thing("u", "t")])).toEqual([["u", 1, 0]]); expect(doubted([seen, thing("t", "s"), thing("u", "t"), no("s", "t", "u")])).toEqual([["u", 1, 0]]);
    expect(doubted([thing("t", "gone")])).toEqual([["t", 1, 0]]);
    // The same packet in both photos, or in one photo sent twice, is still no pill.
    expect(doubted([thing("t"), thing("u", "t")])).toEqual([["u", 1, 1]]); expect(doubted([thing("t"), thing("u", "t"), no("u")])).toEqual([]);
    expect(doubted([thing("t", "u"), thing("u", "t")])).toEqual([["t", 1, 1]]); expect(doubted([thing("t", "u"), thing("u", "t"), no("t")])).toEqual([]);
  });
  it("nor can the next photo of that same pour (\"Snap again\"), however many come between", () => {
    const thing = (id: string, { after = [], took = [] }: { after?: string[]; took?: string[] }) => note(id, { ...pile(1, 5), without: { blank: 0, pills: 4 } }, { after, settles: took.map((one) => ({ id: one, by: id, all: true as const })) });
    const doubted = (notes: BottleNote[]) => stillUnread(notes).open.map((one) => [one.id, one.left, one.doubted]), no = (id: string) => says("n", [{ id, by: "n", none: true as const }]);
    const seen = note("s", pile(1, 5)), t = thing("t", { took: ["s"] });
    expect(doubted([seen, t, thing("u", { after: ["t"] }), no("u")])).toEqual([["u", 1, 0]]); expect(doubted([seen, t, thing("u", { after: ["t"] }), thing("v", { after: ["t", "u"] }), no("v")])).toEqual([["v", 1, 0]]);
    expect(doubted([seen, t, thing("u", { after: ["t"] }), thing("w", { took: ["u"] }), no("w")])).toEqual([["w", 1, 0]]); expect(doubted([t, thing("u", { after: ["t"] }), no("u")])).toEqual([["u", 1, 0]]);
    // A pill of the photo before it is that photo's own matter: what this one left open already counts it (earlier-photo.ts).
    expect(doubted([seen, thing("u", { after: ["s"] })])).toEqual([["u", 1, 1]]); expect(doubted([thing("t", {}), thing("u", { after: ["t"] }), no("u")])).toEqual([]);
  });
  it("the page may ask \"was that a pill?\" only about those", () => {
    const { open } = stillUnread([note("p", { ...pile(1, 5), without: { blank: 0, pills: 4 } }), note("m", { ...pile(3, 7), without: { blank: 2, pills: 6 } }), note("r", pile(1, 5))]);
    expect(maybeNoPill(open, "p")).toEqual({ noPill: { ids: ["p"], count: 1, all: true } }); expect(maybeNoPill(open, "m")).toEqual({ noPill: { ids: ["m"], count: 1 } });
    expect(maybeNoPill(open, "r")).toEqual({}); expect(maybeNoPill(open)).toEqual({ noPill: { ids: ["p", "m"], count: 2 } }); expect(maybeNoPill(open.slice(0, 1))).toEqual({ noPill: { ids: ["p"], count: 1, all: true } });
    expect(maybeNoPill(stillUnread([note("r", pile(1, 5))]).open)).toEqual({});
  });
  it("a check that is still running, or never ended, speaks for nothing", () => {
    expect(ids([note("p", UNREAD), { ...says("a", [{ id: "p", by: "a", out: true }]), running: true }])).toEqual([["p", 1]]);
  });
  it("remembers that one was taken out, not that one was photographed again", () => {
    expect(stillUnread([note("p", UNREAD), says("a", [{ id: "p", by: "a", out: true }])])).toEqual({ open: [], out: true });
    expect(stillUnread([note("p", UNREAD), says("a", [{ id: "p", by: "a" }])])).toEqual({ open: [], out: false });
    expect(stillUnread([says("a", [{ id: "made up", by: "a", out: true }])]).out).toBe(false);
  });
  it("a pile speaks for another only when it shows as many pills, and says how many it takes", () => {
    const { open } = stillUnread([note("p", pile(2, 8)), note("q", pile(3, 4))]), same = { same: ["p", "q"] };
    expect(settling(open, same, { id: "n", by: "n", pills: 7 })).toEqual([]); expect(tooFew(open, same, 7)).toBe(8);
    expect(settling(open, same, { id: "n", by: "n", pills: 8 }).map((one) => one.id)).toEqual(["p", "q"]); expect(tooFew(open, same, 8)).toBeUndefined();
    // The same pills in every one of those photos are counted once: as many as the biggest showed.
    const each = { ...same, each: true as const }, most = Math.max(...open.map((one) => Math.max(one.pills, one.left)));
    expect(tooFew(open, each, most - 1)).toBe(most); expect(settling(open, each, { id: "n", by: "n", pills: most - 1 })).toEqual([]); expect(settling(open, each, { id: "n", by: "n", pills: most }).map((one) => one.id)).toEqual(["p", "q"]);
    expect(settling(open, { out: ["p"] }, { id: "n", by: "n", pills: 1 })).toEqual([{ id: "p", by: "n", out: true }]);
  });
  it("a photo that shows no pill to compare speaks for none, but taken out is taken out; the same pile with a pill less isn't the same", () => {
    const { open } = stillUnread([note("p", UNREAD, { photos: "x" }), note("q", pile(2, 6), { photos: "y" })]);
    expect(settling(open, { same: ["p"], out: ["q"] }, { id: "n", by: "n", photos: "x", first: "p", silent: true })).toEqual([{ id: "q", by: "n", out: true }]);
    expect(settling(open, {}, { id: "n", by: "n", photos: "y", pills: 5 })).toEqual([]); expect(settling(open, {}, { id: "n", by: "n", photos: "y", pills: 6 })).toHaveLength(1);
  });
  it("never hands the page more of them than it can answer about, and still says how many there are", () => {
    const many = Array.from({ length: 23 }, () => note(crypto.randomUUID(), UNREAD)), told = othersUnread(stillUnread(many).open, []);
    expect(told.pills).toBe(23); expect(saidSchema.safeParse({ same: told.others }).success).toBe(true);
  });
  it("tells the page only of the others", () => {
    const { open } = stillUnread([note("p", pile(2, 8)), note("q", UNREAD)]); expect(othersUnread(open, ["q"])).toEqual({ others: ["p"], pills: 2 });
  });
  it("only ever takes a green answer away", () => {
    const decision = (verdict: BottleDecision["verdict"]) => ({ verdict, title: "t", instruction: "i", asks: [] }) as unknown as BottleDecision;
    for (const verdict of ["MATCH", "LOOKS_RIGHT"] as const) expect(holdsUnread(decision(verdict)).verdict).toBe("UNSURE");
    for (const verdict of ["MISMATCH", "WARNING", "UNSURE"] as const) expect(holdsUnread(decision(verdict))).toEqual(decision(verdict));
    expect(holdsUnread(decision("MATCH"), 8).instruction).toContain("Put all 8 in view");
  });
});
