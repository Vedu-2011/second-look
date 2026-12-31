# Why a wrong pill could ever be called fine

Dec 26, 2026. Written before changing the rule. It is about the design, not about one bug. The part "What the break-in rounds added" was
written on Dec 27, after the change, and added to until Dec 31.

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
  a saved result page doesn't lose it. "Check a different bottle" takes it out of both. Of a bottle whose checks weren't fine or never brought an answer, the record then keeps only that and when, so another tab of it still hears it, also one that was asleep.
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

- **A red is written down in two places.** Every red, and everything else that isn't settled, is kept with its time in the browser's own record of that bottle, not only on the page that showed
  it. In a browser that lets a page store something, every open tab hears it at once, a reload and a new tab read it first, and opening another bottle's page or going back can't push it out.
  Each tab also keeps the numbers of its own bottle, so another tab that goes on to a new bottle doesn't take them away. A browser that refuses to store anything leaves each tab with only what it knows itself. The bottle's numbers and the link to its red answer live through a reload there, but not in a new tab; an open "can't tell" the tab forgets, and the server still knows it under the number. On the server it is told under every number
  the bottle goes by, up to 20, also when there are too many to join.
- **A pill nobody could read is not forgotten because the next one reads fine.** Until Dec 30 this was left open on purpose. Now the next answer is on hold, on both screens, for typed pills and on a second phone that knows
  the bottle. It ends when the person photographs that pill again (the button under the answer, its other side, the very same photo, or one tap on "It is this same pill"), or says that they took it out of the bottle. Then this
  answer and all later ones say so in words. A pour can stand in for an earlier pour only if it shows at least as many pills, and for several
  pours as many as all of them together, unless the person says it was the same pile each time. A photo
  of one pill stands in for one, however often it is sent, and only when exactly one pill was seen in it and held against a label. What a person says can never clear a red, a print that doesn't fit, or a check that never ended.
  Pills that touch, a pill cut off at the edge, the rest of a pile and a pile that may hide a pill count as unread too, when nobody read them. And adding other pills
  with "Check more pills from this bottle" doesn't answer for a pill of the first photo that nobody could read.
- **A pill of which only a part was read counts as unread, when others beside it were read fully.** Until Dec 31 it was forgotten: a pour with nine right pills and one that showed half of its print ended in "can't tell", and the next
  photo could be fine without it. Now it holds the bottle like a blank one, and ends the same way. When no pill in the photo was read fully, nothing is held, because most prints have two sides and a pour shows one: the
  page then says in words that no pill is checked yet, with no green and no check mark. And a pill read only in part never closes an earlier one that nobody could read: it takes that one's place and stays open itself.
- **"That was no pill".** A packet or a thread holds the bottle too, because nobody could read it. The person can say that it was no pill, but only where the app saw none itself: it looked closely, and every close-up of that spot and both looks at the whole
  photo came back, found the other pills, and none of them has a pill there. For anything a look took for a pill the button isn't there, and the same words sent by hand do nothing. And a photo that took the place of an earlier one with a pill somebody saw can't call its own
  thing no pill either, nor can the photos taken after it with "Snap again": the thing may lie where that pill was. When only the photo right before it had such a pill, one thing always stays unread for that pill, and only what is left over can be called no pill. When each of two photos of the same pills has a pill that was seen and a thing that wasn't, the button is gone for both, because the two may have changed places.
- **The same photo sent twice keeps its unread pill.** After a lost connection the page sends the same try again. Until Dec 31, when both ended at the same moment, each took the other's unread pill over, and it was in neither. Now one of the two always keeps it.

What still slips through here: a photo with no pill or several pills in it is only asked for again, and leaves nothing behind (it can't stand in for an unread pill either). Pills read only in part, when none in their photo was read fully or when one was photographed alone, hold nothing either: the page says that they aren't checked.
A small dark spot at the edge of the photo is taken for a shadow and leaves nothing. And the app believes the person: it can't see whether the pill in the new photo is really the one from before. After a pour
it checks only that the new photo shows as many pills as the old one had numbers, and no fewer than nobody could read. For pills that touched and never got a number it has mostly the person's word.

### What the newest rules cost somebody with the right pills

Counted in taps, from the code and the tests. How often each one happens with real photos is not measured.

| Rule | What happens to right pills | What it takes |
|---|---|---|
| A pill nobody could read holds the next answer | The next right pill ends on hold instead of "Matches" | One tap, no new photo. No tap if the photo was taken again with the button under the answer. It counts as one of the hour's checks |
| The same, after a pour with blank sides up | Each right pill checked by itself afterwards is on hold until all of those are accounted for | Turn them over and photograph the pour again, check each one, or one tap if they were taken out |
| Pills that touch or lie at the edge, and a new pour instead of the next photo of the same one | The new pour is on hold | One tap, no new photo. Nothing if the answer asked to nudge them apart, they were nudged where they lay, the rest stayed in place, and the photo was taken with "Snap again". If the pills moved more, "Snap again" asks to start over, and that new pour takes the one tap |
| One pill read only in part, in a pour where others were read fully | The next answer is on hold. Until Dec 31 it wasn't | Turn that pill over and "Snap again", check it alone under "Check one pill" with both sides, or one tap if it was taken out. A medicine with print on both sides meets this in every pour in which some pills happen to be proven and some aren't |
| Something that is no pill, like a packet or a thread, seen as a spot nobody could read | The next answer is on hold | One tap on "That was no pill", when no look saw a pill there. When one did, or a look failed, or nobody looked closely, as at the photo's edge, or the photo, or one before it in the same pour, stands for an earlier one with a pill that was seen and not read, the button isn't there: take the thing out and tap "I took it out of the bottle". One that is as big as a pill but has another color or shape is a pill that looks different to the app, and that ends only with a new check |
| "Check more pills" after a pour with an unread pill | The second photo is on hold until the first one's pill is settled | One tap to say what happened to that pill. A new pour of all of them takes that tap too |
| A pour where only one side of each print shows, on every pill | Nothing is held. The page says that no pill is checked yet, and "Check one pill" still says "Matches" for each | Nothing |
| The person's words are lost with a reload | The question is asked again | One more tap |
| A later "can't tell", or a pill that couldn't be read and waits for its other side, is told to every open tab | An older "matches" of the same bottle leaves the screen in all of them | One new check that ends fine |
| A saved page that is opened counts for the bottle in hand | Another bottle's red or doubt can hold yours | "Check a different bottle" |
| More than 8 other numbers joined to one bottle | Always "can't tell", and the answer says why | "Check a different bottle", if this bottle wasn't checked here before. If it was, the pharmacist. It takes nine saved pages or bottles in one browser within a day |

The second row is the one ordinary people will meet. A pour with several blank sides up ends in "can't tell" anyway and asks for another photo, but somebody who goes on with single pills will not see "Matches" until every one of those pills was looked at or taken out.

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
