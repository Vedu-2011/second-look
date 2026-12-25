# Why pour mode said "can't tell" (pours p001 to p070, saved answers, $0)

Counted by `npx tsx scripts/pour-test/7-why.mts`. The script stops at p070, so the held-back pours are not looked at.
One cause per pill. "Clear" is the app's own bar: the reader is at least 70% sure of the letters.

## The 24 wrong pills that got "can't tell"

| Cause | Pills |
|---|---|
| The reader saw no print at all | 11 |
| It saw the wrong pill's print, but was too unsure for a second read | 5 |
| It saw the wrong pill's print, and the second read did not agree | 5 |
| It saw the wrong pill's print, but no second read was left (5 per photo) | 2 |
| The print is also on the labelled medicine's record ("Pfizer" on the side showing, p059) | 1 |

One more wrong pill was never read: a shiny capsule on its own that was marked "touching" (p020).

## The 429 right pills that got "can't tell"

| Cause | Pills |
|---|---|
| The reader saw no print at all (75 of them marked face down) | 173 |
| Print seen, but too unsure for a second read | 118 |
| Second read did not agree | 56 |
| Two reads agreed, but on only part of the print | 46 |
| Print clear, but color or shape differs from the FDA record | 19 |
| No second read left | 10 |
| Print clear, still not enough | 7 |

## What this says
- Each pill is read alone, from a small crop. 118 + 10 right pills never got a second opinion.
- Plain AI sees the whole photo at once. It called most of the pills we were unsure about, and falsely marked more right pills than we did.
- A blank side cannot be confirmed by print. 173 right pills and 11 wrong ones are in that group, so no print rule can fix them.
- The rule for this fix is that red needs the pill's own print read clearly twice. The 11 wrong pills with no print seen can turn red only if the whole-photo look finds print the crop missed.
