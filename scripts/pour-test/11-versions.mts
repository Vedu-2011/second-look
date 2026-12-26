// Shows where the readings of one known pour's wrong pill stand against every FDA print of the labelled medicine. $0.
// Usage: tsx 11-versions.mts <key.json> <pour id>:<print> ...
import { resolveLabelData } from "../../src/lib/check-service";
import { standing } from "../../src/lib/bottle/two-readings";
import type { PillReading } from "../../src/lib/verdict-engine";
import { readJson, type Key } from "./common";

const [keyFile, ...asks] = process.argv.slice(2), pours = readJson<Key>(keyFile).pours.slice(0, 70);
for (const ask of asks) {
  const [id, print] = ask.split(":"), pour = pours.find((p) => p.id === id);
  if (!pour) throw new Error(`${id} is not a known pour`);
  const { data } = await resolveLabelData({ ndc: pour.labelNdc, drugName: pour.labelName });
  const versions = [data?.labelProduct, ...(data?.sameDrugProducts ?? [])].flatMap((p) => (p?.imprintRaw ? [p.imprintRaw] : []));
  const reading = { imprintSides: print.split("/"), imprintConfidence: 1, colors: [], colorConfidence: 0, shape: null, shapeConfidence: 0 } as unknown as PillReading;
  console.log(id, print, "→", standing(reading, versions), "|", [...new Set(versions)].join(" | "));
}
