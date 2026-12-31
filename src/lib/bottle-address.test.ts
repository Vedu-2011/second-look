// After a reload only the page address is left, and in a new tab only what this browser kept. Both have to know the bottle's
// number and the link to a red answer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAddress, REMEMBER_MS, writeAddress } from "./bottle-address";

const A = "0b6c1f0e-5a53-4a1e-9f0c-1a2b3c4d5e6f", B = "7d9e2c44-1111-4222-8333-444455556666", C = "33333333-3333-4333-8333-333333333333";
const kept = () => JSON.parse(store.get("second-look-bottle") ?? "{}") as Record<string, { set: string; red?: string; sent?: string[] }>;
/** A browser page. `load` opens it again: the code starts from nothing and only the address is left. */
const store = new Map<string, string>();
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
/** A browser that refuses to keep anything. */
const refuses = { get localStorage(): never { throw new Error("SecurityError"); }, get sessionStorage(): never { throw new Error("SecurityError"); } };
/** What one tab keeps until it is closed. */
const tab = new Map<string, string>(), named = { name: "" };
const sessionStorage = { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => void tab.set(k, v), removeItem: (k: string) => void tab.delete(k) };
const page = { hash: "", load: async () => { vi.resetModules(); return import("./bottle-address"); } };
beforeEach(() => {
  page.hash = ""; store.clear(); tab.clear(); named.name = "";
  vi.stubGlobal("window", { localStorage, sessionStorage, get name() { return named.name; }, set name(value: string) { named.name = value; }, location: { get hash() { return page.hash; }, pathname: "/check", search: "" }, history: { state: null, replaceState: (_: unknown, __: string, url: string) => { page.hash = url.startsWith("#") ? url : ""; } }, dispatchEvent: () => true });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
/** A new tab: nothing in the address, the tab keeps nothing yet, and the code starts from nothing. */
const newTab = async () => { tab.clear(); named.name = ""; return typed(); };
/** The address typed anew in the same tab. */
const typed = async () => { page.hash = ""; return page.load(); };

it("puts the two behind whatever else the address says, and reads them back", () => {
  expect(writeAddress("#one", { bottle: A, red: B })).toBe(`#one&bottle=${A}&red=${B}`);
  expect(writeAddress(`#one&bottle=${B}&red=${B}`, { bottle: A })).toBe(`#one&bottle=${A}`);
  expect(writeAddress("", { bottle: A })).toBe(`#bottle=${A}`); expect(writeAddress(`#bottle=${A}`, {})).toBe("");
  for (const hash of ["", "#one", "#sources"]) expect(readAddress(writeAddress(hash, { bottle: A, red: B }))).toEqual({ bottle: A, red: B });
});
it("the other numbers of the bottle stand beside its own", () => {
  const all = { bottle: A, also: [B, C], red: B }, hash = writeAddress("#one", all);
  expect(hash).toBe(`#one&bottle=${A}&with=${B}.${C}&red=${B}`); expect(readAddress(hash)).toEqual(all); expect(writeAddress(hash, {})).toBe("#one");
});
it("takes nothing but whole numbers from an address someone made up", () => {
  for (const hash of [`#bottle=${A}x`, "#bottle=../../x", "#red=javascript:alert(1)", `#with=${A},${B}`, `#with=${A}.x`, `#xbottle=${A}`, "#bottle=", `#red=${A}%20`]) expect(readAddress(hash)).toEqual({});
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
describe("the address typed anew in the same tab", () => {
  it("still has the tab's own bottle and its red, also when another tab went on to another bottle", async () => {
    for (const found of [true, false]) {
      store.clear(); let at = await newTab(); const own = at.bottleNumber(); if (found) at.noteFound([own], "red"); at.keepRedLink(B); at.syncAddress(); const mine = new Map(tab);
      const other = await newTab(); other.syncAddress(); other.forgetBottle(); const next = other.bottleNumber(); expect(next).not.toBe(own);
      tab.clear(); for (const [k, v] of mine) tab.set(k, v);
      at = await typed(); at.syncAddress(); expect(at.addressNow()).toMatchObject({ bottle: own, also: [next], red: B }); if (found) expect(at.stillOpen()).toBe("red");
    }
  });
  it("also in a browser that refuses to keep anything", async () => {
    vi.stubGlobal("window", Object.defineProperties(Object.create(null), { ...Object.getOwnPropertyDescriptors(window), ...Object.getOwnPropertyDescriptors(refuses) }));
    let at = await newTab(); const own = at.bottleNumber(); at.keepRedLink(B);
    at = await typed(); expect(at.addressNow()).toEqual({ bottle: own, red: B }); at.syncAddress();
    at.forgetBottle(); expect(named.name).toBe(""); expect((await typed()).addressNow()).toEqual({});
  });
  it("also in a browser whose storage is full, which still reads and removes", async () => {
    let full = false; const keeps = (place: typeof localStorage) => ({ ...place, setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); place.setItem(k, v); } });
    vi.stubGlobal("window", Object.defineProperties(Object.create(null), { ...Object.getOwnPropertyDescriptors(window), localStorage: { value: keeps(localStorage) }, sessionStorage: { value: keeps(sessionStorage) } }));
    for (const before of [false, true]) {
      store.clear(); full = !before; let at = await newTab(); const own = at.bottleNumber(); full = true; at.keepRedLink(B); store.clear(); // `before`: an older note without the red is still there
      at = await typed(); expect(at.addressNow()).toEqual({ bottle: own, red: B });
      full = false; at.syncAddress(); expect(named.name).toBe(""); store.clear(); at = await typed(); expect(at.addressNow()).toEqual({ bottle: own, red: B }); // Room again: one note, in one place.
      full = true; at.keepRedLink(C); expect(named.name).not.toBe(""); at.forgetBottle(); expect(named.name).toBe(""); expect(tab.size).toBe(0); store.clear(); expect((await typed()).addressNow()).toEqual({});
    }
  });
  it("another bottle, a new tab and a day later have none of it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); const at = await newTab(); at.bottleNumber(); at.keepRedLink(B); at.forgetBottle(); expect(tab.size).toBe(0); expect((await typed()).addressNow()).toEqual({});
    at.bottleNumber(); store.clear(); vi.setSystemTime(Date.now() + REMEMBER_MS); expect((await typed()).addressNow()).toEqual({});
    for (const bad of ["{", "null", "[]", JSON.stringify({ bottles: "x", at: Date.now() }), JSON.stringify({ bottles: [`${A}x`, 3], red: "../x", at: Date.now() })]) { tab.set("second-look-tab", bad); expect((await typed()).addressNow(), bad).toEqual({}); }
    tab.clear(); named.name = "someone-else"; (await typed()).syncAddress(); expect(named.name).toBe("someone-else");
  });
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
it("every bottle has a record of its own: a second one in another tab pushes nothing out, and a new tab hears of both", async () => {
  const pour = "a".repeat(32), first = await newTab(), bottle = first.bottleNumber(); first.keepSent(pour); first.keepRedLink(B);
  page.hash = ""; const second = await page.load(); second.syncAddress(); second.forgetBottle(); const next = second.bottleNumber();
  page.hash = `#bottle=${bottle}`; first.keepSent(pour); first.keepRedLink(B); // the first tab goes on
  expect(Object.keys(kept()).sort()).toEqual([bottle, next].sort()); expect(kept()[bottle]).toMatchObject({ set: bottle, red: B, sent: [pour] }); expect(kept()[next].set).toBe(next);
  page.hash = `#bottle=${next}`; const again = await page.load(); expect(again.addressNow()).toEqual({ bottle: next }); expect(again.joinedBy()).toBeUndefined(); // a reload knows which one it is on
  const third = await newTab(), now = third.addressNow(); expect([now.bottle, ...now.also!].sort()).toEqual([bottle, next].sort()); expect(now.red).toBe(B); expect(third.stillSent()).toEqual([pour]); expect(third.joinedBy()).toBe("more");
});
it("keeps it for a day, and takes nothing but whole numbers from what it finds", async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); const bottle = (await newTab()).bottleNumber();
  vi.setSystemTime(Date.now() + REMEMBER_MS - 1); expect((await newTab()).addressNow()).toEqual({ bottle });
  vi.setSystemTime(Date.now() + 1); expect((await newTab()).addressNow()).toEqual({});
  for (const bad of ["{", "null", "[]", JSON.stringify({ [`${A}x`]: { red: A, at: Date.now() } }), JSON.stringify({ [A]: { red: B } }), JSON.stringify({ [A]: null })]) { store.set("second-look-bottle", bad); expect((await newTab()).addressNow(), bad).toEqual({}); }
  store.set("second-look-bottle", JSON.stringify({ [A]: { set: "x", red: "../x", at: Date.now() } })); expect((await newTab()).addressNow()).toEqual({ bottle: A });
});
it("the saved page of a red answer from before bottles had a number counts for the next check too, also of a bottle already being checked", async () => {
  const red = (id: string) => ({ id, now: "red" as const });
  let at = await newTab(); at.keepSavedPage(red("no-number")); expect(at.addressNow()).toEqual({});
  at.keepSavedPage(red(B)); const { bottle } = at.addressNow(); expect(at.addressNow()).toEqual({ bottle, red: B }); expect((await newTab()).addressNow()).toEqual({ bottle, red: B });
  at.forgetBottle(); at.keepSavedPage({ id: B, now: "new" }); expect(at.addressNow()).toEqual({});
  const next = at.bottleNumber(); at.keepSavedPage(red(A)); expect(at.addressNow()).toEqual({ bottle: next, red: A });
  at = await newTab(); expect(at.addressNow()).toEqual({ bottle: next, red: A });
});
describe("a saved page opened on another phone", () => {
  it("its number goes along with every check that starts there, also in a new tab, whatever it says", async () => {
    for (const now of ["red", "doubt", "new"] as const) {
      store.clear(); const at = await newTab(); at.keepSavedPage({ id: B, bottle: A, now });
      const all = { bottle: A, ...(now === "red" ? { red: B } : {}) };
      expect(at.addressNow(), now).toEqual(all); expect((await newTab()).addressNow(), now).toEqual(all); expect((await newTab()).joinedBy()).toBe("saved");
    }
  });
  it("never pushes out what this browser is checking, and brings what it knows beside it", async () => {
    for (const trouble of ["red", "unfinished", "nothing"] as const) for (const now of ["red", "doubt", "new"] as const) {
      store.clear(); const sent = "a".repeat(32); let at = await newTab(); const own = at.bottleNumber();
      if (trouble === "red") at.keepRedLink(C); if (trouble === "unfinished") at.keepSent(sent);
      at.keepSavedPage({ id: B, bottle: A, now });
      const red = trouble === "red" ? C : now === "red" ? B : undefined, all = { bottle: own, also: [A], ...(red ? { red } : {}) };
      for (const open of [async () => at, page.load, newTab]) { at = await open(); expect(at.addressNow(), `${trouble} ${now}`).toEqual(all); expect(at.stillSent()).toEqual(trouble === "unfinished" ? [sent] : []); expect(at.joinedBy()).toBe("saved"); }
      expect(at.bottleNumber()).toBe(own); expect(at.alsoNumbers()).toEqual([A]); expect(Object.keys(kept())).toEqual([own, A]);
    }
  });
  it("a second page joins the first, and another tab on the same bottle learns of both", async () => {
    const at = await newTab(), own = at.bottleNumber(), other = await page.load(); other.syncAddress();
    at.keepSavedPage({ id: C, bottle: A, now: "new" }); at.keepSavedPage({ id: C, bottle: B, now: "red" });
    page.hash = `#bottle=${own}`; expect(other.addressNow()).toEqual({ bottle: own, also: [B, A], red: C });
  });
  it("the page opened last is never the one left out, however many bottles this browser has, also in a new tab", async () => {
    for (const many of [5, 10, 40]) {
      store.clear();
      for (let i = 0; i < many; i++) { store.set("second-look-bottle", JSON.stringify({ ...kept(), ...await (async () => { const before = kept(); store.clear(); (await newTab()).bottleNumber(); return { ...before, ...kept() }; })() })); }
      expect(Object.keys(kept())).toHaveLength(many);
      let at = await newTab(); const own = at.addressNow().bottle; at.keepSavedPage({ id: C, bottle: A, now: "new" });
      for (const open of [async () => at, page.load, newTab, newTab]) { at = await open(); expect(at.bottleNumber()).toBe(own); expect(at.alsoNumbers()[0], `${many}`).toBe(A); expect(at.alsoNumbers()).toHaveLength(Math.min(many, 20)); }
      at.keepSavedPage({ id: C, bottle: B, now: "new" }); at = await newTab(); expect(at.alsoNumbers().slice(0, 2)).toEqual([B, A]);
      at.keepSavedPage({ id: C, bottle: A, now: "new" }); expect((await newTab()).alsoNumbers().slice(0, 2)).toEqual([A, B]);
    }
  });
  it("more numbers than the server takes in are still sent, so it can say it can't tell, and the oldest are left out", async () => {
    const at = await newTab(), pages = Array.from({ length: 30 }, () => crypto.randomUUID()); at.bottleNumber(); at.keepSent("a".repeat(32));
    for (const bottle of pages) at.keepSavedPage({ id: B, bottle, now: "new" });
    const last = pages.slice(-20).reverse();
    expect(at.alsoNumbers()).toEqual(last); expect((await newTab()).alsoNumbers()).toEqual(last); at.forgetBottle(); expect(at.addressNow()).toEqual({}); expect((await newTab()).addressNow()).toEqual({});
    expect(Object.values(kept())).toEqual([{ set: expect.any(String), sent: ["a".repeat(32)], found: {}, left: true, at: expect.any(Number) }]); // only the photo nobody heard the end of
  });
  it("learns of a red about its own bottle", async () => {
    const at = await newTab(), own = at.bottleNumber(); at.keepSavedPage({ id: B, bottle: own, now: "red" });
    expect(at.addressNow()).toEqual({ bottle: own, red: B }); expect(at.stillOpen()).toBe("red"); expect(at.joinedBy()).toBeUndefined();
  });
  it("a page the person goes back to counts again, also after they had said it was another bottle, and beside the one checked since", async () => {
    for (const now of ["red", "doubt", "new"] as const) for (const since of [false, true]) {
      store.clear(); let at = await newTab(); const page = { id: B, bottle: A, now }, red = now === "red" ? { red: B } : {};
      at.keepSavedPage(page); at.forgetBottle(); expect(at.addressNow()).toEqual({}); expect(at.stillOpen()).toBeUndefined();
      const own = since ? at.bottleNumber() : undefined; at.keepSavedPage(page);
      for (const open of [async () => at, newTab]) { at = await open(); expect(at.addressNow(), `${now} ${since}`).toEqual(own ? { bottle: own, also: [A], ...red } : { bottle: A, ...red }); expect(at.stillOpen()).toBe(now === "red" ? "red" : undefined); }
    }
  });
});
it("a photo that never brought an answer stays on this bottle's list after a reload and in a new tab, until its answer is here", async () => {
  const pour = "a".repeat(32), other = "b".repeat(32), one = `${A}/${B}`;
  let at = await newTab(); expect(at.stillSent()).toEqual([]); at.keepSent(pour); at.keepSent(one); at.keepSent(pour); const { bottle } = at.addressNow();
  for (const open of [page.load, newTab]) { at = await open(); expect(at.stillSent()).toEqual([one, pour]); }
  at.keepRedLink(B); at.bottleNumber(); expect(at.stillSent()).toEqual([one, pour]);
  at.keepSent(other); at.dropSent((sent) => sent === pour); expect((await newTab()).stillSent()).toEqual([one, other]);
  // It is about this bottle only.
  page.hash = ""; const second = await page.load(); second.syncAddress(); second.forgetBottle(); expect(second.bottleNumber()).not.toBe(bottle); expect(second.stillSent()).toEqual([]);
  store.clear(); at = await newTab(); at.keepSent(pour); at.forgetBottle(); expect(at.stillSent()).toEqual([]); expect((await newTab()).stillSent()).toEqual([]);
});
it("takes nothing but whole check numbers from what it finds there, and no more than 40", async () => {
  const put = (sent: unknown) => store.set("second-look-bottle", JSON.stringify({ [A]: { set: A, sent, at: Date.now() } }));
  for (const bad of ["x", { a: 1 }, [1, null, "a", `${"a".repeat(32)}x`, `${A}/x`, A]]) { put(bad); expect((await newTab()).stillSent()).toEqual([]); }
  put(Array.from({ length: 60 }, (_, i) => String(i).padStart(32, "0"))); expect((await newTab()).stillSent()).toHaveLength(40);
});
it("a browser that keeps nothing works from the address, as before", async () => {
  const { location, history } = window; vi.stubGlobal("window", Object.defineProperties({ location, history, dispatchEvent: () => true }, Object.getOwnPropertyDescriptors(refuses)));
  let at = await page.load(); const bottle = at.bottleNumber(); at.keepRedLink(B); at.keepSavedPage({ id: C, bottle: A, now: "new" });
  at = await page.load(); expect(at.addressNow()).toEqual({ bottle, also: [A], red: B }); at.forgetBottle(); expect(at.addressNow()).toEqual({});
});
describe("what a check found is kept with its time, per bottle number", () => {
  const typedRed = async () => { const at = await newTab(); at.noteFound([at.bottleNumber()], "red"); return at; };
  it("a red without a page of its own is known after a reload, in a new tab and in a tab that was already open", async () => {
    const other = await newTab(), own = other.bottleNumber(); expect(other.stillOpen()).toBeUndefined();
    let at = await page.load(); at.noteFound([own], "red"); page.hash = ""; expect(other.stillOpen()).toBe("red");
    for (const open of [page.load, newTab]) { at = await open(); expect(at.stillOpen()).toBe("red"); }
    at.noteFound([own], "fine", Date.now() + 1000); expect((await newTab()).stillOpen()).toBe("red"); // nothing takes a red back
  });
  it("a doubt and a can't tell stay until a check that was started after them ends fine", async () => {
    for (const what of ["held", "unsure"] as const) {
      store.clear(); vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }); let at = await newTab(); const own = at.bottleNumber(), started = Date.now() - 5;
      at.noteFound([own], what); at.noteFound([own], "fine", started); expect(at.stillOpen()).toBe(what); expect((await newTab()).stillOpen()).toBe(what);
      at = await newTab(); at.noteFound([own], "fine", Date.now() + 5); expect(at.stillOpen()).toBeUndefined(); expect((await newTab()).stillOpen()).toBeUndefined();
    }
  });
  it("what one bottle ended with doesn't settle another that is joined to it later", async () => {
    let at = await newTab(); at.noteFound([at.bottleNumber()], "held", 1000 + Date.now() - 10_000); const doubt = kept(); store.clear();
    at = await newTab(); at.noteFound([at.bottleNumber()], "fine"); store.set("second-look-bottle", JSON.stringify({ ...doubt, ...kept() }));
    at = await newTab(); at.bottleNumber(); expect(at.alsoNumbers()).toHaveLength(1); expect(at.stillOpen()).toBe("held");
  });
  it("a browser that keeps nothing still knows it on this page, and another bottle starts clean", async () => {
    const { location, history } = window; vi.stubGlobal("window", Object.defineProperties({ location, history, dispatchEvent: () => true }, Object.getOwnPropertyDescriptors(refuses)));
    const at = await newTab(); at.noteFound([at.bottleNumber()], "red"); expect(at.stillOpen()).toBe("red"); at.forgetBottle(); expect(at.stillOpen()).toBeUndefined();
  });
  it("another bottle starts clean, and takes nothing but times from what it finds", async () => {
    let at = await typedRed(); at.forgetBottle(); expect(at.stillOpen()).toBeUndefined(); expect((await newTab()).stillOpen()).toBeUndefined();
    store.set("second-look-bottle", JSON.stringify({ [A]: { set: A, found: { red: "x", held: {}, other: 5, unsure: 7 }, at: Date.now() } }));
    at = await newTab(); expect(at.stillOpen()).toBe("unsure"); at.bottleNumber(); expect(kept()[A]).toMatchObject({ found: { unsure: 7 } });
  });
  it.each(["red", "held", "unsure"] as const)("another tab that slept through a %s still hears it after this one went on to another bottle", async (what) => {
    const asleep = await newTab(), own = asleep.bottleNumber(), started = Date.now(); asleep.noteFound([own], "fine", started); const place = page.hash;
    page.hash = ""; const at = await page.load(); at.syncAddress(); at.noteFound([at.bottleNumber()], what, started + 5); if (what === "red") at.keepRedLink(B); at.keepSent("a".repeat(32));
    at.forgetBottle(); expect(at.stillOpen()).toBeUndefined(); expect(at.addressNow()).toEqual({});
    expect(Object.keys(kept())).toEqual([own]); expect(Object.keys(kept()[own]).sort()).toEqual(["at", "found", "left", "sent", "set"]); // no link
    const next = at.bottleNumber(); expect(next).not.toBe(own); expect(at.stillOpen()).toBeUndefined();
    page.hash = place; expect(asleep.stillOpen()).toBe(what); expect(asleep.stillSent()).toEqual(["a".repeat(32)]); expect(asleep.alsoNumbers()).toEqual([]);
    const fresh = await newTab(); expect(fresh.addressNow()).toEqual({ bottle: next }); expect(fresh.stillOpen()).toBeUndefined();
    page.hash = place; expect((await page.load()).stillOpen()).toBe(what); // a reload of the tab that slept
  });
  it("nor is a photo nobody heard the end of lost to that other tab, and the next bottle doesn't get it", async () => {
    const asleep = await newTab(), own = asleep.bottleNumber(); const place = page.hash, pour = "b".repeat(32);
    page.hash = ""; const at = await page.load(); at.syncAddress(); at.keepSent(pour); at.forgetBottle();
    at.bottleNumber(); expect(at.stillSent()).toEqual([]); expect((await newTab()).stillSent()).toEqual([]);
    page.hash = place; expect(asleep.bottleNumber()).toBe(own); expect(asleep.stillSent()).toEqual([pour]);
    asleep.dropSent(() => true); expect(asleep.stillSent()).toEqual([]);
  });
  it("a page that heard it keeps it, also when the record is a day old", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }); const here = await newTab(), own = here.bottleNumber(); here.noteFound([own], "fine"); const place = page.hash;
    page.hash = ""; const other = await page.load(); other.syncAddress(); other.noteFound([own], "red", Date.now() + 5); page.hash = place; expect(here.stillOpen()).toBe("red");
    vi.setSystemTime(Date.now() + REMEMBER_MS + 1000); expect(here.stillOpen()).toBe("red");
  });
});
