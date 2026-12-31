import { createHash } from "node:crypto";
import { after, connection } from "next/server";
import { AiUnavailableError } from "@/lib/ai/client";
import {
  CHECK_BODY_MAX,
  checkRequestSchema,
  parseImageDataUrl,
  type CheckEvent,
} from "@/lib/check-input";
import { runPhotoCheck, finishPhotoCheck } from "@/lib/photo-check";
import { saveFlip, getFlip } from "@/lib/flip-store";
import { startTry } from "@/lib/flip-tries";
import { bottleShelf, noteAnswer, onBottle, otherShelves, type BottleTry } from "@/lib/bottle/shared-notes";
import { isPositive } from "@/lib/no-match";
import { friendlyFdaMessage } from "@/lib/fda/http";
import { consumeCheckLimit, consumePreparationLimit } from "@/lib/rate-limit";
import { BodyError, boundedJson, crossSite } from "@/lib/request-guard";
import { cleanStill } from "@/lib/still-photo";
import { visitorKey } from "@/lib/visitor";
import { saveResult } from "@/lib/result-store";

const encoder = new TextEncoder();
const line = (event: CheckEvent) =>
  encoder.encode(`${JSON.stringify(event)}\n`);
export const maxDuration = 60;


export async function POST(request: Request) {
  await connection();
  const refused = crossSite(request);
  if (refused) return refused;
  // Counted before the photos are even received, so a refused visitor costs us nothing more.
  const visitor = visitorKey(request);
  const preparation = await consumePreparationLimit(visitor);
  if (!preparation.allowed)
    return Response.json(
      { error: preparation.message },
      { status: 429, headers: { "cache-control": "no-store" } },
    );
  let raw: unknown;
  try {
    raw = await boundedJson(request, CHECK_BODY_MAX);
  } catch (error) {
    const status = error instanceof BodyError ? error.status : 400;
    return Response.json(
      {
        error:
          status === 413
            ? "Those photos are too large together. Please retake them or choose smaller files."
            : "We couldn't read those photos. Please choose them again.",
      },
      { status },
    );
  }
  const parsed = checkRequestSchema.safeParse(raw);
  if (!parsed.success)
    return Response.json(
      {
        error: "Please choose one clear label photo and one clear pill photo.",
      },
      { status: 400 },
    );

  let labelImage: ReturnType<typeof parseImageDataUrl>;
  let pillImage: ReturnType<typeof parseImageDataUrl>;
  let otherImage: ReturnType<typeof parseImageDataUrl> | null = null;
  let previous: Awaited<ReturnType<typeof getFlip>> = null;
  try {
    if ("continuationId" in parsed.data) {
      previous = await getFlip(parsed.data.continuationId);
      if (!previous)
        return Response.json(
          {
            error:
              "That check expired. Please start with the label photo again.",
          },
          { status: 410 },
        );
      if (parsed.data.otherSideImage)
        otherImage = parseImageDataUrl(parsed.data.otherSideImage.dataUrl);
    } else {
      labelImage = parseImageDataUrl(parsed.data.labelImage.dataUrl);
      pillImage = parseImageDataUrl(parsed.data.pillImage.dataUrl);
    }
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Please choose a supported image.",
      },
      { status: 400 },
    );
  }
  try {
    // What the file really is decides, not what it says it is; its hidden details (place, phone, time) are dropped.
    if (otherImage) otherImage = await cleanStill(otherImage.base64);
    if (!previous) {
      labelImage = await cleanStill(labelImage!.base64);
      pillImage = await cleanStill(pillImage!.base64);
    }
  } catch {
    return Response.json(
      {
        error:
          "We couldn't open those photos. Choose a still JPG, PNG, GIF, or WebP photo.",
      },
      { status: 400 },
    );
  }
  const limit = await consumeCheckLimit(visitor);
  if (!limit.allowed)
    return Response.json(
      { error: limit.message },
      { status: 429, headers: { "cache-control": "no-store" } },
    );

  let gone = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // A phone that loses its connection doesn't end the check: what it finds is noted for the next try.
      const send = (event: CheckEvent) => {
        if (gone) return;
        try {
          controller.enqueue(line(event));
        } catch {
          gone = true;
        }
      };
      const close = () => {
        if (!gone) controller.close();
        gone = true;
      };
      const work = async () => {
        let attempt: (Awaited<ReturnType<typeof startTry>> & Partial<BottleTry>) | null = null;
        // Every try at one check leaves its note under the check's own id: the first side, the first side again, and the other side.
        const checkId = previous?.check ?? ("checkId" in parsed.data ? parsed.data.checkId : undefined) ?? crypto.randomUUID();
        // What this photo shows also counts for every other check of the same bottle, and what those showed counts here.
        const bottle = previous?.bottle ?? parsed.data.bottleId ?? parsed.data.sameBottles?.[0];
        const also = [parsed.data.bottleId, ...(parsed.data.sameBottles ?? [])];
        const sentPhoto = ("pillImage" in parsed.data ? parsed.data.pillImage : parsed.data.otherSideImage)?.dataUrl;
        try {
          const started = startTry(checkId, !previous ? "first" : otherImage ? "other" : null, { sent: parsed.data.tryId, tried: parsed.data.tried });
          attempt = await (bottle ? onBottle(bottle, parsed.data.foundRed === true, started, also, { said: parsed.data.unread, by: checkId, first: previous?.note,
            // Which photo it was, never the photo itself: the same one sent once more is the same pill.
            ...(sentPhoto ? { photo: createHash("sha256").update(sentPhoto).digest("hex") } : {}) }) : started);
          const checked = previous
            ? await finishPhotoCheck(previous.result, otherImage, send, {}, attempt)
            : await runPhotoCheck(
                labelImage!,
                pillImage!,
                send,
                "labelImage" in parsed.data
                  ? parsed.data.allowFlip !== false
                  : true,
                {},
                attempt,
              );
          const open = attempt.unread?.();
          const tellUnread = (again?: string) => { if (open?.mine || open?.others.length) send({ type: "unread", unread: { ...open, ...(again ? { again } : {}) } }); };
          if (!checked.ok) {
            tellUnread();
            if ("flip" in checked && checked.flip)
              send({
                type: "flip",
                continuationId: await saveFlip(checked.flip, checkId, bottle, attempt.note),
                reason: checked.reason,
              });
            return;
          }
          const { result, explanation, timings } = checked;
          if (bottle && !isPositive(result)) await noteAnswer(bottleShelf(bottle), otherShelves(bottleShelf(bottle), also), result.verdict === "MISMATCH" ? "red" : "unsure");
          const id = await saveResult({ result, explanation, ...(bottle ? { shelf: bottleShelf(bottle) } : {}) });
          const fine = attempt.waiting?.();
          tellUnread(fine ? await saveFlip(fine, checkId, bottle, attempt.note) : undefined);
          send({ type: "step", step: 3, state: "done" });
          send({
            type: "result",
            result: { ...result, shareId: id },
            explanation,
            timings,
            ...(attempt.waits() ? { waits: true as const } : {}),
          });
        } catch (error) {
          await attempt?.lost();
          const message =
            error instanceof AiUnavailableError
              ? "Photo reading is unavailable right now. Try a saved sample or type what's on your pill."
              : friendlyFdaMessage(error);
          send({ type: "error", message });
        } finally {
          if (attempt?.held?.()) send({ type: "held" });
          close();
        }
      };
      after(work());
    },
    cancel() {
      gone = true;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
    },
  });
}
