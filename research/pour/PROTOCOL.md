# The pour test: rules written before the scored run

Written and committed on Dec 25, 2026, before any test pour was shown to either AI. Second Look's pour-and-snap mode is
checked for one thing: does it catch one wrong pill in a pour of nine?

## Pours

- **Pills.** NIH pill photos (C3PI, camera Canon PowerShot G10, both sides) of products that are in neither the development
  set (200 photos) nor the holdout set (150 photos), also not under another company's code. Order drawn with seed 20261225.
  A product needs an FDA record with an imprint, a color, a shape and a size from 5 to 23 mm. Code: `scripts/pour-test/1-pick-products.mts`.
- **Wrong pills.** Always another medicine, and its print is on no version of the label's medicine in FDA records.
  *Look-alike* = same FDA colors, same or close shape, at most 3 mm apart in length. *Different* = another color or another shape.
  One exception to "another medicine" is possible by this rule: another strength filed under its own FDA group (Sildenafil 50 and 25 mg).
- **Each product is used once**, so no medicine appears in two pours.
- **Photos.** Each pill is cut out of its NIH photo with SAM 2.1 (not a model under test). I looked at all 320 cutouts. 21 went
  wrong (part of the pill lost, or tray and shadow kept) and were cut again from hand-drawn boxes: all 17 with a solidity
  under 0.97, plus 4 seen by eye. I did not look up which pour or role those photos had. Boxes: `hand-boxes.json`.
- **Building.** 9 pills at true FDA size on a dark towel (18 px per mm), random side, turn and place, never touching.
  Right and wrong pills go through the same steps. Code: `3-build-pours.py`, seed 20261225.
- 100 pours were built. **The first 80 are the test: p001 to p080. 24 have a look-alike wrong pill, 24 a different-looking one, 32 none.**
  80, because three development pours cost $0.084 each for both columns, so 100 would pass the $8 cap. Every ten pours hold
  3 look-alike, 3 different and 4 clean ones.
- `key.json` holds the answer key and the SHA-256 of every photo. The scripts refuse a photo that does not match.
  SHA-256 of `key.json`: `53ad6e9060b66cbae9f420df1a734c4cfa63a517aada874066afbfcfdf0510df`.

## The two columns

Same model for both: `claude-sonnet-5-5`. Both are told the same label: medicine name, strength and NDC.

1. **Second Look**: the live app's own code, not changed: find the pills, read each one, check it against FDA records
   (`segmentBottle`, `runBottleCheck` with the app's readers, its 262 second limit and "check anyway" on). The label is typed in,
   not read from a photo. Readings are kept in a file, not in Redis.
2. **Plain AI**: the whole photo, one question, one try:

```
These pills were poured out of one pharmacy bottle.
The label on the bottle says: ${name} (NDC ${ndc}).

Which pills don't match this label? Say can't tell if unsure.

Look at every pill in the photo. Then use the report tool once and list every pill you see, each with:
- x and y: the middle of the pill, as a share of the photo's width and height (0 to 1, from the top left corner)
- print: the letters and numbers you can read on it ("" if none)
- answer: "does_not_match", "matches" or "cant_tell"
```

  Its `report` tool is in `scripts/pour-test/plain-prompt.ts` (SHA-256 `54472303a4a873481c1456e1f538a1c7393eaff5767f516a54e20a92831938cc`).

## One run

- One scored run per column. A pour that has a saved answer is never asked again.
- A crash, a dropped connection, a rate limit or an account problem is not an answer: that pour is picked up again, and
  readings already paid for are reused. Its time is then left out. Every other answer counts, bad ones too.
- If money runs out, both columns use the largest first 10, 20, 30… pours that both finished.
- Nothing is tuned after this commit: no code, prompt, rule or threshold.

## Scoring (`scripts/pour-test/score-lib.ts`, tested in `score.test.ts`)

Each pill in the key gets one result.

| Result | Second Look | Plain AI |
|---|---|---|
| red | "Doesn't match" | does_not_match |
| fine | "Matches" or "Looks like the confirmed ones" | matches |
| can't tell | "Can't tell", "Looks different", "Writing face-down" | cant_tell |
| never read or found | no mark on it, or only a "Not read" circle, or the app asked for a new photo | no point near it |

- A Second Look mark belongs to the pill whose box holds the mark's middle. Two marks on one pill: red wins, then can't tell, then fine.
- Plain AI's points are paired one to one with the pills, with the smallest total distance and a limit of 15% of the photo's
  width. That is loose on purpose, so it is not punished for a rough point. No usable answer = "can't tell" for all nine.
- "Fine" is the dangerous one, so "Looks like the confirmed ones" counts as fine even though the app says it is not confirmed.
- The right pill count means exactly 9 pills listed.
- Two rows need no location at all: any red mark in a pour with a wrong pill, and any red mark in a clean pour (a false alarm).
- Ranges are 95%. Rows about pours use Wilson. Rows about right pills redraw whole pours 10,000 times (seed 20261225), because
  pills in one pour share a photo; if something never or always happened, Wilson on the number of pours is used instead.
- Seconds and cost: middle and 95th percentile (nearest rank). Cost is tokens at $2 in and $10 out per million.

## Changes after the freeze

Dec 25, 2026, 2:50 PM PT, before any verdict was looked at or scored. No pour, key, prompt, app code or scoring rule changed.

1. **Dropped connection.** My network dropped during the app's run. The rule above says a dropped connection is not an answer,
   but the script did not know the words "Connection error", so it saved 7 pours with missing readings: p040, p043, p046, p047,
   p048, p050, p051. The script now stops on that error, as the rule says. I found the 7 only by that error text. They are kept in
   `answers/dropped/` and are not scored. They are picked up again, and readings already paid for are reused.
2. **70 pours, not 80.** 73 dropped requests never reported their cost. If each one was billed at the highest price seen, 80 pours
   could pass the $8 cap and 70 could not. So both columns use p001 to p070 (21 look-alike, 21 different, 28 clean). Decided by money only.
3. **Cost per pour** (changed after scoring). It now comes from the spend log, because a pour that was picked up again has paid readings
   that its last answer does not list. This raised the app's cost. No other row changed.
4. **Added after the results were seen, so not a planned result:** how often the app's yellow "Looks different" mark was on the
   wrong pill. The frozen rule counts that mark as "can't tell", and the main table still does.
5. **Corrections from the audit** (a fresh reviewer, after scoring). The sentence "no medicine appears in two pours" above is wrong.
   No *product* is in two pours, but six medicines are, from different makers: simvastatin 5 mg (p009, p070), famotidine 40 mg
   (p015, p040), metoprolol 50 mg (p028, p067), prochlorperazine 10 mg (p029, p034), cefuroxime 500 mg (p035, p044) and trazodone
   100 mg (p043, p061). Also, 12 app pours were picked up again, not only the 7 above: p049, p053, p054, p055 and p064 stopped
   before an answer was saved. In all, 76 requests never reported a cost (75 app, 1 plain).
