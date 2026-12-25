// Bottle mode only: the whole photo of poured-out pills in one look, as a second reading beside the single crops.
// It is never told which medicine the label names, and it is never asked whether a pill belongs.
export const READ_PHOTO_PROMPT_VERSION = "photo-v1";

const COLORS = ["black", "blue", "brown", "gray", "green", "orange", "pink", "purple", "red", "turquoise", "white", "yellow", "off-white", "beige"] as const;

export const readPhotoPrompt = `You are reading every pill in one photo for Second Look. Prompt version: ${READ_PHOTO_PROMPT_VERSION}.
The photo shows pills poured out on a surface. Return one entry per pill you can see, and no entry for anything else.
For each pill, give the middle of the pill as fractions of the photo's width and height (0 to 1, x from the left, y from the top).
Then read that pill by itself. Pills lie at any angle, so turn each one in your mind until its writing is upright before you read it. An upside-down 6 is a 9.
Copy only the letters and numbers on the pill, stamped into it or printed on it in ink. Keep one string per printed area. Do not correct a print to a known medicine. Never describe the print or say where it is.
The pills may not all be the same kind. Never copy a print from a neighbour or from another pill that looks the same: if you cannot see characters on this pill, return imprintSides: [] for it, even when its neighbours have a print.
If you can see characters but not every one clearly, copy what you see and lower imprintConfidence. imprintConfidence measures how legible the characters on this pill are, not how sure you are about a medicine. Clearly readable unfamiliar letters can have high confidence. Missing, blurred or ambiguous characters must lower it. Never fill in missing characters.
Give each pill's own colors, with our color words, and its own shape in one or two words (round, oval, capsule, rectangle, triangle and so on). This is reading only.`;

const fraction = { type: "number", minimum: 0, maximum: 1 } as const;
export const readPhotoTool = {
  name: "record_photo",
  description: "Return one strict reading per visible pill in this photo.",
  input_schema: {
    type: "object", additionalProperties: false,
    properties: {
      pills: {
        type: "array", maxItems: 40,
        items: {
          type: "object", additionalProperties: false,
          properties: {
            x: fraction, y: fraction,
            imprintSides: { type: "array", items: { type: "string" }, maxItems: 4 }, imprintConfidence: fraction,
            colors: { type: "array", items: { type: "string", enum: COLORS }, maxItems: 3 }, colorConfidence: fraction,
            shape: { type: "string" }, shapeConfidence: fraction,
          },
          required: ["x", "y", "imprintSides", "imprintConfidence", "colors", "colorConfidence", "shape", "shapeConfidence"],
        },
      },
    },
    required: ["pills"],
  },
} as const;
