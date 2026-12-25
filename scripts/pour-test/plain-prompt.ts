// Step 5's exact question. Frozen with the key before the scored run.
import { z } from "zod";

export const PLAIN_MAX_TOKENS = 3000;
export const plainPrompt = (name: string, ndc: string): string => `These pills were poured out of one pharmacy bottle.
The label on the bottle says: ${name} (NDC ${ndc}).

Which pills don't match this label? Say can't tell if unsure.

Look at every pill in the photo. Then use the report tool once and list every pill you see, each with:
- x and y: the middle of the pill, as a share of the photo's width and height (0 to 1, from the top left corner)
- print: the letters and numbers you can read on it ("" if none)
- answer: "does_not_match", "matches" or "cant_tell"`;

export const plainTool = {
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
export const plainAnswerSchema = z.object({
  pills: z.array(z.object({ x: z.number(), y: z.number(), print: z.string().default(""), answer: z.enum(["does_not_match", "matches", "cant_tell"]) })),
});
export type PlainAnswer = z.infer<typeof plainAnswerSchema>;
