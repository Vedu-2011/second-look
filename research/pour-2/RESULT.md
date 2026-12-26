# Pour test 2: the new Second Look on 30 pours it had never seen

**Plain AI still won.** On 18 new pours with one wrong pill among nine, plain AI marked the wrong pill as not matching in 17.
The new Second Look ringed it red in 11. **Safety: neither one called a wrong pill fine** (0 of 18 each, which still allows up to 17.6%).
Run once, Dec 25, 2026.

The new app rings the wrong pill in 61% of pours. The old app did in 40%, but on other pours, and the ranges overlap. So this test does not prove the change helped.

Both new columns use the same model (`claude-sonnet-5-5`), the same 30 photos and the same typed label. The rules, the code and every photo's
hash were committed before the run (`1d18dad`, see [PROTOCOL.md](PROTOCOL.md)).

**The "Old Second Look" column comes from other pours** (p001 to p070, the first test). I did not run the old app on the new pours,
so compare it with care.

| 9 pills in each pour (95% range) | Old Second Look, *other pours* (70) | New Second Look (30) | Plain AI (same 30) |
|---|---|---|---|
| **Wrong pill ringed red** | 17 of 42 = 40.5% (27.0 to 55.5) | **11 of 18 = 61.1%** (38.6 to 79.7) | **17 of 18 = 94.4%** (74.2 to 99.0) |
| Wrong pill called fine | 0 of 42 (0 to 8.4) | 0 of 18 (0 to 17.6) | 0 of 18 (0 to 17.6) |
| Wrong pill "can't tell" | 24 of 42 = 57.1% (42.2 to 70.9) | 7 of 18 = 38.9% (20.3 to 61.4) | 1 of 18 = 5.6% (1.0 to 25.8) |
| Wrong pill never read | 1 of 42 = 2.4% (0.4 to 12.3) | 0 of 18 (0 to 17.6) | 0 of 18 (0 to 17.6) |
| Look-alike wrong pill ringed red | 7 of 21 = 33.3% (17.2 to 54.6) | 6 of 9 = 66.7% (35.4 to 87.9) | 8 of 9 = 88.9% (56.5 to 98.0) |
| Different-looking wrong pill ringed red | 10 of 21 = 47.6% (28.3 to 67.6) | 5 of 9 = 55.6% (26.7 to 81.1) | 9 of 9 = 100% (70.1 to 100) |
| Right pills falsely ringed red | 22 of 588 = 3.7% (2.0 to 5.9) | 4 of 252 = 1.6% (0 to 3.6) | 14 of 252 = 5.6% (0.4 to 11.8) |
| Right pills "can't tell" | 429 of 588 = 73.0% (65.9 to 79.5) | 149 of 252 = 59.1% (47.4 to 70.5) | 65 of 252 = 25.8% (16.5 to 35.7) |
| Right pills called fine | 137 of 588 = 23.3% (16.6 to 30.4) | 99 of 252 = 39.3% (27.6 to 51.2) | 173 of 252 = 68.7% (59.0 to 78.0) |
| Clean pours with a false red mark | 4 of 28 = 14.3% (5.7 to 31.5) | 1 of 12 = 8.3% (1.5 to 35.4) | 2 of 12 = 16.7% (4.7 to 44.8) |
| Pours with the right pill count | 67 of 70 = 95.7% (88.1 to 98.5) | 30 of 30 (88.6 to 100) | 30 of 30 (88.6 to 100) |
| Seconds per pour, middle / 95% | 15.7 / 30.9 (58 pours) | 11.2 / 32.0 (20 pours) | 6.4 / 10.1 |
| Cost per pour, middle / 95% | $0.075 / $0.102 | $0.101 / $0.180 | $0.018 / $0.022 |

In 6 pours plain AI rang the wrong pill and the new app did not. It never happened the other way round.
The new app has fewer false red marks in the table, but the ranges overlap, so that is not a proven difference.

## The second look I planned before the run

The app also has a softer mark, "Looks different". In the main table it counts as "can't tell".

| Marked red *or* "Looks different" | Old Second Look, *other pours* | New Second Look |
|---|---|---|
| Wrong pill | 38 of 42 = 90.5% (77.9 to 96.2) | **18 of 18** (82.4 to 100) |
| Right pills | 37 of 588 = 6.3% (3.9 to 9.0) | 9 of 252 = 3.6% (0.8 to 7.1) |
| Clean pours with any such mark | 8 of 28 = 28.6% | 2 of 12 = 16.7% (4.7 to 44.8) |

So the new app put some mark on every wrong pill. "Looks different" is not "this is the wrong pill", so it does not change who won.

## Three pours it got wrong, and why

1. **p072, a blank face.** The label is metformin and the wrong pill is a white spironolactone tablet, lying with its blank side up.
   There is no print to read, so the app said "Looks different" and would not say "doesn't match". Plain AI marked it.
   ([photo](examples/p072.jpg))
2. **p099, a blank face with a score line.** The label is diltiazem and the wrong pill is a yellow bethanechol tablet. Same story: no print on the
   side that shows. Plain AI marked it. ([photo](examples/p099.jpg))
3. **p077, a false alarm on a right pill.** No wrong pill here. A lamotrigine tablet stamped "688" lies upside down. The app read "889" and
   ringed it red. ([photo](examples/p077.jpg))

**All 7 wrong pills it missed show a face with no print.** The app only says "doesn't match" when it can read a print that
isn't in the FDA record. Plain AI marked 6 of those 7 with no print to go on.

The other false reds: p093, one tablet stamped "094" read upside down as "460", and p080, two tablets read as "75" where the
FDA record splits the print into "7;5".

## Limits

- **18 wrong pills is a small number.** The ranges are wide.
- **Made pours, not a real towel.** Pills were cut out of NIH photos and placed on a drawn dark towel. No hands, no blur, no touching pills, no
  patient, no real pharmacy error.
- **Copies.** The right pills in one pour are copies of one or two photos, so the odd one stands out more than in real life.
- One wrong pill per pour. One try each: I did not measure how much answers change from run to run.
- The label was typed in, so reading the label is not in the app's time, cost or errors.
- My network dropped during the app's run. 10 of the 30 app pours were picked up again, as the rules allow. Readings already paid for were
  reused, and those pours' times are left out.
- The new pours come from the same builder and the same photo set as the old ones. They are new pills, not a new kind of photo.
- This is not medical advice and not proof that either one is safe.

## Next idea, not tested

Two of the four false reds are numbers read upside down. The app could check if a print matches the FDA record when turned
around before it says "doesn't match". I changed nothing after the freeze, so this needs new pours.

## Rebuild every number for $0

```
npx tsx scripts/pour-test/6-score.mts research/pour/key.json research/pour-2/answers p071-p100 research/pour-2/score.json
```

It reads the saved answers in `answers/`, uses no AI and no network, and writes `score.json`.

AUDITLINE

## Spend

$9.04 settled: $4.95 for tuning on old pours and $4.09 for this run. 29 dropped requests never reported a cost. If each was
billed like the dearest finished one, the total is $9.75. The cap was $10.
