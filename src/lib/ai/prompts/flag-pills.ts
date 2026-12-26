// One plain question about the whole photo, with the label's medicine in it: which pills don't belong? These are the exact
// words the plain AI got in the pour tests (scripts/pour-test/plain-prompt.ts), so the measured result is about this question.
// The answer never decides alone: src/lib/bottle/ai-flag.ts checks each flag against the FDA record first.
export const FLAG_PILLS_PROMPT_VERSION = "plain-v1";
export const FLAG_MAX_TOKENS = 3000;

/** What the label says, cleaned: it comes from a photo, so it is somebody else's text. */
export type FlagLabel = { name: string; ndc: string };

export const flagPillsPrompt = ({ name, ndc }: FlagLabel): string => `These pills were poured out of one pharmacy bottle.
The label on the bottle says: ${name}${ndc ? ` (NDC ${ndc})` : ""}.

Which pills don't match this label? Say can't tell if unsure.

Look at every pill in the photo. Then use the report tool once and list every pill you see, each with:
- x and y: the middle of the pill, as a share of the photo's width and height (0 to 1, from the top left corner)
- print: the letters and numbers you can read on it ("" if none)
- answer: "does_not_match", "matches" or "cant_tell"`;

export const flagPillsTool = {
  name: "report",
  description: "Report every pill in the photo.",
  input_schema: {
    type: "object" as const,
    properties: {
      pills: {
        type: "array", items: {
          type: "object",
          properties: { x: { type: "number" }, y: { type: "number" }, print: { type: "string" }, answer: { type: "string", enum: ["does_not_match", "matches", "cant_tell"] } },
          required: ["x", "y", "print", "answer"],
        },
      },
    },
    required: ["pills"],
  },
};
