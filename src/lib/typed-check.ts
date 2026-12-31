import type { Said as SaidUnread, UnreadNow } from "./bottle/unread";
import type { CheckResult } from "./check-service";

export type TypedFields = { mode: "ndc" | "name"; ndc: string; drugName: string; strength: string; side1: string; side2: string; colors: string[]; shape: string; form: string; uncertain: boolean };
export const EMPTY_TYPED: TypedFields = { mode: "ndc", ndc: "", drugName: "", strength: "", side1: "", side2: "", colors: [], shape: "", form: "tablet", uncertain: false };

/**
 * The number of the pill that is typed in. "Check my pill" starts another one, but only after an answer: when it was lost on the
 * way, the server may have counted this pill already. An answer on hold is asked for `again` about the same one.
 */
export function typedPills() {
  let id = "", waits = false;
  return { next(again = false) { if (!id || !(again || waits)) id = crypto.randomUUID(); waits = true; return id; }, answered() { waits = false; } };
}
/** `bottle`: which bottle this pill is from, and `pill`: the typed pill's own number, the same when it is asked about once more. A saved sample is nobody's bottle. */
export function typedRequest(fields: TypedFields, bottle?: { own: string; also: string[]; red: boolean; unread?: SaidUnread; pill?: string }) {
  return {
    ...(bottle ? { bottleId: bottle.own, ...(bottle.also.length ? { sameBottles: bottle.also } : {}), ...(bottle.red ? { foundRed: true } : {}), ...(bottle.unread ? { unread: bottle.unread } : {}), ...(bottle.pill ? { checkId: bottle.pill } : {}) } : {}),
    label: fields.mode === "ndc" ? { ndc: fields.ndc.trim(), form: fields.form } : { drugName: fields.drugName.trim(), strength: fields.strength.trim(), form: fields.form },
    pill: { imprintSides: [fields.side1, fields.side2].map(s => s.trim()).filter(Boolean), imprintConfidence: fields.uncertain ? 0.4 : 1, colors: fields.colors, colorConfidence: fields.colors.length ? 1 : 0, shape: fields.shape, shapeConfidence: fields.shape ? 1 : 0, form: fields.form, guess: null },
  };
}

/** A sentence of our own; anything else that goes wrong is a lost connection, and its raw words are never shown. */
class Said extends Error {}

/** `held`: something seen on this bottle, in this check or another one, is still open. `unread`: pills of it that nobody could read. */
export async function typedAnswer(response: Response): Promise<CheckResult & { held?: true; unread?: UnreadNow }> {
  const body = await response.json();
  if (!response.ok) throw new Said(typeof body?.error === "string" ? body.error : "We couldn't finish the check. Try again.");
  return body;
}

export const typedProblem = (error: unknown) => (error instanceof Said ? error.message : "We lost the connection before the check was done. Try again.");
