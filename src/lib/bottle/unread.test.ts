import { describe, expect, it } from "vitest";
import type { BottleNote } from "./earlier-photo";
import { cantRead, holdsUnread, onlyUnread, othersUnread, saidSchema, settling, stillUnread, tooFew, UNREAD, type Settled } from "./unread";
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
