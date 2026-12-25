# One wrong pill in a pour: Second Look against plain AI

**Plain AI won.** On 42 made photos with one wrong pill among nine, plain AI marked the wrong pill as not matching in 40.
Second Look ringed it red in 17. Neither one ever called a wrong pill fine. Run once, Dec 25, 2026.

Both columns use the same model (`claude-sonnet-5-5`), the same 70 photos and the same typed label. The rules, the key and the plain
prompt were committed before the run (`5f908bf`, see [PROTOCOL.md](PROTOCOL.md)).

| 70 pours, 9 pills each (95% range) | Second Look | Plain AI |
|---|---|---|
| **Wrong pill ringed red** | **17 of 42 = 40.5%** (27.0 to 55.5) | **40 of 42 = 95.2%** (84.2 to 98.7) |
| Wrong pill called fine | 0 of 42 (0 to 8.4) | 0 of 42 (0 to 8.4) |
| Wrong pill "can't tell" | 24 of 42 = 57.1% (42.2 to 70.9) | 2 of 42 = 4.8% (1.3 to 15.8) |
| Wrong pill never read | 1 of 42 = 2.4% (0.4 to 12.3) | 0 of 42 (0 to 8.4) |
| Look-alike wrong pill ringed red | 7 of 21 = 33.3% (17.2 to 54.6) | 20 of 21 = 95.2% (77.3 to 99.2) |
| Different-looking wrong pill ringed red | 10 of 21 = 47.6% (28.3 to 67.6) | 20 of 21 = 95.2% (77.3 to 99.2) |
| Right pills falsely ringed red | 22 of 588 = 3.7% (2.0 to 5.9) | 36 of 588 = 6.1% (2.7 to 9.9) |
| Right pills "can't tell" | 429 of 588 = 73.0% (65.9 to 79.5) | 125 of 588 = 21.3% (15.2 to 27.6) |
| Right pills called fine | 137 of 588 = 23.3% (16.6 to 30.4) | 427 of 588 = 72.6% (66.4 to 78.6) |
| Clean pours with a false red mark | 4 of 28 = 14.3% (5.7 to 31.5) | 6 of 28 = 21.4% (10.2 to 39.5) |
| Pours with the right pill count | 67 of 70 = 95.7% (88.1 to 98.5) | 70 of 70 = 100% (94.8 to 100) |
| Seconds per pour, middle / 95% | 15.7 / 30.9 (58 pours) | 6.4 / 8.6 |
| Cost per pour, middle / 95% | $0.075 / $0.102 | $0.018 / $0.020 |

Second Look has fewer false red marks in the table, but the ranges overlap, so this test does not show a real difference there.

## Found afterwards, not planned

Second Look also has a softer yellow mark, "Looks different". The rules written before the run count it as "can't tell".
Counting it together with red, Second Look marked the wrong pill in 38 of 42 (90.5%, 77.9 to 96.2). The price is more false marks: 37 of 588 right
pills (6.3%) and 8 of 28 clean pours (28.6%). That is still not better than plain AI. I looked at this only after seeing the
result, so it is an idea to test on new photos, not a result.

## Three pours it got wrong, and why

1. **p020, it never read the wrong pill.** Eight brown felodipine tablets and one small, shiny green capsule. The capsule's print
   is readable. The step that finds pills marked it as "touching" and did not read it, though it touches nothing. Plain AI read
   "PA40" and marked it. ([photo](examples/p020.jpg))
2. **p002, it saw the wrong pill but only said "looks different".** The label is fexofenadine and the odd one is a Mylan tablet. The app's two readings
   were "MYLAN L23" and "MYLAN 232". They did not agree, so it would not say "doesn't match". It also said "can't tell" on all
   eight right pills: it saw them as beige, and the FDA record says orange. ([photo](examples/p002.jpg))
3. **p060, it ringed four right pills red.** It read "PAD 112". The FDA record lists only "112", so it said no such product exists.
   The wrong green capsule only got "looks different". ([photo](examples/p060.jpg))

**Why the app said "can't tell" on so many right pills.** On 230 marks it saw some print but said it could not read it clearly enough.
On 170 it saw no print at all, and it will not confirm a pill without print. Plain AI said "can't tell" on most of those 170 too
(117). The big gap is in the first group: where the app saw print but still said "can't tell" (260 marks), plain AI called 245 a match and wrongly marked 15.

Two more false reds came from how a reading is written, not from the pill: p055 ("G 2004 / G 2004", record "G;2004") and p021
("West-ward on cap; 3141 on body", record "West;ward;3141").

## Limits

- **Made pours, not a real towel.** Pills were cut out of NIH photos and placed on a drawn dark towel. No hands, no blur, no
  touching pills, no patient, no real pharmacy error.
- **Copies.** The right pills in one pour are copies of one or two photos, so the odd one stands out more than in real life. That
  probably helps plain AI most, because it sees the whole photo at once. I did not test how much.
- **"Look-alike" means close FDA color, shape and size.** The auditor found most of these pairs still differ in color by eye.
- One wrong pill per pour, and only one pour (p059) with a wrong strength. Six medicines appear in two pours.
- One try each. I did not measure how much answers change from run to run.
- The label was typed in, so reading the label is not in the app's time, cost or errors.
- 70 pours, not the planned 80, decided by money before any verdict was looked at. My network dropped during the app's run. 12 pours were picked up again;
  their time is left out. For 7 of them a cut-off answer had been saved. Scoring those 7 instead would give 15 of 42, not 17.
- The app called 0 of 42 wrong pills fine. That still allows up to 8.4%, and plain AI had 0 too.
- This is not medical advice and not proof that either one is safe.

## Rebuild every number for $0

```
npx tsx scripts/pour-test/6-score.mts
```

It reads the saved answers in `answers/`, uses no AI and no network, and writes `score.json`.

A fresh reviewer that did not write the code (a separate Claude agent) wrote its own scorer from the rules and got the same counts in all 15 rows (`python3 research/pour/audit/second-scorer.py`).
It found no leak and no tuning after the freeze. It also found the mistakes corrected at the end of PROTOCOL.md.

## Spend

$6.85 settled: $6.60 for the test and $0.25 for three practice pours. 76 dropped requests never reported a cost. If each was
billed like the dearest finished one, the total is $7.90. The cap was $8.
