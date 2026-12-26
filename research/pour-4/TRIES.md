# Every try on the old photos (p001 to p130)

Practice only. These are the photos the rule was made from, so these numbers say nothing about new photos.
Free: the app's saved readings and plain AI's saved answers are run through the real check again by
`scripts/pour-test/18-replay-flags.mts`. Plain AI's saved answer stands in for the app's new question, which has the same words.
A reading that was never saved counts as a failed read (7, 16 and 9 of them).

| Try | What | Pours | Wrong pill called fine | Wrong pills red | Right pills falsely red | Cost |
|---|---|---|---|---|---|---|
| 0 | the app as test 3 left it, no flag | p001 to p070 | 0 of 42 | 23 of 42 | 0 of 588 | $0 |
| 0 | same | p071 to p100 | 0 of 18 | 10 of 18 | 1 of 252 | $0 |
| 0 | same | p101 to p130 | 0 of 18 | 5 of 18 | 9 of 252 | $0 |
| 1 | rule version 1 | p001 to p070 | 0 of 42 | 35 of 42 | 0 of 588 | $0 |
| 1 | same | p071 to p100 | 0 of 18 | 16 of 18 | 0 of 252 | $0 |
| 1 | same | p101 to p130 | 0 of 18 | 13 of 18 | 1 of 252 | $0 |

Plain AI on the same pours: 40 of 42, 17 of 18 and 18 of 18 wrong pills red, and 36 of 588, 14 of 252 and 0 of 252 right pills falsely red.

Version 1 was kept as written. I made no second try: every line was past the bar, and more changes would only fit these photos better.

## The new question asked for real, on ten old pours

| Try | What | Pours | Wrong pill called fine | Wrong pills red | Right pills falsely red | Cost |
|---|---|---|---|---|---|---|
| 2 | version 1, saved readings, the new question asked live | p101 to p110 | 0 of 6 | 5 of 6 | 1 of 84 | $0.23 |

This was to see that the new question works in the app's own path, not to change the rule. Every pill came out the same as in try 1. Nothing was changed after it.

## The one scored run, on photos never used before

| Try | What | Pours | Wrong pill called fine | Wrong pills red | Right pills falsely red | Cost |
|---|---|---|---|---|---|---|
| Final | version 1, frozen in `c03fefa` | p131 to p160 | 0 of 18 | 11 of 18 | 6 of 252 | $3.74 with plain AI, 4 dropped requests counted |

Plain AI on the same pours: 18 of 18 wrong pills red, 0 fine, 20 of 252 right pills falsely red. See [RESULT.md](RESULT.md).
