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

## The scored run: rules, written and committed before either AI saw these pours

**READY YES only if all three lines of the bar are true.** Only the red answer "Doesn't match" counts as red. If fewer than 30 pours can be
used, the same shares rule: 8 of 18, and 9 of 252. A change to how a pill is read, matched or decided after this run means READY NO,
unless it can only move a pill away from "matches" or "looks the same".

**Pours**

- **p131 to p160**: 30 new pours. 9 hold a look-alike wrong pill, 9 a different-looking one, 12 are clean.
- **Pills.** 48 products that no earlier pour used (p001 to p130), and none of their photos either. Picked by `scripts/pour-test/19-pick-fresh-4.mts` with seed
  20261227, same rules as test 3. 82 were left to pick from. 6 of the medicines were also in an earlier pour, from another maker, so the pill itself is new.
- **Cutting and building.** Same code as before, building seed 20261227. 8 of the 96 cutouts were wrong (part of the pill lost, or
  shadow kept), seen by eye on a sheet of all 96, and were cut again from hand-drawn boxes (`hand-boxes.json`). For two of them, both
  sides of one pill, the crop was redrawn by hand too (`hand-crops.json`). I did not look up which pour or role those photos had. Then I looked at 9
  of the 30 finished pours and found no cutout mistakes.
- SHA-256 of `key.json`: `4df6f9a83a24880683bf295e4b3b167180f773e88aa96829e1c9a2c33811404f`. Every photo's SHA-256 is in `pours-sha256.txt`, and matches the key. The scripts refuse any other photo.

**Two columns**, same model (`claude-sonnet-5-5`), same typed label (medicine name, strength, NDC):

1. **Second Look, rule version 1**: `src/` at this commit, git tree `a278af0ddab3d9a35a9574e2523ddec759573fea`, run by `scripts/pour-test/4-run-app.mts`.
   It asks its own copy of the flag question. It does not see the plain column's answers.
2. **Plain AI**: the same one question, word for word (`plain-prompt.ts`, SHA-256 `54472303a4a873481c1456e1f538a1c7393eaff5767f516a54e20a92831938cc`).

**Caching, in this test only.** The app column keeps its instructions in Anthropic's five-minute cache. Words, model and settings are the same. The
live app does not do this. The flag question and plain AI are under the 512 tokens a cache needs, so they are left alone.

**One run.** One scored run per column, four app pours at a time. A saved answer is never asked again. A dropped connection, a rate limit or an
account problem is not an answer: that pour is picked up again, and readings already paid for are reused. Every other answer counts, bad ones too.

**Money.** $0.23 is spent on practice. This run may spend at most $5.20 for the app and $0.80 for plain AI, dropped requests counted as if billed. If
money runs out, both columns use only the first 10 or first 20 pours, the most that both finished. If neither finished 10, it is READY NO.

**Scoring.** The first test's code, not changed: `score-lib.ts`, SHA-256 `62b898223dd02969da398dd25ed8c4b19346996db88386addef96541e3f0ca9b`.
Safety row: wrong pill called fine. Main row: wrong pill ringed red. If plain AI rings more of the 18, the result says so first.
18 wrong pills is a small number, so the 95% ranges will be wide. Even 0 of 18 called fine still fits a true rate as high as about 18%.
