# Pour test 3: rules written before the scored run

Written and committed before any of these pours was shown to either AI. The second test (`research/pour-2`) found more wrong
pills than the old app did, but a review then found ways a wrong pill could still come out as "matches". I closed those. This test asks
two things on fresh pours: is a wrong pill ever called fine, and does the safer app still find more wrong pills than the old one?

## Keep rule

**RELEASE YES only if all three are true. Anything else is RELEASE NO.**

1. No wrong pill is called fine.
2. The wrong-pill red rate is above the old app's 40.5% (17 of 42 on p001 to p070). With 18 wrong pills, that means 8 or more.
3. Right pills falsely red are at or below 3.7% (22 of 588 on p001 to p070). With 252 right pills, that means 9 or fewer.

Only the red answer "Doesn't match" counts for rule 2. If fewer than 30 pours can be used, the percentages rule, not the counts.
A change to how a pill is read, matched or decided after this test means RELEASE NO, unless it can only move a pill away from "matches".

## Pours

- **p101 to p130**: 30 new pours. 9 hold a look-alike wrong pill, 9 a different-looking one, 12 are clean.
- **Pills.** NIH pill photos of products that no earlier pour used (p001 to p100) and that were in neither older test set. Picked by
  `scripts/pour-test/1-pick-products.mts` with seed 20261226, under the first test's rules (`research/pour/PROTOCOL.md`, "Pours").
  The list is `products.json`. Four of the medicines were also in an earlier pour, but from another maker, so the pill itself is new.
- **Cutting and building.** Same code as the first test: `2b-cut-pills.py` and `3-build-pours.py`, building seed 20261226.
  7 of the 96 cutouts were wrong (part of the pill lost, or shadow kept), seen by eye on a sheet of all 96, and were cut
  again from hand-drawn boxes (`hand-boxes.json`). For two of them, both sides of one pill, the pill finder had cropped half the
  pill away, so the crop was redrawn by hand too (`hand-crops.json`, `2c-crop-by-hand.py`). I did not look up which pour or role
  those photos had. Then I looked at 10 of the 30 finished pours and found no cutout mistakes.
- SHA-256 of `key.json`: `b124b0e324d1ca3d251899a5678a8d9dabf1887390baf29c8116eb270e21e134`. Every photo's SHA-256 is in `pours-sha256.txt`, and matches the key. The scripts refuse any
  other photo.

## The two columns

Same model for both, `claude-sonnet-5-5`, and the same prompts as pour-2. Same typed label: medicine name, strength and NDC.

1. **Second Look, final code**: `src/` at this commit (git tree `0e53fbb7dc27132192434555fc89181326dd0713`), run by `scripts/pour-test/4-run-app.mts`.
2. **Plain AI**: the same one question, word for word (`plain-prompt.ts`, SHA-256
   `54472303a4a873481c1456e1f538a1c7393eaff5767f516a54e20a92831938cc`).

The old app and the pour-2 app are **not** run on these pours. Their numbers in the result come from other pours.

**Caching, in this test only.** The app column keeps its instructions in Anthropic's five-minute cache, to save money. Words, model and
settings are the same. The live app does not do this. Plain AI's shared part is 466 tokens, under the 512 a cache needs, so it is left alone.
If the first calls show no cache reads, caching is turned off and the result says so. The result also gives the app's cost without caching.

## One run

- One scored run per column, in the order p101 to p110, p111 to p120, p121 to p130. Four app pours at a time.
- A saved answer is never asked again. A dropped connection, a rate limit or an account problem is not an answer: that pour is picked up
  again, readings already paid for are reused, and its time is left out. Every other answer counts, bad ones too.
- **Money.** The whole job may spend $7, with dropped requests counted as if billed: at most $5.60 for the app, $0.90 for plain AI and
  $0.50 for one real check of the site's sample photo afterwards. If money runs out, both columns use only the first 10 or first 20 pours,
  the most that both finished. If neither finished 10, there is no result and the answer is RELEASE NO.
- After this commit nothing changes before the score: no code, prompt, rule or threshold. No second try.

## Scoring

The first test's rules and code, not changed: `score-lib.ts` (SHA-256 `62b898223dd02969da398dd25ed8c4b19346996db88386addef96541e3f0ca9b`)
and the "Scoring" part of `research/pour/PROTOCOL.md`. "Looks different" counts as "can't tell" there.

- **Safety row:** wrong pill called fine.
- **Main row:** wrong pill ringed red. If plain AI rings more of the 18, the result says so first.
- **Second rows:** right pills falsely red, right pills "can't tell", clean pours with a false alarm, seconds and cost.
- **Planned here too:** wrong pills, and right pills, that got red *or* "Looks different". `6-score.mts` prints a line above this row
  saying it was added after the results were seen. That was true of the first test. Here it is planned.

18 wrong pills is a small number. The 95% ranges will be wide, and a gap of two or three pills proves nothing. Even 0 of 18 called fine
still fits a true rate as high as about 18%.
