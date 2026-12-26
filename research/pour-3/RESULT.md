# Pour test 3: the safer Second Look on 30 pours it had never seen

**Plain AI won clearly.** On 18 new pours with one wrong pill among nine, plain AI marked the wrong pill in all 18.
Second Look ringed it red in 5. **Safety: neither one called a wrong pill fine** (0 of 18 each, which still allows up to 17.6%).
Run once, Dec 25, 2026.

**RELEASE NO.** I set three rules before the run, and one failed:

| Rule | Needed | Got | |
|---|---|---|---|
| Wrong pill called fine | 0 | 0 of 18 | pass |
| Wrong pill ringed red | above 40.5% (8 or more) | 5 of 18 = 27.8% | **fail** |
| Right pills falsely red | 3.7% or less (9 or fewer) | 9 of 252 = 3.6% | pass, with nothing to spare |

So the safer reader stays out of the app. The rules, the code and every photo's hash were committed before the run (`97ceb03`, see
[PROTOCOL.md](PROTOCOL.md)). There was no second try.

## Side by side

Only the last two columns saw the same photos. The first two come from **other pours**, so compare them with care.

| 9 pills in each pour (95% range) | Old app, *p001 to p070* (70) | Pour-2 app, *p071 to p100* (30) | **Safer app, p101 to p130** (30) | **Plain AI, same 30** |
|---|---|---|---|---|
| **Wrong pill ringed red** | 17 of 42 = 40.5% (27.0 to 55.5) | 11 of 18 = 61.1% (38.6 to 79.7) | **5 of 18 = 27.8%** (12.5 to 50.9) | **18 of 18 = 100%** (82.4 to 100) |
| Wrong pill called fine | 0 of 42 (0 to 8.4) | 0 of 18 (0 to 17.6) | 0 of 18 (0 to 17.6) | 0 of 18 (0 to 17.6) |
| Wrong pill "can't tell" | 24 of 42 = 57.1% (42.2 to 70.9) | 7 of 18 = 38.9% (20.3 to 61.4) | 12 of 18 = 66.7% (43.7 to 83.7) | 0 of 18 (0 to 17.6) |
| Wrong pill never read | 1 of 42 = 2.4% (0.4 to 12.3) | 0 of 18 (0 to 17.6) | 1 of 18 = 5.6% (1.0 to 25.8) | 0 of 18 (0 to 17.6) |
| Look-alike wrong pill ringed red | 7 of 21 = 33.3% (17.2 to 54.6) | 6 of 9 = 66.7% (35.4 to 87.9) | 3 of 9 = 33.3% (12.1 to 64.6) | 9 of 9 (70.1 to 100) |
| Different-looking wrong pill ringed red | 10 of 21 = 47.6% (28.3 to 67.6) | 5 of 9 = 55.6% (26.7 to 81.1) | 2 of 9 = 22.2% (6.3 to 54.7) | 9 of 9 (70.1 to 100) |
| Right pills falsely ringed red | 22 of 588 = 3.7% (2.0 to 5.9) | 4 of 252 = 1.6% (0 to 3.6) | 9 of 252 = 3.6% (0.8 to 7.1) | 0 of 252 (0 to 11.4) |
| Right pills "can't tell" | 429 of 588 = 73.0% (65.9 to 79.5) | 149 of 252 = 59.1% (47.4 to 70.5) | 166 of 252 = 65.9% (53.4 to 77.7) | 94 of 252 = 37.3% (27.1 to 47.8) |
| Right pills called fine | 137 of 588 = 23.3% (16.6 to 30.4) | 99 of 252 = 39.3% (27.6 to 51.2) | 77 of 252 = 30.6% (18.5 to 43.7) | 158 of 252 = 62.7% (52.2 to 72.9) |
| Clean pours with a false red mark | 4 of 28 = 14.3% (5.7 to 31.5) | 1 of 12 = 8.3% (1.5 to 35.4) | 4 of 12 = 33.3% (13.8 to 60.9) | 0 of 12 (0 to 24.2) |
| Pours with the right pill count | 67 of 70 = 95.7% (88.1 to 98.5) | 30 of 30 (88.6 to 100) | 29 of 30 = 96.7% (83.3 to 99.4) | 30 of 30 (88.6 to 100) |
| Seconds per pour, middle / 95% | 15.7 / 30.9 | 11.2 / 32.0 | 12.4 / 32.7 (24 pours) | 6.2 / 7.5 |
| Cost per pour, middle / 95% | $0.075 / $0.102 | $0.101 / $0.180 | $0.105 / $0.210 | $0.018 / $0.019 |

Every wrong pill Second Look ringed, plain AI marked too. It never happened the other way round.
The safer app's cost is what it would be without the cache, as on the live site. With the cache this test paid $0.077 / $0.166.

The three app columns' ranges for the main row overlap. So this test does not prove the safer app finds fewer wrong pills than the
older ones. It does show it has not earned a release.

## The second look I planned before the run

The app also has a softer mark, "Looks different". In the main table it counts as "can't tell".

| Marked red *or* "Looks different" | Old app, *other pours* | Pour-2 app, *other pours* | Safer app |
|---|---|---|---|
| Wrong pill | 38 of 42 = 90.5% (77.9 to 96.2) | 18 of 18 (82.4 to 100) | **16 of 18 = 88.9%** (67.2 to 96.9) |
| Right pills | 37 of 588 = 6.3% (3.9 to 9.0) | 9 of 252 = 3.6% (0.8 to 7.1) | 11 of 252 = 4.4% (1.2 to 8.3) |
| Clean pours with any such mark | 8 of 28 = 28.6% | 2 of 12 = 16.7% (4.7 to 44.8) | 4 of 12 = 33.3% (13.8 to 60.9) |

"Looks different" is not "this is the wrong pill", so it does not change who won or the release rule. It is also probably too
good for real life: the right pills in a made pour are copies of one or two photos, so the odd one stands out.

## The 13 wrong pills it did not ring

- **7 lay with a blank side up** (p104, p107, p114, p116, p120, p121, p123). Some have a score line, none has print. The app only says
  "doesn't match" when it can read a print that is not in the FDA record.
- **6 showed some print, but the app was not sure of it** (p102, p105, p118, p124, p127, p130). It read "MSD" as "GS4" and "TARO" as
  "TA90", with low confidence. On p124 it saw only "G", which is on many pills.
- **One of the 7 was never read as a pill.** In p116 a dark brown tablet lies on the dark towel. The app read 8 pills, all 8 right, and
  took the brown one for a spot where pills touch. Its answer for the whole pour was "can't tell", not "matches". But it never said
  that a ninth, different pill lies there. ([photo](examples/p116.jpg))

11 of the 13 got "Looks different". p107 got a plain "can't tell", and p116 got only the touching-pills mark.

## The 9 right pills it falsely ringed

| Pour | Read | FDA record | What went wrong |
|---|---|---|---|
| p110, 3 pills | AX 5307 | Apotex;5307 | the maker's logo looks like "AX" ([photo](examples/p110.jpg)) |
| p119, 2 pills | figure logo 4 | 4 | the app described a picture in words, and the words counted as print |
| p126, 2 pills | BNP 7600 BNP 7600 | BNP7600 | the same print twice, once on each half |
| p129, 1 pill | RX632 RX632 | RX632 | the same print twice |
| p108, 1 pill | TAYLAN G1 | MYLAN;G1 | misread letters |

8 of the 9 are the right print, written another way than the FDA record writes it. Code could fix that without AI. I did not fix it
here, because nothing may change after the freeze. It would also need new pours to prove it.

## Limits

- **18 wrong pills is a small number.** The ranges are wide.
- **Made pours, not a real towel.** Pills were cut out of NIH photos and placed on a drawn dark towel. No hands, no blur, no touching pills, no
  patient, no real pharmacy error.
- One wrong pill per pour. One try each: I did not measure how much answers change from run to run.
- The label was typed in, so reading the label is not in the app's time, cost or errors.
- **Practice numbers did not carry over, again.** On the 100 older pours, which I had seen while building, the same code rings 33 of 60 wrong
  pills (55%) and falsely rings 1 of 840 right pills. That was replayed from saved readings ([known.json](known.json)). On new pours it was 5 of 18 and 9 of 252.
- My network dropped during the app's run. 6 pours were picked up again, as the rules allow. Readings already paid for were reused, and
  those pours' times are left out.
- Four finished pours lost some readings (p103, p104, p108, p128), because the AI's answer was broken or a second read failed. The app went on
  without them. I scored those pours as they came out.
- 7 of the 96 cutouts were recut by hand before the freeze (see the protocol).
- The new pours come from the same builder and the same photo set as the old ones. Four medicines were in an earlier pour from another maker.
- This is not medical advice and not proof that either one is safe.

## Rebuild every number for $0

```
npx tsx scripts/pour-test/6-score.mts research/pour-3/key.json research/pour-3/answers 1-30 research/pour-3/score.json
```

It reads the saved answers in `answers/`, uses no AI and no network, and writes `score.json`. In that file, the "red or Looks different" count
sits under `after`, a label left from the first test. This time it was planned.

## Recounted by someone who did not write the code

A fresh AI reviewer wrote its own scorer ([audit/second-scorer.py](audit/second-scorer.py)) and ran it before opening mine. All 540 per-pill
results and every count in the "Safer app" and "Plain AI" columns came out the same. Ranges for the right-pill rows differ by up to 0.7 points,
because its random draws are different. It also checked that all 30 photos, the rules and the code match the freeze commit. Run it with
`python3 -I research/pour-3/audit/second-scorer.py`. It did not recount the two older columns.

It found three things worth saying. None changes the answer:

- **p108 probably should have been picked up again.** One second reading there seems to have been lost to a dropped connection, but the run saw
  only "one read" and saved the pour. False reds are exactly at the limit of 9, so one more would have failed that rule too.
- **On p124 one reading was tried three times, not two**, because the run stopped after the first try and started that pill over. No pill in
  p124 ended red or fine. Its list of lost readings starts empty again after the restart.
- **The cost inside each pour in `score.json` is too low** ($2.36 in all). It leaves out the cached part and tries paid before a restart. Every
  cost on this page comes from the spend logs, which are complete.

## Spend

$3.32 settled: $2.78 for the app and $0.54 for plain AI. 14 dropped requests never reported a cost. If each was billed like the dearest
finished one in its log, the total is $3.66, under the $7 cap.
