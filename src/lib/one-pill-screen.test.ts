import { describe, expect, it } from "vitest";
import type { CheckEvent } from "@/lib/check-input";
import { ONE_PILL_START, onePill, shownAnswer, type OnePillAction, type OnePillState } from "./one-pill-screen";

const photo = (name: string) => ({ preview: name, dataUrl: name });
const answer = (verdict: string, shareId?: string) => ({ type: "result", result: { verdict, shareId }, explanation: { summary: "", pharmacyScript: "" } }) as unknown as CheckEvent;
const play = (actions: OnePillAction[], from: OnePillState = ONE_PILL_START) => actions.reduce(onePill, from);
const first: OnePillAction[] = [{ type: "photo", which: "label", photo: photo("label") }, { type: "go", to: "pill" }, { type: "photo", which: "pill", photo: photo("right pill") }, { type: "start", run: 1, photos: { label: photo("label"), pill: photo("right pill") } }];
const LOST: OnePillAction = { type: "failed", run: 1, message: "lost" };
const green = play([...first, { type: "event", run: 1, event: answer("MATCH", "a") }]);
const second: OnePillAction[] = [{ type: "photo", which: "pill", photo: photo("wrong pill") }, { type: "start", run: 2, photos: { label: photo("label"), pill: photo("wrong pill") } }];

describe("the one-pill screen: an answer belongs to its own check and photos", () => {
  it("shows an answer with the photos that were sent", () => {
    expect(shownAnswer(green)).toMatchObject({ result: { verdict: "MATCH" }, shareId: "a", photos: { pill: { preview: "right pill" } } });
  });
  it("beside an answer nothing is still being read, also when the other side was skipped", () => {
    const step = (step: number, state: string) => ({ type: "event", run: 1, event: { type: "step", step, state } as CheckEvent }) as const;
    const flip: OnePillAction = { type: "event", run: 1, event: { type: "flip", continuationId: "c", reason: "r" } };
    const skipped = play([...first, step(0, "done"), flip, { type: "start", run: 2, photos: {} }, { type: "event", run: 2, event: answer("UNSURE") }]);
    expect(shownAnswer(skipped)?.result.verdict).toBe("UNSURE"); expect(skipped.steps).toEqual(["done", "done", "done", "done"]);
  });
  it("keeps the answer when the line breaks just after it", () => {
    const after = play([LOST], green);
    expect(after.error).toBeNull(); expect(shownAnswer(after)?.result.verdict).toBe("MATCH");
  });
  const ends: Record<string, OnePillAction[]> = {
    "still running": [],
    "photo can't be used": [{ type: "event", run: 2, event: { type: "early_exit", kind: "pill", code: "x", message: "again" } as CheckEvent }],
    "connection lost": [{ type: "failed", run: 2, message: "lost" }],
    "over the limit": [{ type: "failed", run: 2, message: "limit" }],
    "asks for the other side": [{ type: "event", run: 2, event: { type: "flip", continuationId: "c", reason: "r" } }],
  };
  // However the first check ended (also a green followed by an error, which can't happen any more), and however the next one ends.
  const before: Record<string, OnePillState> = { "green": green, "green then lost": play([LOST, { type: "tryAgain" }], green), "lost, then a try": play([...first, LOST, { type: "tryAgain" }]), "forced back to the pill step": { ...green, phase: "pill" } };
  for (const [was, state] of Object.entries(before)) for (const [name, end] of Object.entries(ends))
    it(`${was}, then a second check: ${name} → no old answer`, () => {
      const now = play([...second, ...end], state);
      expect(shownAnswer(now)).toBeNull(); expect(now.answer).toBeNull();
      if (end.length && name !== "asks for the other side") expect(shownAnswer(play([{ type: "tryAgain" }], now))).toBeNull();
    });
  it("a late word from an older check changes nothing", () => {
    const now = play([...first, LOST, { type: "tryAgain" }, ...second, { type: "event", run: 1, event: answer("MATCH") }, { type: "event", run: 1, event: { type: "flip", continuationId: "old", reason: "" } }]);
    expect(now).toMatchObject({ phase: "checking", continuation: null, answer: null });
    expect(shownAnswer(play([{ type: "event", run: 2, event: answer("MISMATCH") }], now))?.result.verdict).toBe("MISMATCH");
  });
  it("a second answer on the same check doesn't replace the first one", () => {
    expect(shownAnswer(play([...first, { type: "event", run: 1, event: answer("MISMATCH") }, { type: "event", run: 1, event: answer("MATCH") }]))?.result.verdict).toBe("MISMATCH");
  });
  it("after a lost second side, the first side still counts and the photos are kept", () => {
    const now = play([...first, { type: "event", run: 1, event: { type: "flip", continuationId: "c", reason: "r" } }, { type: "photo", which: "otherSide", photo: photo("back") }, { type: "start", run: 2, photos: { label: photo("label"), pill: photo("right pill"), otherSide: photo("back") } }, { type: "failed", run: 2, message: "lost" }, { type: "tryAgain" }]);
    expect(now).toMatchObject({ phase: "flip", continuation: { id: "c" }, photos: { otherSide: { preview: "back" } } });
    const gone = play([{ type: "start", run: 3, photos: now.photos }, { type: "gone", run: 3 }, { type: "failed", run: 3, message: "old" }, { type: "tryAgain" }], now);
    expect(gone).toMatchObject({ phase: "pill", continuation: null }); expect(gone.photos.otherSide).toBeUndefined();
  });
  it("a photo that was still being prepared when its step was left isn't shown", () => {
    const now = play([...first, { type: "photo", which: "pill", photo: photo("late") }]);
    expect(now.photos.pill?.preview).toBe("right pill");
    expect(play([{ type: "photo", which: "pill", photo: photo("late") }], green).photos.pill?.preview).toBe("right pill");
  });
  it("hears of a pill nobody could read also after 'take that photo again', and only from its own check", () => {
    const told = (run: number): OnePillAction => ({ type: "event", run, event: { type: "unread", unread: { mine: "n1", others: [], pills: 0 } } as CheckEvent });
    const again = play([...second, { type: "event", run: 2, event: { type: "early_exit", kind: "label", code: "x", message: "again" } as CheckEvent }, told(2)], green);
    expect(again.unread?.mine).toBe("n1"); expect(play([told(1)], play(second, green)).unread).toBeNull();
    expect(play([{ type: "start", run: 3, photos: {} }], again).unread).toBeNull();
  });
  it("asking again about photos that were read keeps what they showed", () => {
    const shown = { ...green, reading: { label: {} } } as unknown as OnePillState;
    expect(play([{ type: "start", run: 2, photos: green.photos, again: true }], shown)).toMatchObject({ reading: shown.reading, steps: ["done", "working", "waiting", "waiting"], answer: null });
    expect(play([{ type: "start", run: 2, photos: green.photos }], shown).reading).toEqual({});
  });
});
