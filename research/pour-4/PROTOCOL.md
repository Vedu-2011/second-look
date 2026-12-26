# Pour test 4: let plain AI raise the flag, let the FDA record hold it back

Written before anything was run. Test 3 said no: our reader ringed 5 of 18 wrong pills, plain AI ringed all 18. So the question
here is whether the reader gets better when plain AI's own opinion of the photo is allowed to raise a red.

## What plain AI did on the 130 pours I already have (saved answers, nothing new asked)

It flagged 40 of 42, 17 of 18 and 18 of 18 wrong pills, and never called a wrong pill fine. It also flagged right pills: 36 of 588,
14 of 252 and 0 of 252 (`plain-flags.json`). Those right pills were of two kinds: a real print of the label's own medicine
that the AI didn't know, and a blank or worn side that many pills in the photo show the same way.

## The rule, version 1

The app asks one more question: the same one plain AI gets, word for word, about the whole photo, with the medicine name and NDC from
the label. Its answer is "doesn't match", "matches" or "can't tell" for each pill, tied to our numbered pills by position. If the question fails, or
it gives no pills, nothing changes. A point that lands on no pill only counts under part 6.

1. **Flag.** A pill the AI says doesn't match goes red, unless 2 or 3 holds it back.
2. **The record holds it back.** If any look at that pill (close-up, whole photo, second close-up, or the print the AI itself gave)
   reads a print that is on an FDA record of the label's medicine, or one slip from it, the pill is "can't tell", not red.
3. **Three alike hold it back.** If three or more flagged pills look alike in size, shape and color, they are "can't tell": more likely
   one side of the right pill that the AI doesn't know than three wrong pills.
4. **Our own red, softened.** A pill we made red from its print becomes "can't tell" only if the AI says "matches" AND the print shares
   a number or word with the record, or is one slip from it. A print that is plainly from another medicine stays red whatever the AI says, so
   writing in a photo can't switch off a red.
5. **Never toward fine.** Every change ends in red or "can't tell". A pill that was "matches" or "looks the same" and gets flagged loses
   that answer. The AI saying "matches" never makes a pill fine, and never closes an open question.
6. **A flag with no pill.** (Added while coding, before any paid call.) If the AI flags a spot that belongs to none of our numbered
   pills, no pill goes red, but the bottle as a whole can't be called fine.

**A limit I know about.** These pours hold one wrong pill at most. In a bottle where many pills are the same wrong medicine with no
readable print, part 3 says "can't tell", not "doesn't match".

## Bar (same as test 3, not lowered)

On fresh pours: wrong pill called fine = 0. Wrong pills red at least 8 of 18. Right pills falsely red at most 9 of 252. All three, or no release.

## Practice

Only pours p001 to p130. Every try goes in `TRIES.md`, passes and failures, with its cost.
