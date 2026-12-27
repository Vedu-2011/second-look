// The page address says which bottle is being checked: a random number for the bottle, and the link of a red answer about it.
// So a reload, a visit to another page of this site or the Back button doesn't forget what was already found. Nothing is stored
// in the browser. "It's another bottle" takes both out again, and an old address can't bring them back.
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
export type BottleAddress = { bottle?: string; red?: string };
const part = (name: keyof BottleAddress, flags = "") => new RegExp(`(^#?|&)${name}=(${UUID})(?=&|$)`, flags);

export function readAddress(hash: string): BottleAddress {
  const bottle = part("bottle").exec(hash)?.[2], red = part("red").exec(hash)?.[2];
  return { ...(bottle ? { bottle } : {}), ...(red ? { red } : {}) };
}
/** The same address with these two in it. Whatever else it says (which check is open, a place on the page) stays in front. */
export function writeAddress(hash: string, { bottle, red }: BottleAddress): string {
  let own = hash.replace(/^#/, "");
  for (const name of ["bottle", "red"] as const) own = own.replace(part(name, "g"), "");
  const all = [own.replace(/^&+|&+$/g, ""), bottle ? `bottle=${bottle}` : "", red ? `red=${red}` : ""].filter(Boolean).join("&");
  return all ? `#${all}` : "";
}

let kept: BottleAddress = {};
const gone = new Set<string>();
const known = (found: BottleAddress): BottleAddress => ({ ...(found.bottle && !gone.has(found.bottle) ? { bottle: found.bottle } : {}), ...(found.red && !gone.has(found.red) ? { red: found.red } : {}) });

/** What is known now, put into the address again when a link or Back took it out. */
export function syncAddress(): void {
  if (typeof window === "undefined") return;
  const { hash, pathname, search } = window.location;
  kept = { ...known(readAddress(hash)), ...kept };
  const next = writeAddress(hash, kept);
  if (next !== (hash === "#" ? "" : hash)) window.history.replaceState(window.history.state, "", next || pathname + search);
}
export const addressNow = (): BottleAddress => (typeof window === "undefined" ? {} : { ...known(readAddress(window.location.hash)), ...kept });
/** The number of the bottle being checked. It is made with the first check that is sent. */
export function bottleNumber(): string {
  syncAddress();
  if (!kept.bottle) { kept = { ...kept, bottle: crypto.randomUUID() }; syncAddress(); }
  return kept.bottle!;
}
export function keepRedLink(id: string): void { syncAddress(); if (kept.red && kept.red !== id) gone.add(kept.red); kept = { ...kept, red: id }; syncAddress(); }
/** Another bottle, and the person said so. */
export function forgetBottle(): void {
  syncAddress();
  for (const id of [kept.bottle, kept.red]) if (id) gone.add(id);
  kept = {}; syncAddress();
}
