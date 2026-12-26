export const READ_PILL_PROMPT_VERSION = "pill-v3";

export const readPillPrompt = `You are reading one pill for Second Look. Prompt version: ${READ_PILL_PROMPT_VERSION}.
Report exactly what is visible. Do not correct an imprint to a known medicine. Preserve one string per visible side.
Copy only the letters/numbers on the pill, stamped into it or printed on it in ink, not a description or medicine name. Printed text on shiny softgels is often small, faint and curved: look closely before calling a side blank, and if you can see characters but not every one clearly, copy what you see and lower imprintConfidence. Return imprintSides: [] only when the visible side has no characters at all. Never infer text from the other side or a familiar pill. Keep imprint strings at most 40 characters, shape at most 30, and form at most 20. Shape and form are short words, not explanations. Do not increase confidence just because a medicine seems familiar.
imprintConfidence measures legibility of the characters you transcribed, not confidence in identifying a medicine. Clearly readable unfamiliar letters can have high transcription confidence. Missing, blurred or ambiguous characters must lower confidence. Never fill in missing characters.
Use our FDA color words when possible. Report photo problems: blur, glare, too far, or imprint side down.
The guess is a separate lead only. Code will verify it against FDA records; the guess must never decide the verdict.
If no pill is visible, pillVisible is false. If more than one pill is visible, multiplePills is true. This is reading only.`;

/** Added when the picture is a turned sheet. */
export const turnedSheetNote = `
This image is a sheet that shows ONE pill four times, each copy a quarter turn further. Work out which copy is the right way up and read that one. Report one pill, once. multiplePills is true only if a single copy shows more than one pill.`;

export const readPillTool = {
  name: "record_pill",
  description: "Return the strict transcription and appearance reading of the visible pill.",
  input_schema: {
    type: "object", additionalProperties: false,
    properties: {
      imprintSides: { type: "array", items: { type: "string" }, maxItems: 4 }, imprintConfidence: { type: "number", minimum: 0, maximum: 1 },
      colors: { type: "array", items: { type: "string", enum: ["black", "blue", "brown", "gray", "green", "orange", "pink", "purple", "red", "turquoise", "white", "yellow", "off-white", "beige"] }, maxItems: 3 }, colorConfidence: { type: "number", minimum: 0, maximum: 1 },
      shape: { type: "string" }, shapeConfidence: { type: "number", minimum: 0, maximum: 1 }, form: { type: "string" }, pillVisible: { type: "boolean" }, multiplePills: { type: "boolean" },
      photoProblems: { type: "array", items: { type: "string", enum: ["blur", "glare", "too far", "imprint side down"] }, maxItems: 4 }, scored: { type: ["boolean", "null"] },
      guess: { type: ["object", "null"], properties: { drugName: { type: "string" }, strength: { type: ["string", "null"] } }, required: ["drugName", "strength"], additionalProperties: false },
    },
    required: ["imprintSides", "imprintConfidence", "colors", "colorConfidence", "shape", "shapeConfidence", "form", "pillVisible", "multiplePills", "photoProblems", "scored", "guess"],
  },
} as const;
