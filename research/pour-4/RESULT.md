# Pour test 4: Second Look with the AI's own flag, on 30 pours it had never seen

**Plain AI still finds more wrong pills.** On 18 new pours with one wrong pill among nine, plain AI marked the wrong pill in all 18.
Second Look ringed it red in 11. **Neither one called a wrong pill fine** (0 of 18 each, which still allows up to 17.6%).
Second Look falsely ringed fewer right pills: 6 of 252, against 20 of 252 for plain AI. Run once, Dec 26, 2026.

**The release rules I set before the run all pass:**

| Rule | Needed | Got | |
|---|---|---|---|
| Wrong pill called fine | 0 | 0 of 18 | pass |
| Wrong pill ringed red | 8 of 18 or more | 11 of 18 = 61.1% | pass |
| Right pills falsely red | 9 of 252 or fewer | 6 of 252 = 2.4% | pass |

The rule, the code and every photo's hash were committed before the run (`c03fefa`, see [PROTOCOL.md](PROTOCOL.md)). There was no second
try. Every practice try on old photos is in [TRIES.md](TRIES.md).

## Side by side, same 30 photos

| 9 pills in each pour (95% range) | **Second Look** | **Plain AI** |
|---|---|---|
| **Wrong pill ringed red** | **11 of 18 = 61.1%** (38.6 to 79.7) | **18 of 18 = 100%** (82.4 to 100) |
| Wrong pill called fine | 0 of 18 (0 to 17.6) | 0 of 18 (0 to 17.6) |
| Wrong pill "can't tell" | 5 of 18 = 27.8% (12.5 to 50.9) | 0 of 18 (0 to 17.6) |
| Wrong pill never read | 2 of 18 = 11.1% (3.1 to 32.8) | 0 of 18 (0 to 17.6) |
| Look-alike wrong pill ringed red | 5 of 9 = 55.6% (26.7 to 81.1) | 9 of 9 (70.1 to 100) |
| Different-looking wrong pill ringed red | 6 of 9 = 66.7% (35.4 to 87.9) | 9 of 9 (70.1 to 100) |
| Right pills falsely ringed red | 6 of 252 = 2.4% (0 to 6.0) | 20 of 252 = 7.9% (1.2 to 16.5) |
| Right pills "can't tell" | 165 of 252 = 65.5% (52.6 to 77.3) | 65 of 252 = 25.8% (16.0 to 36.1) |
| Right pills called fine | 81 of 252 = 32.1% (19.9 to 45.5) | 167 of 252 = 66.3% (55.6 to 76.6) |
| Clean pours with a false red mark | 1 of 12 = 8.3% (1.5 to 35.4) | 1 of 12 = 8.3% (1.5 to 35.4) |
| Pours with the right pill count | 28 of 30 = 93.3% (78.7 to 98.2) | 30 of 30 (88.6 to 100) |
| Seconds per pour, middle / 95% | 13.9 / 35.1 (29 pours) | 6.3 / 9.3 |
| Cost per pour with nothing cached, middle / 95% | $0.124 / $0.199 | $0.018 / $0.022 |

None of the 18 pours with a wrong pill was called right as a whole. 12 came out "doesn't match", 5 a warning, 1 "can't tell".

The two false-red ranges overlap, and most of plain AI's 20 came from three pours, so this does not prove Second Look makes fewer false alarms.

## What the new rule changed

Counted after the score was known, by running the same saved readings with the flag off
(`npx tsx scripts/pour-test/18-replay-flags.mts <out dir> pour-4 noflags`, $0):

| Same 30 photos | Flag off | Flag on |
|---|---|---|
| Wrong pill called fine | 0 of 18 | 0 of 18 |
| Wrong pill ringed red | 8 of 18 | **11 of 18** |
| Right pills falsely red | 13 of 252 | **6 of 252** |

Without the flag this reader would have failed on false reds. With it, three wrong pills with no print turned red (p150, p153, p160).

Earlier tests used other photos, so compare with care: the version in test 3 ringed 5 of 18 and falsely ringed 9 of 252. The ranges overlap.

## The 7 wrong pills it did not ring

- **4 showed a print it read badly, or one that shares a piece with the right pill's record** (p138, p143, p148, p155). The record check held them at
  "looks different". On p155 it read "TEVA", which is on the right pill too.
- **1 had no print** (p151). It also got "looks different".
- **2 were never read as a pill** (p134 dark blue, p136 green and white). On a dark towel the app took part of them for a spot where pills
  touch. It never said a different pill lies there. ([p134](examples/p134.jpg), [p136](examples/p136.jpg)) Plain AI saw both.

## The 6 right pills it falsely ringed

| Pour | Read | FDA record | What went wrong |
|---|---|---|---|
| p136, 3 pills | G32 | G;32;375 | the right print, joined up; the AI's own answer was wrong here too |
| p139, 3 pills | TEVA | 10;2662 | a word that is on the pill but not in the record of that pill |

**On p136 the app got it backwards**: it ringed three right pills and missed the wrong one. The answer for the whole pour was still "doesn't match".

## Changed after the run

A break-in test of the rule, with made-up answers, found two ways a pill the AI had softened from red to "can't tell" could later look fine: in
a second photo, or by letting a blank pill beside it count as "looks the same". Both are closed. The change can only take a "matches" or a "looks
the same" away, which the rules allow. I ran the app's own saved answers through the
changed code with a $0 cap. For 27 of the 30 pours every pill and every pour came out exactly as in the run. The other three (p145, p146, p158) had
a broken answer that was never saved, so they cannot be replayed this way. With plain AI's saved flags in place of the app's, all 30 came out the
same before and after the change. The table above is the real run.

The app's softening touched 16 right pills and no wrong pill in the replays of all 160 pours. If the AI ever says "matches" about a wrong pill whose
print shares a piece with the right one, that pill is only "can't tell". It never becomes fine.

## Limits

- **18 wrong pills is a small number.** The ranges are wide. A run of 0 in 18 does not mean it can never happen.
- **Made pours, not a real towel.** Pills were cut out of NIH photos and placed on a drawn dark towel. No hands, no blur, no touching pills,
  no real pharmacy error. In life, a pill alone is harder to tell apart than one among eight copies.
- One wrong pill per pour, one try each. I did not measure how much answers change from run to run.
- The label was typed in, so reading the label is not in the time, cost or errors.
- Two thirds of right pills still get "can't tell".
- Three pours lost some readings because the AI's answer was broken (p145, p146, p158), and one was picked up again after a stop (p144, its
  time is left out). I scored them as they came out.
- 8 of the 96 cutouts were recut by hand before the freeze.
- This is not medical advice and not proof that either one is safe.

## Rebuild every number for $0

```
npx tsx scripts/pour-test/6-score.mts research/pour-4/key.json research/pour-4/answers 30 research/pour-4/score.json
python3 -I research/pour-4/audit/second-count.py
```

The second script counts the pills again without using the scorer's code. The same builder wrote it, not a second person. Every pill count
came out the same.

## Spend

The scored run: $3.65 settled ($3.11 app, $0.54 plain AI). 4 requests never reported a cost. Billed like the dearest finished one in their
log, the total is $3.74. The practice check of the new question before it cost $0.23.
