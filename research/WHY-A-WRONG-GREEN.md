# Why a wrong pill could ever be called fine

Dec 26, 2026. Written before changing the rule. It is about the design, not about one bug. The part "What the break-in rounds added" was
written on Dec 27, after the change.

## The short answer

Until now "matches" was what was left over. The code read a pill, looked for a reason to say no, and when it found none it
said "matches". So every reason we had not thought of, and every answer that was missing, broken or odd, ended on the green side.
Each round of break-in tests found new reasons, and each fix added one more "but not when…". That list has no end.

## Every path to a green answer (before the change)

| # | Path | What it could leave out |
|---|---|---|
| 1 | The engine: the print read is on the label's FDA record | Color or shape that nobody was sure of was skipped, not required |
| 2 | Two or three looks "settle" one print | The look that lost the vote |
| 3 | Neighbours: a half-sure print is raised because two pills beside it read the same | It rests on other pills |
| 4 | "Looks the same as the confirmed ones" | The pill's own print was never read at all |
| 5 | A pile of touching pills: "the pills we read match" | A pill under another one |
| 6 | The look at the whole photo, or the AI's yes/no answer, failed or left a pill out | The check went on without it |
| 7 | One wrong letter let go, or a poor look dropped | A print that differs by one letter can be another medicine |
| 8 | A later photo closes what an earlier photo left open | The odd pill may have been turned over, moved or taken away |
| 9 | Only one pill in the photo: two views are joined, and the less sure number counts | A sure "no" from the first view could turn into "not sure", then into yes |

Paths 1 to 7 share one fault: silence counts as "yes". Paths 8 and 9 share another: what was seen once can be forgotten.

## The rule turned around

One function now hands out green, at the very end, and nothing else can. It does not look for a reason to say no. It looks for proof,
and proof is a fixed, short list. For a pill:

1. A close-up of this pill came back whole and in the right form, and it shows one pill.
2. The print read is on the FDA record we matched, exactly, and it is all of the print on that record. A part is not enough, also not a long number.
3. Color and shape were both seen, and both fit that record.
4. The look at the whole photo has an entry for this pill, and nothing in it speaks against the record.
5. The AI's yes/no answer for this pill is "matches", and any print it wrote down is on the record too.
6. No look at this pill, however unsure, read a print that is not on the record.

For the bottle: every pill has that proof; the number of pills found, seen and answered for is the same; nothing touches, is cut off or
is left over; the label is clear; and no earlier photo left anything open.

One missing item gives "can't tell". It does not matter why it is missing. So a kind of broken answer nobody has thought of also gives
"can't tell". Reasons to say no still matter, for red and for the words on the screen, but they are no longer what keeps a pill from being green.

And nothing is forgotten: a red stays red for that check, in every later photo. If any look spoke against the label, later photos
can't make that bottle green. That lasts until the person says it is another bottle ("Check a different bottle").

"Looks the same as the others" and "the pile looks right" are no longer green answers.

## What the break-in rounds added

The gate at the end settled the first question: a missing item can't be green. The later rounds mostly found something else, that **a "no"
was heard and then lost** on its way to the gate. So a second rule joined the first: **every answer that was heard counts, for as long as it is the same bottle.**

What that means in the code:

- **Broken answers.** An answer the code can't take in (an unknown shape, an extra remark, a cut-off text) is held as a doubt, also when the
  second try comes back clean. Only a field that is simply missing is asked again without a mark.
- **Doubt is never proof.** A pill that was doubted once can't be used as proof later, and a look from an earlier photo that doesn't fit the version of the pill a later
  photo proves holds the bottle.
- **Lost answers.** The server writes down what each photo showed before it answers. If the answer never reaches the phone, the next photo in that check still
  knows. The check also runs to its end when the phone is gone, and a reading that never got its answer is judged by the next photo in that check. A check
  that started and never finished counts as open, not as nothing. If the same photo is sent twice, neither copy is called fine
  while the other is still being read. If one of them never came to an end, the check stays open, also when the photo is read again.
- **Both screens, and after a reload.** One pill and a poured pile are the same bottle. The page gives the bottle a random number, and every check leaves its note under it: a red, a doubt, or only
  what the pill looked like. So a red or a doubt on one screen holds the other, also after "Start over", after the page was opened again, and while a check from before is still
  running. If the notes can't be read, nothing is called fine. The number is in the page address, and this browser keeps a record of each bottle number for a day, with the link to a red answer, so a new tab or
  a saved result page doesn't lose it. "Check a different bottle" takes it out of both.
- **Saved and shared pages.** A saved result page never says the pills are fine, whatever the check said that day. It shows the date, what was read, and that a new check is needed. If another
  check of the same bottle came out red or without a clear answer, the page says that instead, each time it is opened. It also hands the bottle's number to the browser that opens it, so a doubt goes along to a second phone.
  Two people who check the same bottle on two phones start with two numbers. The browser keeps a separate record for each number, so opening a saved page adds its number and never pushes out what this browser already knew. The next check sends all of them, the server
  writes down that they are the same bottle, and the strictest note under any of them counts, on both saved pages too. Until one of the two opens the other's page and checks again, one check doesn't know about the other.
- **What that costs with the right pills.** Opening a saved page about another bottle joins the two, and so does a new tab when several bottles were checked that day. The other bottle's open question then holds yours too, until "Check a different bottle" is pressed.
  With more than eight other numbers joined, the answer is always "can't tell".
- **A try nobody heard the end of.** The page numbers its tries, and the browser's note about the bottle keeps the numbers that never brought an answer, so a reload doesn't lose them. If an earlier one never brought an answer and left no note either (the storage was away the whole time), the next answer says so and isn't
  fine. A phone that lost its connection while sending can land here too, with the right pill. That is the safe side.
- **Starting over with fewer pills.** A pill nobody could read still counts after "Start over": the new photo has to show at least as many pills before it can be fine.
- **Typed pills too.** What somebody types on "Type what's on your pill" leaves a note like a photo does, and is held by what the photos showed.
- **Without a print, too.** In "Check one pill", another medicine's name, or a color or shape that no version of the label's medicine has, now leaves a doubt. It did so in a pour already.
- **The label.** Photos checked against different labels are never added up. If two label photos disagree, or an amount or a name is only partly
  read, the person is asked.
- **Half a print.** In a pour, one photo has to prove each pill by itself, with the whole print. A pill that shows only "104" of "H;104" was
  green once, until a tester put another pill with "104" on it in its place. So most pills with print on both sides can't be proven in a pour, and are sent to "Check one pill". Two photos that each show half of a print are never added up to green,
  because a pill that was turned over looks the same as one that changed places with another. They can still add up to red. If a pill can only
  be proven side by side, the app sends the person to "Check one pill".
- **Pills nobody numbered.** Another print or another medicine's name anywhere in the photo holds the bottle, also when it lies on no numbered pill.
- **Other spellings.** The same print written another way (sides swapped, joined, "2½" for "2 1 2") still counts as the label's own, but only when every
  character of the FDA record is there.

One thing I left open on purpose: a pill that was only "can't tell" because its blank side was up can still be cleared by a later photo that proves every pill.
Without that nobody could ever finish a check.

To look for paths nobody thought of, a test makes up thousands of checks with random answers, good and broken, in random order, and
fails if a wrong pill ever comes out fine (`src/lib/bottle/many-answers.test.ts`).

## Other designs I looked at

- **Keep adding rules.** Three rounds showed this doesn't settle down.
- **Let the AI's "matches" decide.** Then one confident wrong answer is enough. Here it is needed, but it is never enough.
- **Never say green.** Safe, but then the check only ever says "no" or "don't know", and people would stop using it.

## What it costs, and what it can't do

More right pills get "can't tell". The counts are in `research/pour-5/RESULT.md`. That was before a doubt held the whole bottle on both screens. One badly
read color now means "can't tell" until the person starts with a different bottle. How often that happens to right pills is not measured (`research/POUR-6-PLAN.md`).

It can't catch a wrong pill when every look makes the same mistake and reads the label's own print, color and shape on it. That is a
reading error, not a rule error, and only a test on new photos can say how often it happens. It also can't know about a pill that is not in the photo.
