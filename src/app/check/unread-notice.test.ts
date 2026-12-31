// The person is only ever asked what they can answer truly, and each button says no more than they pressed.
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Said, UnreadNow } from "@/lib/bottle/unread";
import { NoLongerSure, type FoundRed } from "./found-red";
import { UnreadNotice, type Screen } from "./unread-notice";

type Pressable = { onClick?: () => void; children?: ReactNode };
const all = (node: ReactNode): ReactElement<Pressable>[] => (Array.isArray(node) ? node.flatMap(all) : isValidElement<Pressable>(node) ? [node, ...all(node.props.children)] : []);
/** Every button with its words, and what the server is told when it is pressed. */
function asked(unread: UnreadNow, screen: Screen, told?: Said) {
  const say = vi.fn(), shown = UnreadNotice({ red: { say } as unknown as FoundRed, unread, screen, told, onAgain: () => {}, onRetake: () => {} });
  const press = all(shown).filter((one) => one.props.onClick).map((one) => { one.props.onClick!(); return [one.props.children, say.mock.lastCall![0]]; });
  return { title: renderToStaticMarkup(createElement("div", null, shown)).match(/<h2[^>]*>(.*?)<\/h2>/)?.[1].replace("&#x27;", "'"), press: Object.fromEntries(press) as Record<string, Said> };
}

describe("what the page asks about pills nobody could read", () => {
  it("one: it is this one, or it was taken out", () => {
    expect(asked({ others: ["a"], pills: 1 }, "one")).toEqual({ title: "We couldn't read one pill from this bottle.", press: { "It is this same pill": { same: ["a"] }, "I took it out of the bottle": { out: ["a"] } } });
  });
  it("two, each in its own photo: this one is one of them, or it was the same one each time", () => {
    expect(asked({ others: ["a", "b"], pills: 2 }, "one")).toEqual({ title: "There are up to 2 pills from this bottle that we couldn't read.",
      press: { "This is one of them": { same: ["a"] }, "It was this same pill each time": { same: ["a", "b"], each: true }, "I took them all out of the bottle": { out: ["a", "b"] } } });
  });
  it("two of one pour: one pill can only be one of them", () => {
    expect(asked({ others: ["p"], pills: 2 }, "one").press).toEqual({ "This is one of them": { same: ["p"] }, "I took them all out of the bottle": { out: ["p"] } });
  });
  it("a small pile that was poured twice isn't asked for as a big one", () => {
    expect(asked({ others: ["p", "q"], pills: 6 }, "pour").press).toEqual({ "They are all in this photo": { same: ["p", "q"] }, "It was these same pills each time": { same: ["p", "q"], each: true }, "I took them all out of the bottle": { out: ["p", "q"] } });
    expect(Object.keys(asked({ others: ["p", "q"], pills: 6 }, "pour", { same: ["p", "q"] }).press)).toEqual(["It was these same pills each time", "I took them all out of the bottle"]);
  });
  it("a photo they didn't speak of yet can still be the same pill, in words that say so", () => {
    expect(asked({ others: ["b"], pills: 1 }, "one", { same: ["a"] }).press).toEqual({ "It was this same pill each time": { same: ["b"], each: true }, "I took it out of the bottle": { out: ["b"] } });
    expect(asked({ others: ["q"], pills: 3 }, "pour", { same: ["p"] }).press).toEqual({ "It was these same pills each time": { same: ["q"], each: true }, "I took them all out of the bottle": { out: ["q"] } });
  });
  it("never asks again what didn't help", () => {
    expect(Object.keys(asked({ others: ["a"], pills: 1 }, "one", { same: ["a"] }).press)).toEqual(["I took it out of the bottle"]);
    expect(Object.keys(asked({ others: ["p"], pills: 1 }, "one", { same: ["p"] }).press)).toEqual(["I took it out of the bottle"]);
    expect(Object.keys(asked({ others: ["a", "b"], pills: 2 }, "one", { same: ["a", "b"], each: true }).press)).toEqual(["I took them all out of the bottle"]);
  });
});

describe("something the app itself saw no pill in", () => {
  const NONE = { ids: ["a"], count: 1, all: true as const };
  it("only then the person can say that it was no pill", () => {
    expect(asked({ others: ["a"], pills: 1, noPill: NONE }, "one").press).toEqual({ "It is this same pill": { same: ["a"] }, "I took it out of the bottle": { out: ["a"] }, "That was no pill": { none: ["a"] } });
    expect(asked({ mine: "a", others: [], pills: 0, noPill: NONE }, "pour").press["That was no pill"]).toEqual({ none: ["a"] });
    for (const unread of [{ others: ["a"], pills: 1 }, { mine: "a", others: [], pills: 0 }]) expect(Object.keys(asked(unread, "pour").press).join()).not.toContain("no pill");
  });
  it("beside others, it says how many it is about, and takes back nothing they said before", () => {
    expect(asked({ others: ["a", "b"], pills: 3, noPill: { ids: ["a"], count: 1 } }, "pour", { same: ["a", "b"], each: true }).press["One of them was no pill"]).toEqual({ same: ["a", "b"], each: true, none: ["a"] });
    expect(Object.keys(asked({ others: ["a", "b"], pills: 4, noPill: { ids: ["a", "b"], count: 2 } }, "one").press)).toContain("2 of them were no pills");
  });
  it("isn't asked twice", () => { expect(Object.keys(asked({ others: ["a"], pills: 1, noPill: NONE }, "one", { none: ["a"] }).press).join()).not.toContain("no pill"); });
});

describe("an answer that was taken back", () => {
  const buttons = (noLonger: FoundRed["noLonger"], onAgain?: () => void) => {
    const onOther = vi.fn(), shown = NoLongerSure({ red: { noLonger } as unknown as FoundRed, onOther, onAgain });
    return { onOther, press: all(shown).filter((one) => one.props.onClick).map((one) => [one.props.children, one.props.onClick!] as const) };
  };
  it("a later \"can't tell\": the same pills can be checked again without calling them another bottle", () => {
    const again = vi.fn(), { onOther, press } = buttons("unsure", again);
    expect(press.map(([words]) => words)).toEqual(["Check these pills again", "Check a different bottle"]);
    press[0][1]();
    expect(again).toHaveBeenCalledOnce(); expect(onOther).not.toHaveBeenCalled();
  });
  it("a red or a doubt never offers another try", () => {
    expect(buttons("red", vi.fn()).press.map(([words]) => words)).toEqual(["Check a different bottle"]);
    expect(buttons("held", vi.fn()).press).toEqual([]);
  });
});
