# Pour test 5: Second Look on 20 pours it had never seen

**This score belongs to one version of the code, `91a1091`, and the code has changed a lot since.** Break-in tests after the run found more ways a
wrong pill could end up looking fine, and closing them changed the rule itself (see [WHY-A-WRONG-GREEN.md](../WHY-A-WRONG-GREEN.md)). So this
page is a record of what happened. It is not the score of the reader as it is now. That needs a new test on new photos.

Run once, Dec 26, 2026. The rules, the code and every photo's hash were committed before the run ([PROTOCOL.md](PROTOCOL.md)).

| Rule | Needed | Got | |
|---|---|---|---|
| Wrong pill called fine | 0 | 0 of 12 | pass |
| Wrong pill ringed red | 6 of 12 or more | 11 of 12 = 91.7% | pass |
| Right pills falsely red | 6 of 168 or fewer | 5 of 168 = 3.0% | pass |

## Side by side, same 20 photos

| 9 pills in each pour (95% range) | **Second Look, `91a1091`** | **Plain AI** |
|---|---|---|
| **Wrong pill ringed red** | **11 of 12 = 91.7%** (64.6 to 98.5) | **12 of 12 = 100%** (75.8 to 100) |
| Wrong pill called fine | 0 of 12 (0 to 24.2) | 0 of 12 (0 to 24.2) |
| Wrong pill "can't tell" | 1 of 12 = 8.3% (1.5 to 35.4) | 0 of 12 (0 to 24.2) |
| Look-alike wrong pill ringed red | 5 of 6 (43.6 to 97.0) | 6 of 6 (61.0 to 100) |
| Different-looking wrong pill ringed red | 6 of 6 (61.0 to 100) | 6 of 6 (61.0 to 100) |
| Right pills falsely ringed red | 5 of 168 = 3.0% (0 to 8.3) | 9 of 168 = 5.4% (0 to 12.4) |
| Right pills "can't tell" | 97 of 168 = 57.7% (39.8 to 75.2) | 40 of 168 = 23.8% (11.2 to 37.9) |
| Right pills called fine | 66 of 168 = 39.3% (21.3 to 57.9) | 119 of 168 = 70.8% (57.8 to 83.2) |
| Clean pours with a false red mark | 0 of 8 (0 to 32.4) | 1 of 8 = 12.5% (2.2 to 47.1) |
| Pours with the right pill count | 20 of 20 (83.9 to 100) | 20 of 20 (83.9 to 100) |
| Seconds per pour, middle / 95% | 12.5 / 41.1 (16 pours) | 6.0 / 7.6 |

Plain AI found one more wrong pill and called many more right pills fine. The false-red ranges overlap, so this does not show that Second Look
makes fewer false alarms.

## What went wrong

- **p174, the one wrong pill not ringed.** The app read only "93" on it, a maker's number that is on the right pill too. It said "can't tell".
- **p171, 4 right pills falsely red.** The app read "PLIVA 430" on them. The FDA record for that product code says "WPI;2229", so the print in the photo and the
  record we compare with don't agree. Plain AI falsely ringed 4 pills on this pour too.
- **p180, 1 right pill falsely red.** No print was read, and the AI said it looked like another medicine.

## What the new rule costs (saved answers run again, $0)

The rule was turned around after this run: green only with proof. These counts come from running the **saved** answers of tests 4 and 5 through the
newer code. **They are practice, not a score**: those photos were looked at while the rule was being written.

| Right pills that get "can't tell" | Test 4 photos | Test 5 photos |
|---|---|---|
| Before the new rule | 165 of 252 | 97 of 168 |
| First version of the new rule (`ad40897`) | 200 of 252 | 126 of 168 |
| Now | 187 of 252 | 124 of 168 |

| Now, on the saved answers | Test 4 photos | Test 5 photos |
|---|---|---|
| Wrong pill called fine | 0 of 18 | 0 of 12 |
| Wrong pill ringed red | 12 of 18 | 11 of 12 |
| Right pills falsely red | 6 of 252 | 5 of 168 |
| Right pills called fine | 59 of 252 | 39 of 168 |
| Clean pours that are green after ONE photo | 0 of 12 | 0 of 8 |

So about 3 in 4 right pills now get "can't tell" from one photo. A person has to turn those pills over and take another photo.

**Why right pills get "can't tell"** (counted on one earlier version of the new rule, 311 pills):

- **About 165 lie with the blank side or only the maker's name up.** One photo can't prove those. The next photo, with the pills turned over, can.
  If neither side names the medicine alone, the app sends the person to "Check one pill".
- 38 had a look that read another print on them.
- 21 had a color or shape in the whole photo that didn't fit the record.
- 13 were picked out by the AI though their print was close to the record.
- The rest are small groups of 1 to 5: color or shape in the FDA record that doesn't fit the photo, a drawing read as a letter, odd answers.

I stopped loosening there. The largest group left, "it looks the same as the pills beside it", would give back about 25 to 30 right pills in each set, but it means calling a
pill fine without reading it.

## Limits

- **12 wrong pills is very few.** 0 of 12 still fits a true rate as high as 24%.
- Made pours: pills cut out of NIH photos and placed on a drawn dark towel. No hands, no blur, no touching pills, no real pharmacy error.
- One wrong pill per pour, one try each. The label was typed in.
- Only 2 products are left that no test has used, so a test 6 needs new products and new photos.
- This is not medical advice and not proof that either one is safe.

## Rebuild every number for $0

```
npx tsx scripts/pour-test/6-score.mts research/pour-5/key.json research/pour-5/answers 20 research/pour-5/score.json
python3 -I research/pour-5/audit/second-count.py
```

## Spend

$2.43 settled ($2.08 app, $0.34 plain AI). 19 requests never reported a cost. Billed like the dearest finished one in their log, the total is $2.85.
