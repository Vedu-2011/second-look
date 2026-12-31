import type { CheckResult } from "./check-service";

export type TypedFields = { mode: "ndc" | "name"; ndc: string; drugName: string; strength: string; side1: string; side2: string; colors: string[]; shape: string; form: string; uncertain: boolean };
export const EMPTY_TYPED: TypedFields = { mode: "ndc", ndc: "", drugName: "", strength: "", side1: "", side2: "", colors: [], shape: "", form: "tablet", uncertain: false };

/** `bottle`: which bottle this pill is from. A saved sample is nobody's bottle. */
export function typedRequest(fields: TypedFields, bottle?: { own: string; also: string[]; red: boolean }) {
  return {
    ...(bottle ? { bottleId: bottle.own, ...(bottle.also.length ? { sameBottles: bottle.also } : {}), ...(bottle.red ? { foundRed: true } : {}) } : {}),
    label: fields.mode === "ndc" ? { ndc: fields.ndc.trim(), form: fields.form } : { drugName: fields.drugName.trim(), strength: fields.strength.trim(), form: fields.form },
    pill: { imprintSides: [fields.side1, fields.side2].map(s => s.trim()).filter(Boolean), imprintConfidence: fields.uncertain ? 0.4 : 1, colors: fields.colors, colorConfidence: fields.colors.length ? 1 : 0, shape: fields.shape, shapeConfidence: fields.shape ? 1 : 0, form: fields.form, guess: null },
  };
}

/** A sentence of our own; anything else that goes wrong is a lost connection, and its raw words are never shown. */
class Said extends Error {}

/** `held`: something seen on this bottle, in this check or another one, is still open. */
export async function typedAnswer(response: Response): Promise<CheckResult & { held?: true }> {
  const body = await response.json();
  if (!response.ok) throw new Said(typeof body?.error === "string" ? body.error : "We couldn't finish the check. Try again.");
  return body;
}

export const typedProblem = (error: unknown) => (error instanceof Said ? error.message : "We lost the connection before the check was done. Try again.");
