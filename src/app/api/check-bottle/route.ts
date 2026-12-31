import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, connection } from "next/server";
import { AiUnavailableError, type ImageInput, type ReadOptions } from "@/lib/ai/client";
import type { FlagLabel } from "@/lib/ai/prompts/flag-pills";
import { requestReadCache } from "@/lib/ai/read-cache";
import { readFlags, readLabel, readPhoto, readPill, readPillGroup } from "@/lib/ai/readers";
import { BottleQuotaError, runBottleCheck, runBottleFollowUp } from "@/lib/bottle/check-bottle";
import { captureCoaching } from "@/lib/bottle/coaching";
import { keepFailedLook } from "@/lib/bottle/photo-look";
import { segmentBottle, SegmentationError } from "@/lib/bottle/segment";
import { BOTTLE_BODY_BYTES, BOTTLE_UPLOAD_BYTES, LABEL_UPLOAD_BYTES } from "@/lib/bottle/upload";
import { leftOpen, openElsewhere, sameStillRunning, stillRunning, type BottleNote } from "@/lib/bottle/earlier-photo";
import { STOPPED } from "@/lib/bottle/stopped";
import { MAX_TRIES } from "@/lib/check-input";
import { onePillLeft } from "@/lib/flip-tries";
import { bottleShelf, joinShelves, noteAnswer, noteNeverEnded, noteOnShelf, notesTogether, otherShelves, tooMany } from "@/lib/bottle/shared-notes";
import { maybeNoPill, onlyUnread, othersUnread, settling, stillUnread, tooFew, MAX_SAID, type Said, type UnreadNow } from "@/lib/bottle/unread";
import { looksIn, withLooks } from "@/lib/bottle/seen-looks";
import type { BottleEvent, EarlierPhoto, SeenLook } from "@/lib/bottle/types";
import { boundedForm } from "@/lib/bounded-form";
import { friendlyFdaMessage } from "@/lib/fda/http";
import { bottleCheckUnits, consumeCheckLimit, consumePreparationLimit, joinCheck } from "@/lib/rate-limit";
import { MAX_PILL_PHOTOS } from "@/lib/bottle/combine";
import { KEY_FIELDS, mergeLabelReadings, type LabelChoices } from "@/lib/bottle/label-merge";
import { crossSite, errorKind } from "@/lib/request-guard";
import { labelJpeg } from "@/lib/still-photo";
import { visitorKey } from "@/lib/visitor";
import type { LabelReading } from "@/lib/verdict-engine";
import { canContinueBottle, canUseLabelSession, getBottleResult, getLabelSession, noteBottlePhoto, saveBottleResult, bottleNotes, type BottlePlace, type StoredBottleResult } from "@/lib/result-store";

// Hobby allows up to 300 s. A 17-pill photo measures ~6–7 rounds of reads (phase 11g); this is headroom, not the plan.
export const maxDuration = 300;
/** End the stream with a retryable error before the platform kills the function; reads finished so far stay cached. */
const WATCHDOG_MS = 270_000, READ_DEADLINE_MS = 262_000;
/** How long an answer waits for another try of the same photos to end. */
const SAME_PHOTOS_WAIT_MS = 60_000;
const MAX_BODY = BOTTLE_BODY_BYTES;
const supported = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const encoder = new TextEncoder();
/** This check and the ones before it that never gave an answer. */
const MAX_TRIED = 40;

const TOO_LARGE = "Those photos are too large. Use a bottle photo under 3 MB and a label under 0.7 MB.";
const boundedBottleForm = (request: Request) => boundedForm(request, MAX_BODY, TOO_LARGE, "Choose a label photo and a whole-bottle photo.");
export async function POST(request: Request) {
  await connection();
  const refused = crossSite(request);
  if (refused) return refused;
  // Counted before the photos are even received, so a refused visitor costs us nothing more.
  const visitor = visitorKey(request), preparation = await consumePreparationLimit(visitor);
  if (!preparation.allowed) return Response.json({ error: preparation.message }, { status: 429, headers: { "cache-control": "no-store" } });
  let label: { mediaType: "image/jpeg"; base64: string } | null = null, bottle: Buffer, previousId = "", continuationToken = "", checkAnyway = false, checkId = "", unfinished = false, foundRed = false, onePill = "", onePillTried: string[] = [], shelf = "", alsoShelves: string[] = [], tried: string[] = [], said: Said = {};
  let labelId = "", labelToken = "", labelChoices: LabelChoices = {}, morePillsOf = "", sameBottleAs = "";
  try {
    const form = await boundedBottleForm(request);
    checkAnyway = form.get("checkAnyway") === "1";
    // The browser saw an earlier try stop after something wrong was read. It can only take a green answer away.
    unfinished = form.get("unfinished") === "1";
    // The page already has a red about this bottle, from the pour or from one pill. A made-up one can only make this answer red.
    foundRed = form.get("foundRed") === "1";
    // A single pill of this bottle was checked and the page never got the answer.
    const single = form.get("onePill"); onePill = typeof single === "string" && /^[0-9a-f-]{36}$/i.test(single) ? single : "";
    onePillTried = String(form.get("onePillTried") ?? "").split(",").filter((one) => /^[0-9a-f-]{36}$/i.test(one)).slice(-MAX_TRIES);
    // The bottle these pills are from: one number for both screens, also after the page was opened again.
    const bottleId = form.get("bottleId"); shelf = typeof bottleId === "string" && /^[0-9a-f-]{36}$/i.test(bottleId) ? bottleShelf(bottleId) : ""; unfinished ||= Boolean(bottleId) && !shelf;
    // The other numbers it goes by on that page: a saved page from another phone brought them.
    const numbers = String(form.get("sameBottles") ?? "").split(",").filter(Boolean), whole = numbers.filter((one) => /^[0-9a-f-]{36}$/i.test(one));
    alsoShelves = shelf ? otherShelves(shelf, whole) : []; unfinished ||= whole.length < numbers.length || (!shelf && numbers.length > 0);
    // Pills nobody could read, and what the person says became of them. Anything else than such a list says nothing, so they stay open.
    const spokeFor = (name: string) => String(form.get(name) ?? "").split(",").filter((one) => /^[0-9a-f-]{36}$/i.test(one)).slice(0, MAX_SAID);
    said = { same: spokeFor("unreadSame"), ...(form.get("unreadEach") === "1" ? { each: true as const } : {}), out: spokeFor("unreadOut"), none: spokeFor("unreadNone") };
    // The browser makes one id per check and resends it ONLY when it retries that check after a failure on our side.
    const id = form.get("checkId");
    checkId = typeof id === "string" && /^[a-f0-9]{32}$/.test(id) ? id : "";
    // Checks of this bottle whose answer never reached the browser. What they saw still counts, and can only take a green answer away.
    const all = [...new Set([checkId, ...String(form.get("tried") ?? "").split(",")])].filter((one) => /^[a-f0-9]{32}$/.test(one));
    tried = all.slice(0, MAX_TRIED); unfinished ||= all.length > MAX_TRIED;
    const labelFile = form.get("labelImage"), bottleFile = form.get("bottleImage"), previous = form.get("previousId");
    // "Flip and snap again" sends only the new pills photo plus the first check's saved id; the label is reused.
    continuationToken = typeof form.get("continuationToken") === "string" ? String(form.get("continuationToken")) : "";
    previousId = typeof previous === "string" && /^[0-9a-f-]{36}$/i.test(previous) ? previous : "";
    // Phase 12: the label may already be read (label id + token, plus the person's picks where photos disagreed), or
    // these are more pills from a bottle already checked ("more pills of" that result, with its token).
    const id12 = (name: string) => { const v = form.get(name); return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : ""; };
    labelId = previousId ? "" : id12("labelId"); morePillsOf = previousId ? "" : id12("morePillsOf");
    // A new first photo of a bottle that already had an answer: what that one left open still counts. Never a reason to refuse.
    if (!previousId && !morePillsOf) { sameBottleAs = id12("sameBottleAs"); unfinished ||= Boolean(form.get("sameBottleAs")) && !sameBottleAs; }
    labelToken = typeof form.get("labelToken") === "string" ? String(form.get("labelToken")) : "";
    try { const picks = JSON.parse(String(form.get("labelChoices") ?? "{}")); for (const f of KEY_FIELDS) if (typeof picks?.[f] === "string") labelChoices[f] = picks[f]; } catch { labelChoices = {}; }
    const labelKnown = Boolean(previousId || labelId || morePillsOf);
    if (!(bottleFile instanceof File) || !supported.has(bottleFile.type) || (!labelKnown && (!(labelFile instanceof File) || !supported.has(labelFile.type)))) throw new Error("Choose JPG, PNG, WebP, or GIF photographs for both steps.");
    if (bottleFile.size > BOTTLE_UPLOAD_BYTES || (labelFile instanceof File && labelFile.size > LABEL_UPLOAD_BYTES)) throw new Error("Use a label under 0.7 MB and a bottle photo under 3 MB.");
    if (!labelKnown && labelFile instanceof File) {
      label = await labelJpeg(Buffer.from(await labelFile.arrayBuffer()));
    }
    bottle = Buffer.from(await bottleFile.arrayBuffer());
  } catch {
    return Response.json({ error: "We couldn't open those photos. Choose a still JPG, PNG, WebP, or GIF: label under 0.7 MB, bottle under 3 MB and 32 megapixels." }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  // Only results this server saved can be continued; nothing the browser sends is trusted as a reading.
  let previous: StoredBottleResult | null = null;
  if (previousId) {
    previous = await getBottleResult(previousId);
    if (!previous) return Response.json({ error: "That first check has expired. Start a new check with the label photo." }, { status: 404, headers: { "cache-control": "no-store" } });
    if (!canContinueBottle(previous, continuationToken)) return Response.json({ error: "Continue from the browser that made this check, or start a new check with your label photo." }, { status: 403, headers: { "cache-control": "no-store" } });
  }
  // A label read before the pills: only readings this server made, merged with the person's picks.
  let declaredLabel: LabelReading | undefined, photos: string[] | undefined, labelPhotos = 0, besides: StoredBottleResult | null = null;
  // Where this photo sits among the photos of its bottle: every photo counts, whichever one the next starts from.
  const id = randomUUID();
  let place: BottlePlace = { first: id, pile: id, after: [] };
  if (previous) place = { first: previous.bottle?.first ?? previousId, pile: previous.bottle?.pile ?? previousId, after: [...(previous.bottle?.after ?? []), previousId] };
  if (labelId) {
    const session = await getLabelSession(labelId);
    if (!session) return Response.json({ error: "Your label reading has expired. Take the label photo again." }, { status: 404, headers: { "cache-control": "no-store" } });
    if (!canUseLabelSession(session, labelToken)) return Response.json({ error: "Continue from the browser that took the label photo, or start a new check." }, { status: 403, headers: { "cache-control": "no-store" } });
    if (session.pending) return Response.json({ error: "Your other label photo is still being read. Try again in a moment." }, { status: 409, headers: { "cache-control": "no-store" } });
    labelPhotos = session.readings.length;
    const merged = mergeLabelReadings(session.readings, labelChoices);
    if (merged.conflicts.length) return Response.json({ error: "Your label photos disagree. Pick which reading is on your label first." }, { status: 409, headers: { "cache-control": "no-store" } });
    declaredLabel = merged.label;
  }
  if (morePillsOf) {
    const earlier = await getBottleResult(morePillsOf);
    if (!earlier) return Response.json({ error: "That check has expired. Start a new check with the label photo." }, { status: 404, headers: { "cache-control": "no-store" } });
    if (!canContinueBottle(earlier, continuationToken)) return Response.json({ error: "Continue from the browser that made this check, or start a new check with your label photo." }, { status: 403, headers: { "cache-control": "no-store" } });
    photos = [...(earlier.result.photos ?? []), morePillsOf];
    if (photos.length >= MAX_PILL_PHOTOS) return Response.json({ error: `You can check up to ${MAX_PILL_PHOTOS} photos of pills from one bottle.` }, { status: 400, headers: { "cache-control": "no-store" } });
    declaredLabel = earlier.result.label; besides = earlier;
    place = { first: earlier.bottle?.first ?? morePillsOf, pile: id, after: [] };
  }
  if (sameBottleAs) {
    const earlier = await getBottleResult(sameBottleAs).catch(() => null);
    // Gone, or not this browser's: what it showed isn't known, so this photo isn't fine either.
    if (earlier && canContinueBottle(earlier, continuationToken)) { besides = earlier; place = { first: earlier.bottle?.first ?? sameBottleAs, pile: id, after: [] }; }
    else unfinished = true;
  }
  let prepared;
  try { prepared = await segmentBottle(bottle); }
  catch (error) {
    const event: BottleEvent = { type: "retake", code: error instanceof SegmentationError ? error.code : "image", message: error instanceof SegmentationError ? error.message : "We couldn't open that photograph. Please choose it again." };
    return new Response(JSON.stringify(event) + "\n", { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
  }
  const tips = captureCoaching(prepared);
  if (tips.length && !checkAnyway) return new Response(JSON.stringify({ type: "coaching", tips }) + "\n", { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
  // A retry of one check (same check id AND same photos) shares what that check already reserved and read, even while
  // the original is still running. Without an id, or with new photos, it's a new check: fresh quota and fresh reads.
  // Kept after a result too (the phone may never have received it); 1 + 3 requests per check, within 15 minutes.
  const photoHash = createHash("sha256").update(`${checkId || randomBytes(16).toString("hex")}\n${previousId}\n${checkAnyway ? 1 : 0}\n${labelId}\n${JSON.stringify(labelChoices)}\n${morePillsOf}\n${sameBottleAs}\n${label?.base64.length ?? 0}\n`).update(label?.base64 ?? "").update(bottle).digest("hex");
  const shared = checkId ? await joinCheck(photoHash) : false;
  let reservedUnits = 0;
  /** Reserve up to `units` for this request; in a shared check only units nobody has paid for are charged (atomically). */
  const reserveUnits = async (units: number) => {
    if (units <= reservedUnits) return null;
    const reserved = shared ? await consumeCheckLimit(visitor, units, photoHash) : await consumeCheckLimit(visitor, units - reservedUnits);
    if (!reserved.allowed) return reserved;
    reservedUnits = units;
    return null;
  };
  const initial = await reserveUnits(1);
  if (initial) return Response.json({ error: initial.message }, { status: 429, headers: { "cache-control": "no-store" } });
  let canceled = false, doubt = false, waits = false, over = false, held = false, unread: UnreadNow = { others: [], pills: 0 }, stoppedLooks: readonly SeenLook[] = [];
  /** "noted": the bottle knows everything this photo saw, a red too, so a later error may not write over that. */
  let ended = "" as "" | "noted" | "failed";
  const triedKey = (one: string): string => `tried-${one}`;
  /** What this check comes to, under the id the browser gave it: the browser may never hear the answer, and then its next photo asks for this. */
  const noteTry = async (note: Partial<BottleNote>) => { if (checkId) await noteSurely(triedKey(checkId), { id, pile: place.pile, after: [], open: null, photos: photoHash, ...note }); };
  /** The storage may be away for a moment, and a note nobody finds is a photo nobody knows about. */
  const noteSurely = async (name: string, note: BottleNote) => {
    for (let wait = 250; !(await noteBottlePhoto(name, note)).complete && wait <= 2000; wait *= 2) await new Promise((next) => setTimeout(next, wait));
  };
  /** Tells the others this photo is being read, and keeps trying for as long as it is. The reading starts after a few seconds either way: a red is worth telling. */
  const noteRunning = async (name: string, after: string[]) => {
    const at = Date.now(), note: BottleNote = { id, pile: place.pile, after, open: null, photos: photoHash, running: true, at };
    const told = (async () => { while (!ended && !over && !(await noteBottlePhoto(name, note)).complete) await new Promise((next) => setTimeout(next, 500)); })();
    await Promise.race([told, new Promise((next) => setTimeout(next, 3000))]);
  };
  /** A check that stopped keeps its doubt and what it saw on the bottle, and under its own id. The storage may be what failed, so this tries a few times. */
  const keepDoubt = async () => {
    const note = { id, pile: place.pile, after: [], open: doubt ? STOPPED : null, looks: stoppedLooks, photos: photoHash };
    await Promise.all([...(ended === "noted" || !shelf ? [] : [shelf]), ...(ended === "noted" || place.first === id ? [] : [place.first]), ...(checkId && ended !== "noted" ? [triedKey(checkId)] : [])].map((name) => noteSurely(name, note)));
  };
  let joining: Promise<boolean> = Promise.resolve(true);
  // Readings (never photos) are cached by image hash, so a retry of the same photos doesn't pay for them again.
  const cache = requestReadCache(photoHash);
  const deadline = Date.now() + READ_DEADLINE_MS;
  // No read may outlast the check; a reader with a shorter limit of its own (the whole-photo look) keeps it.
  const timed = <T,>(reader: (image: ImageInput, options: ReadOptions) => Promise<T>) => (image: ImageInput, options: ReadOptions = {}) => reader(image, { ...options, deadline: Math.min(options.deadline ?? deadline, deadline) });
  const readers = { readLabel: cache("label", timed(readLabel)), readPill: cache("pill", timed(readPill)), readPillGroup: cache("group", timed(readPillGroup)), readPhoto: cache("photo", keepFailedLook(timed(readPhoto))),
    // Kept by the label's words too: the same photo with another label is another question.
    readFlags: (image: ImageInput, options: ReadOptions, asked: FlagLabel) => cache(`flags:${JSON.stringify(asked)}`, keepFailedLook(timed((i, o) => readFlags(i, o, asked))))(image, options) };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: BottleEvent) => { if (!canceled) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); };
      const watchdog = setTimeout(() => {
        if (canceled) return;
        console.error("Bottle check failed", { name: "Watchdog", message: `Still running after ${Number(process.env.BOTTLE_WATCHDOG_MS) || WATCHDOG_MS} ms` });
        send({ type: "error", retryable: true, message: "That took too long on our side.", ...(doubt ? { doubt: true as const } : {}) });
        if (doubt) void keepDoubt(); // Without a doubt its note stays "being read" until the work itself ends, and that writes the end note.
        canceled = over = true; controller.close();
      }, Number(process.env.BOTTLE_WATCHDOG_MS) || WATCHDOG_MS);
      // A phone that loses its connection doesn't take the notes of this check with it.
      after((async () => {
        try {
          // Two photos of one bottle can be checked at the same moment. Neither may be called fine before the other has ended, whatever it hears.
          if (shelf) joining = joinShelves(shelf, alsoShelves);
          await Promise.all([Promise.race([joining, new Promise((next) => setTimeout(next, 3000))]), ...(checkId ? [noteRunning(triedKey(checkId), [])] : []), ...(shelf ? [noteRunning(shelf, place.after)] : []), ...(place.first !== id ? [noteRunning(place.first, place.after)] : [])]);
          // A re-snap counts like a check of what it reads again: max(1, ceil(reads / 5)), the whole-photo look counting as 5.
          const reserve = async (count: number) => {
            if (canceled || request.signal.aborted) throw new BottleQuotaError("The check was canceled. Please start again.");
            const denied = await reserveUnits(bottleCheckUnits(count));
            if (denied) throw new BottleQuotaError(denied.message);
          };
          const sameBottle = async (open: EarlierPhoto | null, versions: readonly string[], looks: readonly SeenLook[], pills: number, standsIn: boolean) => {
            ended = "noted";
            const startsOver = !previous && !morePillsOf;
            // A label photo added while this check ran isn't in it.
            const session = labelId ? await getLabelSession(labelId) : null, labelMoved = Boolean(labelId) && (!session || session.pending > 0 || session.readings.length !== labelPhotos);
            // What this photo came to is known before it asks the others: two tries of the same photos never wait for each other.
            const seen = [id, ...place.after, ...(photos ?? previous?.result.photos ?? [])], noteOf = (all: readonly SeenLook[]): BottleNote => ({ id, pile: place.pile, after: place.after, open, looks: all, photos: photoHash }), onShelf = (all: readonly SeenLook[]) => noteOnShelf(shelf, noteOf(all));
            await Promise.all([noteTry({ open, looks }), ...(shelf ? [onShelf(looks)] : [])]);
            const ask = () => Promise.all(tried.map((one) => bottleNotes(triedKey(one)))), until = Math.min(deadline, Date.now() + (Number(process.env.BOTTLE_SAME_WAIT_MS) || SAME_PHOTOS_WAIT_MS));
            let asked = await ask();
            while (!open?.red && !canceled && Date.now() < until && asked.some((one) => sameStillRunning(one.notes, { id, photos: photoHash }))) { await new Promise((next) => setTimeout(next, 500)); asked = await ask(); }
            const heard = asked.every((one) => one.complete);
            const single = onePill ? await onePillLeft(onePill, onePillTried) : null;
            // Checks the page sent and never heard of, that left no note at all: nobody knows what those photos showed.
            const never = [...tried.filter((one, i) => one !== checkId && asked[i].complete && !asked[i].notes.length), ...(single?.never ?? [])];
            const kept = !shelf || await noteNeverEnded(shelf, never);
            const tries = asked.flatMap((one) => one.notes).filter((note) => note.id !== id);
            const own = withLooks(looks, ...tries.map((note) => note.looks ?? []), single?.looks ?? []);
            // Every other check of this bottle, on either screen and from before the page was opened again.
            const joined = await joining || await joinShelves(shelf, alsoShelves), mine = shelf ? await onShelf(own) : { complete: true };
            const together = shelf ? await notesTogether([shelf, ...alsoShelves]) : { notes: [], complete: true, many: false }, many = tooMany(alsoShelves) || together.many, bottle = { notes: together.notes, complete: joined && mine.complete && (together.complete || together.many) };
            // Pills of the bottle's other photos that nobody could read, and which of them the person speaks for with this one.
            // The photo these pills belong beside is saved. If its note never reached the bottle, what it left open is read from there.
            const beside: BottleNote | null = besides && { id: morePillsOf || sameBottleAs, pile: besides.bottle?.pile ?? (morePillsOf || sameBottleAs), after: besides.bottle?.after ?? [], open: leftOpen(besides.result, versions), looks: looksIn(besides.result) };
            if (shelf && beside && !bottle.notes.some((note) => note.id === beside.id)) { bottle.notes = [...bottle.notes, beside]; bottle.complete &&= (await noteOnShelf(shelf, beside)).complete; }
            const rest = bottle.notes.filter((note) => note.id !== id), before = stillUnread(rest).open, settles = settling(before, said, { id, by: id, photos: photoHash, pills, silent: !standsIn });
            if (settles.length) bottle.complete &&= (await noteOnShelf(shelf, { ...noteOf(own), settles })).complete;
            const left = stillUnread([...rest, { ...noteOf(own), settles }]), needs = tooFew(before, said, pills);
            const here = left.open.some((one) => one.id === id) ? id : undefined;
            unread = { ...(here ? { mine: here } : {}), ...othersUnread(left.open, [id]), ...maybeNoPill(left.open, here) };
            const blanks = { unread: unread.others, tookOut: left.out, many, ...(needs ? { needs } : {}) };
            const all = withLooks(own, ...bottle.notes.map((note) => note.looks ?? []));
            const redBefore: EarlierPhoto[] = foundRed || single?.red ? [{ red: true, question: false, held: true, pills: 0 }] : [];
            const stopped = [...redBefore, ...(unfinished || labelMoved || !heard || single?.complete === false || !bottle.complete || !kept ? [STOPPED] : []), ...tries.flatMap((note) => (note.open && !(shelf && onlyUnread(note.open)) ? [note.open] : [])), ...openElsewhere(bottle.notes, place.pile, seen, startsOver, true)], waiting = stillRunning([...tries, ...bottle.notes], { id }) || Boolean(single?.running) || never.length > 0;
            waits = waiting || !heard;
            held = [open, ...stopped].some((one) => one?.held || one?.question);
            if (tries.length || single?.looks?.length) await noteTry({ open, looks: all });
            // The first photo leaves its own note too. No other photo can have left one yet, so it waits on nothing else.
            if (place.first === id) { await noteBottlePhoto(id, { id, pile: place.pile, after: place.after, open, looks: all }); return { open: stopped, running: waiting, looks: all, ...blanks }; }
            // That note may have been lost: the photo these pills belong beside is saved, so what it left open is read from there again.
            if (beside) await noteBottlePhoto(place.first, beside);
            const { notes, complete } = await noteBottlePhoto(place.first, { id, pile: place.pile, after: place.after, open, looks: all, photos: photoHash });
            const others = openElsewhere(notes, place.pile, seen, startsOver, Boolean(shelf));
            held ||= !complete || others.some((one) => one.held || one.question);
            // Without the other photos' notes this one may not be called fine.
            return { open: complete ? [...stopped, ...others] : [...others, STOPPED], running: waiting || stillRunning(notes, { id }), looks: withLooks(all, ...notes.map((note) => note.looks ?? [])), ...blanks };
          };
          const onStopped = (looks: readonly SeenLook[]) => { stoppedLooks = looks; };
          const onDoubt = () => { doubt = true; if (ended === "failed") void keepDoubt(); };
          const result = previous ? await runBottleFollowUp(previous.result, bottle, reserve, send, { prepared, checkAnyway: true, sameBottle, onDoubt, onStopped, ...readers })
            : await runBottleCheck(label ?? { mediaType: "image/jpeg", base64: "" }, bottle, reserve, send, { prepared, checkAnyway: true, sameBottle, onDoubt, onStopped, ...readers, ...(declaredLabel ? { label: declaredLabel } : {}) });
          if (!ended) await keepDoubt();
          if (result && photos) result.photos = photos;
          const fine = result?.decision.verdict === "MATCH" || result?.decision.verdict === "LOOKS_RIGHT";
          if (result && shelf && !fine) await noteAnswer(shelf, alsoShelves, result.decision.verdict === "MISMATCH" ? "red" : "unsure");
          if (result && !canceled) {
            const continuationToken = randomBytes(32).toString("hex");
            if (!fine && (held || result.earlier?.held || result.earlier?.question)) send({ type: "held" }); // before the answer, which is the last thing said
            if (shelf && (unread.mine || unread.others.length)) send({ type: "unread", unread });
            send({ type: "result", result, shareId: await saveBottleResult(result, continuationToken, id, { ...place, ...(shelf ? { shelf } : {}) }), continuationToken, ...(waits ? { waits: true as const } : {}) });
          }
        } catch (error) {
          // The kind of error only: its message could quote what was on the label.
          console.error("Bottle check failed", errorKind(error));
          const noted = ended === "noted";
          if (!noted) ended = "failed";
          // Quota and "AI isn't set up" won't fix themselves; anything else on our side is worth one more try.
          const retryable = !(error instanceof BottleQuotaError) && !(error instanceof AiUnavailableError);
          send({ type: "error", retryable, message: error instanceof BottleQuotaError ? error.message : error instanceof AiUnavailableError ? "Photo reading is unavailable right now. Try one pill or a saved sample." : friendlyFdaMessage(error), ...(doubt ? { doubt: true as const } : {}) });
          if (doubt || !noted) await Promise.race([keepDoubt(), new Promise((next) => setTimeout(next, 4000))]); // The error is already on its way.
        } finally { over = true; clearTimeout(watchdog); if (!canceled) controller.close(); }
      })());
    },
    cancel() { canceled = true; },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
