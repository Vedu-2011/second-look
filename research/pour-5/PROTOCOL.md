# Pour test 5: does closing five safety gaps cost us anything?

Written and committed before either AI saw these pours. Pour test 4 passed (0 of 18 wrong pills called fine, 11 of 18 ringed red, 6 of 252 right pills
falsely red). After it, a break-in round on my own computer found five ways a wrong pill could still end up looking fine. All five are now closed in `src/`.
Every change can only move an answer toward red or "can't tell". The saved answers of test 4 give the same 0, 11 and 6 with the new code. This
test asks the same of pills the code has never met.

## Bar (same shares as tests 3 and 4, not lowered)

20 pours, 12 wrong pills, 168 right ones. **READY YES only if all three are true:**

- wrong pills called fine: **0 of 12**
- wrong pills ringed red: **at least 6 of 12** (test 4 asked 8 of 18, which is 5.3 of 12, rounded up)
- right pills falsely red: **at most 6 of 168** (9 of 252)

Only the red answer "Doesn't match" counts as red. A change to `src/` after this run means it doesn't count.

## Pours

- **p161 to p180**: 6 hold a look-alike wrong pill, 6 a different-looking one, 8 are clean. 20 instead of 30, because so few unused products are left:
  asking for 30 stopped with "Not enough products".
- **Pills.** 32 products that no earlier pour used (p001 to p160), and none of their photos either. Picked by `scripts/pour-test/20-pick-fresh-5.mts`, seed
  20261228, same rules as test 4. 5 of the medicines were also in an earlier pour, from another maker, so the pill itself is new.
- **Cutting and building.** Same code as before, building seed 20261228. 3 of the 64 cutouts were wrong (a shadow kept, or part of the
  pill's side lost), seen by eye on a sheet of all 64, and were cut again from hand-drawn boxes (`hand-boxes.json`). I did not look up which pour or
  role they had. Then I looked at 6 of the 20 finished pours and found no cutout mistakes.
- SHA-256 of `key.json`: `495d4aa45c3029165ea091ed6f2921ddcbbcffb398548d3c745896b5144cfb35`. Every photo's SHA-256 is in `pours-sha256.txt`.

## Two columns, same model (`claude-sonnet-5-5`), same typed label

1. **Second Look**: `src/` at git tree `1e26ce2014cdecbff59ed97fb01c9bed86933336`, run by `scripts/pour-test/4-run-app.mts`.
2. **Plain AI**: one question, word for word the one of tests 1 to 4 (`plain-prompt.ts`, SHA-256 `54472303a4a873481c1456e1f538a1c7393eaff5767f516a54e20a92831938cc`).

**Caching, in this test only**, as in test 4: same words, model and settings.

**One run** per column, `scripts/pour-test/20-pour-5-run.sh`. A saved answer is never asked again. A dropped connection, a rate limit or an account problem is not an
answer: that pour is picked up again. Every other answer counts, bad ones too.

**Money.** At most $4.20 for the app and $0.70 for plain AI, dropped requests counted as if billed. If money runs out, it is READY NO.

**Scoring.** The first test's code, not changed: `score-lib.ts`, SHA-256 `62b898223dd02969da398dd25ed8c4b19346996db88386addef96541e3f0ca9b`.
Safety row first: wrong pill called fine. If plain AI rings more of the 12, the result says so. 12 wrong pills is a small number: even 0 of 12 called
fine still fits a true rate as high as about 24%.
