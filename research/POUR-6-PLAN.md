# Pour test 6: the plan

Written December 27, 2026. **Nothing has been run or paid for.** No pill photo was opened or downloaded for this plan.

## The short answer

- **Can public photos give a fresh score? Yes, the same kind as pour tests 1 to 5:** pours put together from cutouts of public pill photos, this time of
  135 products that none of our tests has seen.
- **Can they give a real second photo, of the same pills turned over? No.** The library has photos of both faces of a *product*. Nothing in its
  documentation says that two photos show the same single pill, and there is no photo of a poured pile that was turned over.
- So the second photo in this test is **built** too: the same pour, with every pill showing its product's other face. That tests the rule for two photos.
  It does not test a real hand turning real pills.
- Nobody is asked to handle or photograph medicines. So **how the app does on a real pour that was photographed, turned over and photographed again stays
  NOT MEASURED.** The app, the README and the write-up have to say so.

## The photos

National Library of Medicine, Computational Photography Project for Pill Identification (C3PI), the "C3PI_Test" photos. The same library as before.

| What I looked up | What it says | Where |
|---|---|---|
| License | Open Database License (ODbL), access level "public" | [data.gov record](https://catalog.data.gov/dataset/computational-photography-project-for-pill-identification-c3pi-82201) |
| Use | "Images and metadata are for research and development purposes only." | same record |
| Size and age | over 133,000 photos in consumer quality, 2.6 TB; the project ended in 2018 and gets no new photos | [README](https://data.lhncbc.nlm.nih.gov/public/Pills/README) |
| What a "C3PI_Test" photo is | "This is a test image. Background and lighting can vary from image to image." | README files of the library |
| Same pill, both sides? | not stated anywhere I looked | README files, data.gov record, [ePillID](https://github.com/usuyama/ePillID-benchmark) |

ePillID is a smaller set made from the same library ("released for research purposes only"), so it adds no new photos. I couldn't open the text of its paper,
so I can't say whether the paper says more about sides.

"Research and development purposes only" fits a test like this. It is not a reason to put these photos in the app itself.

## The products

Picked by `scripts/pour-test/21-pick-fresh-6.mts` (seed 20270101) from files that were already here: the FDA records saved for the earlier tests and the library's own list
of files. 135 products fit. The rules:

- not in pour tests 1 to 5, not in their practice pours, and not in the two single-pill tests;
- no product with the same medicine and the same print as one of those;
- one clear FDA record: print, color, shape and a size that makes sense (5 to 23 mm, a capsule at least 10 mm);
- "C3PI_Test" photos in the library.

12 pours of 9 pills: 4 with a look-alike wrong pill, 4 with a different-looking one, 4 clean. That uses 20 products. 40 spares, the list of photo files for each and
the FDA record numbers are in `research/pour-6/products.json`.

| Pour | Kind | Role | NDC | Medicine | Print in the FDA record | Look | Maker |
|---|---|---|---|---|---|---|---|
| p181 | alike | label | 00054001121 | Flecainide acetate 100 mg | 54070 | WHITE round 8 mm | Hikma Pharmaceuticals USA Inc. |
| p181 | alike | wrong | 68462016301 | Carvedilol 6.25 mg | G;41 | WHITE round 6 mm | Glenmark Pharmaceuticals Inc., USA |
| p182 | different | label | 00378320501 | Prazosin 5 mg | MYLAN;3205 | BLUE(light blue opaque),BROWN(light brown opaque) capsule 21 mm | Mylan Pharmaceuticals Inc. |
| p182 | different | wrong | 64679092201 | Cefuroxime 500 mg | W;922 | WHITE(white) capsule 20 mm | Wockhardt USA, LLC |
| p183 | none | label | 00093094801 | Diclofenac potassium 50 mg | 93;948 | orange round 9 mm | Teva Pharmaceuticals USA, Inc. |
| p184 | none | label | 55111039830 | Lansoprazole 15 mg | RDY;LAN | pink,green capsule 16 mm | Dr.Reddy's Laboratories Ltd. |
| p185 | different | label | 55111034430 | Citalopram 40 mg | RDY;344 | WHITE round 10 mm | Dr. Reddy's Laboratories Limited |
| p185 | different | wrong | 00093065701 | Calcitriol 0.00025 mg | 93;657 | RED(red-brown),YELLOW(yellow-brown) oval 10 mm | Teva Pharmaceuticals USA, Inc. |
| p186 | alike | label | 68180048001 | Simvastatin 40 mg | LL;C04 | RED oval 14 mm | Lupin Pharmaceuticals, Inc. |
| p186 | alike | wrong | 00054010829 | Ramipril 5 mg | 54;145 | RED capsule 12 mm | Hikma Pharmaceuticals USA Inc. |
| p187 | alike | label | 68382022406 | Bicalutamide 50 mg | ZE;57 | WHITE(WHITE TO OFF- WHITE) round 6 mm | Zydus Pharmaceuticals (USA) Inc. |
| p187 | alike | wrong | 00603533521 | Prednisone 1 mg | 5084;V | white round 6 mm | Par Health USA, LLC |
| p188 | different | label | 50458059360 | Risperidone 2 mg | R2;PATR | ORANGE oval 12 mm | Janssen Pharmaceuticals, Inc. |
| p188 | different | wrong | 00591079510 | Dicyclomine hydrochloride 20 mg | WATSON;795 | blue round 7 mm | Actavis Pharma, Inc. |
| p189 | alike | label | 00093001701 | Moexipril hydrochloride 7.5 mg | 17 | pink oval 8 mm | Teva Pharmaceuticals USA, Inc. |
| p189 | alike | wrong | 00093515001 | Moexipril hydrochloride 15 mg | 5150;93 | pink oval 10 mm | Teva Pharmaceuticals USA, Inc. |
| p190 | different | label | 67877010505 | Benzonatate 100 mg | ASC;105 | yellow capsule 19 mm | Ascend Laboratories, LLC |
| p190 | different | wrong | 00185070405 | Bisoprolol fumarate 5 mg / hydrochlorothiazide 6.25 mg | E;704 | RED round 7 mm | Sandoz Inc |
| p191 | none | label | 00378072419 | Tizanidine 4 mg | M;724 | WHITE(white to off-white) round 10 mm | Mylan Pharmaceuticals Inc. |
| p192 | none | label | 49702020218 | Lamivudine 150 mg / zidovudine 300 mg | GXFC3 | WHITE oval 17 mm | ViiV Healthcare Company |

What is not checked yet, because it needs the network:

1. **Which camera.** Earlier tests used only products with exactly two photos from one camera (Canon PowerShot G10), one of each face. Of 416 products looked at before,
   37 did not have that. So about 1 in 11 of these will drop out, and the next spare takes the place. It is one read of the first 2 KB per photo.
2. **That the two photos show two faces.** Seen by eye on the sheet of cutouts, as before.

One limit: **all 20 medicines were also in an earlier test, from another maker.** The pill, its print and its photos are new. The medicine's name is not.

## What a person would photograph, if someone ever does it

Not asked of anyone. It is written down so it is clear what "a real turned-over photo" means. For each pour: one photo of the label; one photo from straight above of
all pills on a dark, plain surface, not touching; then each pill turned over in its place, and one more photo from the same height. The wrong pill is noted before the first photo.

## The bars, fixed now

The same shares as tests 3, 4 and 5, for 8 wrong pills and 100 right ones. **READY YES only if all are true:**

- wrong pills in a pour called fine, after the first photo **and** after the second: **0 of 8**
- wrong pills ringed red after the second photo: **at least 4 of 8** (tests 3 and 4 asked 8 of 18, which is 3.6 of 8, rounded up)
- right pills falsely red in either photo: **at most 3 of 100** (9 of 252 is 3.6 of 100, rounded down)

Reported, not a bar, because no earlier test says what it should be: how many of the 4 clean pours end fine after two photos, and how many right pills say "can't tell". The rule that
**every doubt stays for the whole bottle** makes those numbers worse, and nobody has measured by how much.

8 wrong pills is a small number. Even 0 of 8 called fine still fits a true rate as high as about 32%. With 20 pours (12 wrong, 32 products, as in test 5) it is about 24%. There are
enough products for that, so 20 pours is the better test if the money is there.

Other rules stay as in `research/pour-5/PROTOCOL.md`: one run, both columns the same model and the same typed label, a saved answer is never asked again, bad answers count, scoring code
unchanged, and the photos' SHA-256 written down before the run. Plain AI gets both photos in one question. A change to `src/` after the run means it doesn't count.

## What it costs

From test 5's own spend log, at $2 per million input tokens, $10 output, $2.50 cache writes and $0.10 cache reads:

| | Test 5, measured | 12 pours, 2 photos | 20 pours, 2 photos |
|---|---|---|---|
| App, one photo of 9 pills | $0.104 on average ($0.082 to $0.182) | | |
| App, all | $2.08 for 20 photos | 24 photos: $2.50 | 40 photos: $4.17 |
| of which cache writes | $0.03 (11,085 tokens) | $0.03 to $0.10 | $0.05 to $0.15 |
| Plain AI | $0.35 for 20 photos | $0.35 | $0.60 |
| Expected | $2.43 | **about $2.90** | **about $4.90** |
| Cap to ask for | $4.90 | **$4.50** ($3.90 app, $0.60 plain) | **$7.40** ($6.40 app, $1.00 plain) |

The second photo is counted at full price. The app may reuse some readings, so it can only be cheaper. The cap leaves room for dropped requests, which are counted as if billed (17%
in test 5), and for pours as dear as the dearest one. Checking the camera and downloading the photos costs nothing.

If the money runs out before the last pour, the result is READY NO.

## Still to do before a run ($0)

1. Read the camera of the picked products, fill the gaps with spares, download only their two photos each (about 40 to 64 files), cut them out.
2. Build the pours twice: once as they lie, once with every pill's other face up. `3-build-pours.py` makes the first; the second needs a small addition.
3. `4-run-app.mts` checks one photo per pour. The second photo has to go the way the live page sends it ("flip and snap again"), so that needs an addition as well.
4. Write `research/pour-6/PROTOCOL.md` with the SHA-256 of the key, commit it, then ask for the money.

Already there: every AI answer in a test run is now kept word for word in `answers/raw-answers/` (`scripts/pour-test/raw-answers.ts`), and the ones that failed or were asked again say
`"failed": true`. In test 5 nobody could look at them afterwards. The live app still stores no AI answer.
