# Why a wrong pill could ever be called fine

Dec 26, 2026. Written before changing the rule. It is about the design, not about one bug.

## The short answer

Until now "matches" was what was left over. The code read a pill, looked for a reason to say no, and when it found none it
said "matches". So every reason we had not thought of, and every answer that was missing, broken or odd, ended on the green side.
Each round of break-in tests found new reasons, and each fix added one more "but not when…". That list has no end.

## Every path to a green answer (before the change)

| # | Path | What it could leave out |
|---|---|---|
| 1 | The engine: the print read is on the label's FDA record | Color or shape that nobody was sure of was skipped, not required |
| 2 | Two or three looks "settle" one print | The look that lost the vote |
| 3 | Neighbours: a half-sure print is raised because two pills beside it read the same | It rests on other pills |
| 4 | "Looks the same as the confirmed ones" | The pill's own print was never read at all |
| 5 | A pile of touching pills: "the pills we read match" | A pill under another one |
| 6 | The look at the whole photo, or the AI's yes/no answer, failed or left a pill out | The check went on without it |
| 7 | One wrong letter let go, or a poor look dropped | A print that differs by one letter can be another medicine |
| 8 | A later photo closes what an earlier photo left open | The odd pill may have been turned over, moved or taken away |
| 9 | Only one pill in the photo: two views are joined, and the less sure number counts | A sure "no" from the first view could turn into "not sure", then into yes |

Paths 1 to 7 share one fault: silence counts as "yes". Paths 8 and 9 share another: what was seen once can be forgotten.

## The rule turned around

One function now hands out green, at the very end, and nothing else can. It does not look for a reason to say no. It looks for proof,
and proof is a fixed, short list. For a pill:

1. A close-up of this pill came back whole and in the right form, and it shows one pill.
2. The print read is on the FDA record we matched, exactly, and says enough to name the medicine.
3. Color and shape were both seen, and both fit that record.
4. The look at the whole photo has an entry for this pill, and nothing in it speaks against the record.
5. The AI's yes/no answer for this pill is "matches", and any print it wrote down is on the record too.
6. No look at this pill, however unsure, read a print that is not on the record.

For the bottle: every pill has that proof; the number of pills found, seen and answered for is the same; nothing touches, is cut off or
is left over; the label is clear; and no earlier photo left anything open.

One missing item gives "can't tell". It does not matter why it is missing. So a kind of broken answer nobody has thought of also gives
"can't tell". Reasons to say no still matter, for red and for the words on the screen, but they are no longer what keeps a pill from being green.

And nothing is forgotten: a red stays red for that check, in every later photo. If any look spoke against the label, later photos
can't make that bottle green. That takes a new check.

"Looks the same as the others" and "the pile looks right" are no longer green answers.

## Other designs I looked at

- **Keep adding rules.** Three rounds showed this doesn't settle down.
- **Let the AI's "matches" decide.** Then one confident wrong answer is enough. Here it is needed, but it is never enough.
- **Never say green.** Safe, but then the check only ever says "no" or "don't know", and people would stop using it.

## What it costs, and what it can't do

More right pills get "can't tell". The counts are in `research/pour-5/RESULT.md`.

It can't catch a wrong pill when every look makes the same mistake and reads the label's own print, color and shape on it. That is a
reading error, not a rule error, and only a test on new photos can say how often it happens. It also can't know about a pill that is not in the photo.
