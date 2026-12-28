// After a reload only the page address is left, and in a new tab only what this browser kept. Both have to know the bottle's
// number and the link to a red answer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAddress, REMEMBER_MS, writeAddress } from "./bottle-address";

const A = "0b6c1f0e-5a53-4a1e-9f0c-1a2b3c4d5e6f", B = "7d9e2c44-1111-4222-8333-444455556666";
/** A browser page. `load` opens it again: the code starts from nothing and only the address is left. */
const store = new Map<string, string>();
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
/** A browser that refuses to keep anything. */
const refuses = { get localStorage(): never { throw new Error("SecurityError"); } };
const page = { hash: "", load: async () => { vi.resetModules(); return import("./bottle-address"); } };
beforeEach(() => {
  page.hash = ""; store.clear();
  vi.stubGlobal("window", { localStorage, location: { get hash() { return page.hash; }, pathname: "/check", search: "" }, history: { state: null, replaceState: (_: unknown, __: string, url: string) => { page.hash = url.startsWith("#") ? url : ""; } } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
/** A new tab, or an address typed by hand: nothing in the address, and the code starts from nothing. */
const newTab = async () => { page.hash = ""; return page.load(); };

it("puts the two behind whatever else the address says, and reads them back", () => {
  expect(writeAddress("#one", { bottle: A, red: B })).toBe(`#one&bottle=${A}&red=${B}`);
  expect(writeAddress(`#one&bottle=${B}&red=${B}`, { bottle: A })).toBe(`#one&bottle=${A}`);
  expect(writeAddress("", { bottle: A })).toBe(`#bottle=${A}`); expect(writeAddress(`#bottle=${A}`, {})).toBe("");
  for (const hash of ["", "#one", "#sources"]) expect(readAddress(writeAddress(hash, { bottle: A, red: B }))).toEqual({ bottle: A, red: B });
});
it("takes nothing but whole numbers from an address someone made up", () => {
  for (const hash of [`#bottle=${A}x`, "#bottle=../../x", "#red=javascript:alert(1)", `#xbottle=${A}`, "#bottle=", `#red=${A}%20`]) expect(readAddress(hash)).toEqual({});
});
it("a reload, a link and Back keep the bottle and its red answer", async () => {
  let at = await page.load(); const bottle = at.bottleNumber(); at.keepRedLink(B);
  expect(page.hash).toBe(`#bottle=${bottle}&red=${B}`);
  page.hash = ""; at.syncAddress(); expect(page.hash).toBe(`#bottle=${bottle}&red=${B}`); // the home page's link has no address part
  page.hash = "#one"; at.syncAddress(); expect(page.hash).toBe(`#one&bottle=${bottle}&red=${B}`);
  at = await page.load(); expect(at.addressNow()).toEqual({ bottle, red: B }); expect(at.bottleNumber()).toBe(bottle);
});
it("another bottle gets a new number, and an old address can't bring the first one back", async () => {
  const at = await page.load(), bottle = at.bottleNumber(); at.keepRedLink(B); const old = page.hash;
  at.forgetBottle(); expect(page.hash).toBe(""); expect(at.addressNow()).toEqual({});
  page.hash = old; at.syncAddress(); expect(page.hash).toBe(""); // Back
  expect(at.bottleNumber()).not.toBe(bottle);
});

it("a new tab goes on with the same bottle and its red answer", async () => {
  let at = await page.load(); const bottle = at.bottleNumber();
  at = await newTab(); expect(at.addressNow()).toEqual({ bottle }); expect(at.bottleNumber()).toBe(bottle);
  at.keepRedLink(B); at = await newTab(); expect(at.addressNow()).toEqual({ bottle, red: B });
  at.syncAddress(); expect(page.hash).toBe(`#bottle=${bottle}&red=${B}`);
});
it("a tab that was open before the first check takes the bottle over, and the same bottle learns of a red found in another tab", async () => {
  const early = await newTab(), late = await newTab(); early.syncAddress(); expect(early.addressNow()).toEqual({});
  const bottle = late.bottleNumber(); page.hash = ""; expect(early.bottleNumber()).toBe(bottle);
  page.hash = `#bottle=${bottle}`; late.keepRedLink(B); page.hash = `#bottle=${bottle}`; expect(early.addressNow()).toEqual({ bottle, red: B });
});
it("another bottle is forgotten here for good, and only when this tab says so", async () => {
  const first = await newTab(), bottle = first.bottleNumber(); first.keepRedLink(B);
  const second = await newTab(); second.syncAddress(); second.forgetBottle();
  expect(second.addressNow()).toEqual({}); expect(store.size).toBe(0);
  const next = second.bottleNumber(); expect(next).not.toBe(bottle);
  // The first tab still has its own bottle, and brings it back for itself only.
  page.hash = `#bottle=${bottle}&red=${B}`; expect(first.bottleNumber()).toBe(bottle);
  page.hash = `#bottle=${next}`; expect(second.addressNow()).toEqual({ bottle: next });
});
it("a second bottle in another tab doesn't push out one with a red or an open doubt", async () => {
  for (const trouble of ["red", "held"] as const) {
    store.clear(); const first = await newTab(), bottle = first.bottleNumber();
    if (trouble === "red") first.keepRedLink(B); else first.keepHeld();
    page.hash = `#bottle=${A}`; expect((await page.load()).bottleNumber()).toBe(A);
    expect((await newTab()).bottleNumber(), trouble).toBe(bottle);
  }
});
it("keeps it for a day, and takes nothing but whole numbers from what it finds", async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); const bottle = (await newTab()).bottleNumber();
  vi.setSystemTime(Date.now() + REMEMBER_MS - 1); expect((await newTab()).addressNow()).toEqual({ bottle });
  vi.setSystemTime(Date.now() + 1); expect((await newTab()).addressNow()).toEqual({});
  for (const bad of ["{", "null", "[]", JSON.stringify({ bottle: `${A}x`, red: "../x", at: Date.now() }), JSON.stringify({ bottle: A })]) { store.set("second-look-bottle", bad); expect((await newTab()).addressNow(), bad).toEqual({}); }
});
it("the saved page of a red answer from before bottles had a number counts for a check that starts from there, not for a bottle already being checked", async () => {
  const red = (id: string) => ({ id, now: "red" as const });
  let at = await newTab(); at.keepSavedPage(red("no-number")); expect(at.addressNow()).toEqual({});
  at.keepSavedPage(red(B)); expect(at.addressNow()).toEqual({ red: B }); at = await newTab(); expect(at.addressNow()).toEqual({ red: B });
  at.forgetBottle(); at.keepSavedPage(red(B)); expect(at.addressNow()).toEqual({});
  const bottle = at.bottleNumber(); at.keepSavedPage(red(A)); expect(at.addressNow()).toEqual({ bottle });
});
describe("a saved page opened on another phone", () => {
  const C = "33333333-3333-4333-8333-333333333333";
  it("a red or a doubt goes along with every check that starts there, also in a new tab, and over a bottle with nothing open", async () => {
    for (const known of [false, true]) {
      store.clear(); let at = await newTab(); if (known) at.bottleNumber();
      at.keepSavedPage({ id: B, bottle: A, now: "doubt" }); expect(at.bottleNumber()).toBe(A); expect((await newTab()).bottleNumber()).toBe(A);
      expect(JSON.parse(store.get("second-look-bottle")!)).toMatchObject({ bottle: A, held: true });
      store.clear(); at = await newTab(); if (known) at.bottleNumber();
      at.keepSavedPage({ id: B, bottle: A, now: "red" }); expect(at.addressNow()).toEqual({ bottle: A, red: B }); expect((await newTab()).addressNow()).toEqual({ bottle: A, red: B });
    }
  });
  it("without either, only a check the person starts for that bottle is about it", async () => {
    const at = await newTab(), page = { id: B, bottle: A, now: "new" as const };
    at.keepSavedPage(page); expect(at.addressNow()).toEqual({});
    const own = at.bottleNumber(); at.keepSavedPage(page); expect(at.addressNow()).toEqual({ bottle: own });
    at.keepSavedPage(page, true); expect(at.addressNow()).toEqual({ bottle: A });
  });
  it("never pushes out a red or a doubt this phone has itself", async () => {
    for (const trouble of ["red", "held"] as const) for (const now of ["red", "doubt", "new"] as const) {
      store.clear(); const at = await newTab(), own = at.bottleNumber(); if (trouble === "red") at.keepRedLink(C); else at.keepHeld();
      at.keepSavedPage({ id: B, bottle: A, now }, true);
      expect(at.addressNow(), `${trouble} ${now}`).toEqual({ bottle: own, ...(trouble === "red" ? { red: C } : {}) });
    }
  });
  it("learns of a red about its own bottle, and brings a bottle back only when asked", async () => {
    const at = await newTab(), own = at.bottleNumber(), page = { id: B, bottle: own, now: "red" as const };
    at.keepSavedPage(page); expect(at.addressNow()).toEqual({ bottle: own, red: B });
    at.forgetBottle(); at.keepSavedPage(page); expect(at.addressNow()).toEqual({});
    at.keepSavedPage(page, true); expect(at.addressNow()).toEqual({ bottle: own, red: B });
  });
});
it("a photo that never brought an answer stays on this bottle's list after a reload and in a new tab, until its answer is here", async () => {
  const pour = "a".repeat(32), other = "b".repeat(32), one = `${A}/${B}`;
  let at = await newTab(); expect(at.stillSent()).toEqual([]); at.keepSent(pour); at.keepSent(one); at.keepSent(pour); const { bottle } = at.addressNow();
  for (const open of [page.load, newTab]) { at = await open(); expect(at.stillSent()).toEqual([one, pour]); }
  at.keepHeld(); at.keepRedLink(B); at.bottleNumber(); expect(at.stillSent()).toEqual([one, pour]);
  at.keepSent(other); at.dropSent((sent) => sent === pour); expect((await newTab()).stillSent()).toEqual([one, other]);
  // It is about this bottle only.
  page.hash = `#bottle=${A}`; const second = await page.load(); expect(second.addressNow().bottle).not.toBe(bottle); expect(second.stillSent()).toEqual([]);
  at = await newTab(); at.forgetBottle(); expect(at.stillSent()).toEqual([]); expect((await newTab()).stillSent()).toEqual([]);
});
it("takes nothing but whole check numbers from what it finds there, and no more than 40", async () => {
  const put = (sent: unknown) => store.set("second-look-bottle", JSON.stringify({ bottle: A, sent, at: Date.now() }));
  for (const bad of ["x", { a: 1 }, [1, null, "a", `${"a".repeat(32)}x`, `${A}/x`, A]]) { put(bad); expect((await newTab()).stillSent()).toEqual([]); }
  put(Array.from({ length: 60 }, (_, i) => String(i).padStart(32, "0"))); expect((await newTab()).stillSent()).toHaveLength(40);
});
it("a browser that keeps nothing works from the address, as before", async () => {
  const { location, history } = window; vi.stubGlobal("window", Object.defineProperties({ location, history }, Object.getOwnPropertyDescriptors(refuses)));
  let at = await page.load(); const bottle = at.bottleNumber(); at.keepRedLink(B); at.keepHeld();
  at = await page.load(); expect(at.addressNow()).toEqual({ bottle, red: B }); at.forgetBottle(); expect(at.addressNow()).toEqual({});
});
