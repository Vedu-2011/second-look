# Pour test 2: rules written before the scored run

Written and committed on Dec 25, 2026, before any of these pours was shown to either AI. The first test (`research/pour`)
found that plain AI ringed the wrong pill in 40 of 42 pours and Second Look in 17 of 42. I changed pour mode, using only pours
p001 to p070. This test asks if the change holds on pours it has never seen.

## Pours

- **p071 to p100**: 30 pours built together with the first test's pours, by the same code and seed, from products used in no other
  pour. The first test never read them. They hold 9 look-alike wrong pills, 9 different-looking ones and 12 clean pours.
  I looked only at those three counts before the freeze, not at the medicines, places or photos.
- That is 18 wrong pills, over the 15 I needed, so I built no new pours.
- SHA-256 of `research/pour/key.json`: `53ad6e9060b66cbae9f420df1a734c4cfa63a517aada874066afbfcfdf0510df`. Every photo's SHA-256 is
  in `pours-sha256.txt`, and matches the key.

## The two columns

Same model for both: `claude-sonnet-5-5`. Same typed label: medicine name, strength and NDC.

1. **New Second Look**: the code in `src/` at this commit (git tree `9f5fa595dda670f62a8e2504a0d9cf8e75d7e091`), run by `scripts/pour-test/4-run-app.mts`.
2. **Plain AI**: the same one question as the first test, word for word (`plain-prompt.ts`, SHA-256
   `54472303a4a873481c1456e1f538a1c7393eaff5767f516a54e20a92831938cc`).

The old Second Look is **not** run on these pours. Its numbers in the result come from p001 to p070, so they are from other pours.

## One run

- One scored run per column, in the order p071 to p080, p081 to p090, p091 to p100. Four app pours at a time.
- The first test's rules hold: a saved answer is never asked again. A dropped connection, a rate limit or an account problem is not
  an answer, so that pour is picked up again, readings already paid for are reused and its time is left out. Every other
  answer counts, bad ones too.
- The spending limit for the whole job is $10. $4.95 went on tuning. If money runs out, both columns use the first 10 or 20 pours that both finished.
- After this commit nothing is tuned: no code, prompt, rule or threshold.

## Scoring

The first test's rules and code, not changed: `score-lib.ts` (SHA-256 `62b898223dd02969da398dd25ed8c4b19346996db88386addef96541e3f0ca9b`)
and the "Scoring" part of `research/pour/PROTOCOL.md`. "Looks different" still counts as "can't tell".

- **Main row:** wrong pill ringed red. New Second Look beats plain AI only if it rings more of the 18.
- **Safety row:** wrong pill called fine. One or more means the change is not ready for release.
- **Second rows:** right pills falsely red, right pills "can't tell", clean pours with a false alarm, seconds and cost.
- **Also reported, planned this time:** how many wrong pills got red *or* "Looks different", and how many right pills did.

18 wrong pills is a small number. The 95% ranges will be wide, and a gap of two or three pills will prove nothing.
