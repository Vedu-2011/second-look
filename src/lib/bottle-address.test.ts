// The page address is all that is left after a reload, so it has to keep the bottle's number and the link to a red answer.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readAddress, writeAddress } from "./bottle-address";

const A = "0b6c1f0e-5a53-4a1e-9f0c-1a2b3c4d5e6f", B = "7d9e2c44-1111-4222-8333-444455556666";
/** A browser page. `load` opens it again: the code starts from nothing and only the address is left. */
const page = { hash: "", load: async () => { vi.resetModules(); return import("./bottle-address"); } };
beforeEach(() => {
  page.hash = "";
  vi.stubGlobal("window", { location: { get hash() { return page.hash; }, pathname: "/check", search: "" }, history: { state: null, replaceState: (_: unknown, __: string, url: string) => { page.hash = url.startsWith("#") ? url : ""; } } });
});
afterEach(() => vi.unstubAllGlobals());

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
