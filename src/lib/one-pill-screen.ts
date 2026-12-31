import type { UnreadNow } from "@/lib/bottle/unread";
import type { CheckEvent } from "@/lib/check-input";
import type { CheckResult } from "@/lib/check-service";

/**
 * What the "Check one pill" screen shows, and when. An answer belongs to one check and to the photos that check was
 * sent, and it is only shown when that check is the last one and is done. A new check starts with no answer, so an old
 * "Matches" can never stand beside another pill.
 */
export type OnePillPhase = "label" | "pill" | "checking" | "flip" | "done" | "error";
export type OnePillPhoto = { preview: string; dataUrl: string };
export type OnePillPhotos = { label?: OnePillPhoto; pill?: OnePillPhoto; otherSide?: OnePillPhoto };
type Step = "waiting" | "working" | "done" | "failed";
type Explanation = { summary: string; pharmacyScript: string };
export type OnePillAnswer = { result: CheckResult; shareId?: string; explanation?: Explanation; photos: OnePillPhotos };
export type OnePillState = {
  phase: OnePillPhase;
  photos: OnePillPhotos;
  steps: Step[];
  /** The first side was read, and the server is waiting for the other one. */
  continuation: { id: string; reason: string } | null;
  reading: { imprint?: string; colors?: string; shape?: string };
  earlyMessage: string | null;
  error: string | null;
  answer: OnePillAnswer | null;
  /** Pills of this bottle nobody could read, as this check left them. */
  unread: UnreadNow | null;
  /** The check on screen, and whether it has already said how it ended. */
  run: number;
  ended: boolean;
};
export type OnePillAction =
  | { type: "photo"; which: keyof OnePillPhotos; photo: OnePillPhoto }
  | { type: "clear"; which: keyof OnePillPhotos }
  | { type: "go"; to: "label" | "pill" }
  | { type: "restart"; which?: "label" | "pill" }
  | { type: "tryAgain" }
  | { type: "start"; run: number; photos: OnePillPhotos; /** The same photos, already read. */ again?: true }
  | { type: "event"; run: number; event: CheckEvent }
  /** The server doesn't have the first side any more: the check starts with the first photos again. */
  | { type: "gone"; run: number }
  | { type: "failed"; run: number; message: string };

const WAITING: Step[] = ["waiting", "waiting", "waiting", "waiting"];
export const ONE_PILL_START: OnePillState = { phase: "label", photos: {}, steps: WAITING, continuation: null, reading: {}, earlyMessage: null, error: null, answer: null, unread: null, run: 0, ended: false };
/** Nothing is still happening after an error. */
const stopped = (steps: Step[]) => steps.map((step): Step => (step === "working" ? "failed" : step));

export function onePill(state: OnePillState, action: OnePillAction): OnePillState {
  switch (action.type) {
    case "photo":
      // It was still being prepared when its step was left: it isn't in the check, so it isn't shown there either.
      if (state.phase !== (action.which === "otherSide" ? "flip" : action.which)) return state;
      return { ...state, photos: { ...state.photos, ...(action.which === "otherSide" ? {} : { otherSide: undefined }), [action.which]: action.photo } };
    case "clear":
      return { ...state, photos: { ...state.photos, [action.which]: undefined } };
    case "go":
      return { ...state, phase: action.to };
    case "restart":
      return { ...ONE_PILL_START, run: state.run, phase: action.which ?? "label", photos: action.which ? { ...state.photos, [action.which]: undefined, otherSide: undefined } : {} };
    case "tryAgain":
      // Nothing the person took is thrown away, and a first side that was read still counts.
      return { ...state, error: null, answer: null, phase: state.continuation ? "flip" : state.photos.label && state.photos.pill ? "pill" : "label" };
    case "start":
      // Exactly the photos that are sent, whatever was chosen in the same moment. With another side, the label was read the first time.
      return { ...state, run: action.run, ended: false, phase: "checking", photos: action.photos, answer: null, unread: null, error: null, earlyMessage: null, reading: action.again || state.continuation ? state.reading : {}, steps: [action.again || state.continuation ? "done" : "working", "working", "waiting", "waiting"] };
  }
  // Told right after "take that photo again" too, so the next photo can be of that same pill.
  if (action.type === "event" && action.event.type === "unread") return action.run === state.run ? { ...state, unread: action.event.unread } : state;
  // From here on it is about one check. An older one, or one that already said how it ended, changes nothing.
  if (action.run !== state.run || state.ended) return state;
  if (action.type === "gone") return { ...state, continuation: null, photos: { ...state.photos, otherSide: undefined } };
  if (action.type === "failed") return { ...state, ended: true, error: action.message, phase: "error", steps: stopped(state.steps) };
  const event = action.event;
  switch (event.type) {
    case "step":
      return { ...state, steps: state.steps.map((step, i) => (i === event.step ? event.state : step)) };
    case "reading": {
      if (event.kind !== "pill") return state;
      const pill = event.value as CheckResult["pill"];
      return { ...state, reading: { imprint: pill.imprintSides.join(" / "), colors: pill.colors.join(" · "), shape: pill.shape } };
    }
    case "flip":
      return { ...state, ended: true, continuation: { id: event.continuationId, reason: event.reason }, phase: "flip" };
    case "early_exit":
      return { ...state, ended: true, earlyMessage: event.message, phase: "done" };
    case "error":
      return { ...state, ended: true, error: event.message, phase: "error", steps: stopped(state.steps) };
    case "result": {
      const { shareId, ...result } = event.result as CheckResult & { shareId?: string };
      // The answer came, so nothing is still being read: "Skip" uses the first side, and no step says so.
      return { ...state, ended: true, steps: state.steps.map((step): Step => (step === "failed" ? step : "done")), answer: { result: result as CheckResult, shareId, explanation: event.explanation as Explanation, photos: state.photos }, phase: "done" };
    }
    default:
      return state;
  }
}
/** The answer to show now, if there is one. */
export const shownAnswer = (state: OnePillState) => (state.phase === "done" ? state.answer : null);
