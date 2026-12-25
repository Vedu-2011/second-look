import { expect, it } from "vitest";
import { boundedJson, crossSite, errorKind } from "./request-guard";
const post = (body: BodyInit, headers: Record<string, string> = { "content-type": "application/json" }) => new Request("http://localhost/", { method: "POST", body, headers, duplex: "half" } as RequestInit);

it("stops reading a body once it is too big, whatever it says its size is", async () => {
  let given = 0;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { given++; c.enqueue(new Uint8Array(1000).fill(65)); } });
  await expect(boundedJson(post(endless), 5000)).rejects.toMatchObject({ status: 413 });
  expect(given).toBeLessThan(12);
});
it("takes JSON only", async () => {
  expect(await boundedJson(post('{"a":1}'), 100)).toEqual({ a: 1 });
  await expect(boundedJson(post("{", ), 100)).rejects.toMatchObject({ status: 400 });
  await expect(boundedJson(post("{}", { "content-type": "text/plain" }), 100)).rejects.toMatchObject({ status: 415 });
});
it("turns away another site's page, not our own page or a plain tool", () => {
  for (const site of ["cross-site", "same-site"]) expect(crossSite(post("{}", { "sec-fetch-site": site }))?.status).toBe(403);
  for (const site of ["same-origin", "none"]) expect(crossSite(post("{}", { "sec-fetch-site": site }))).toBeNull();
  expect(crossSite(post("{}"))).toBeNull();
});
it("logs the kind of error and where, never its words", () => {
  const error = Object.assign(new Error("Jane Doe, metformin\n    at Jane (x:1:1)"), { code: "ECONNRESET", status: 502 });
  const kind = errorKind(error);
  expect(kind).toMatchObject({ name: "Error", code: "ECONNRESET", status: 502 });
  expect(kind.at?.length).toBeGreaterThan(0);
  expect(JSON.stringify(kind)).not.toMatch(/Jane|metformin/);
  expect(errorKind("Jane")).toEqual({ name: "UnknownError" });
});
