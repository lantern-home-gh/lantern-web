// live.ts: one picture or clip read from Immich as a screen asks for it: a still whole and checked, a clip as a stream
// of the range asked for, with a limit on how many at once and a short pause while Immich doesn't answer.

// Anyone in the household, and any paired display, can cause these calls, and each may hold a connection on both sides,
// so every way out of one (an answer, a refusal, a time limit, the browser leaving) closes Immich's answer and gives its
// place to the next. Nothing of Immich's headers is handed on: a content type comes from a list here, never from Immich.

import { UnavailableError } from "../../errors";
import { sniffImage, type ImageType } from "../../images/sniff";
import { BodyTooLargeError, readCappedBytes } from "../../net/read-body";
import { failure, NoAnswerError, NotImmichError } from "./failure";

/** The largest still read: Immich's previews are a few hundred KB, and up to eight are held in memory at once. */
export const MAX_STILL_BYTES = 15 * 1024 * 1024;

/** The largest clip passed on or kept (PHO-7). */
export const MAX_CLIP_BYTES = 100 * 1024 * 1024;

/** How many at once, and how long each step may take, in milliseconds. */
export interface LiveLimits {
  /** Stills read at once in this process. */
  readonly stills: number;
  /** Clips open at once: more than stills, since a paused player keeps its own open. */
  readonly clips: number;
  /** The wait for a place while that many are under way. */
  readonly waitMs: number;
  /** The wait for an answer to begin, from the request to its head, redirects included. */
  readonly answerMs: number;
  /** The time a still's body may take. */
  readonly stillMs: number;
  /**
   * The wait for a clip's next bytes once they're asked for. The clip as a whole has no limit, which would cut off a
   * paused player, but an Immich that lost its power never closes the connection, and would hold a place for good.
   */
  readonly bytesMs: number;
  /** How long after no answer the next calls fail at once. */
  readonly pauseMs: number;
}

const LIMITS: LiveLimits = {
  stills: 8,
  clips: 16,
  waitMs: 10_000,
  answerMs: 10_000,
  stillMs: 20_000,
  bytesMs: 20_000,
  pauseMs: 10_000,
};

/** A number of places, taken in the order they were asked for. */
class Places {
  #free: number;
  readonly #waiting = new Set<() => void>();

  /**
   * Creates the places.
   *
   * @param count - How many.
   */
  constructor(count: number) {
    this.#free = count;
  }

  /**
   * Takes a place, waiting for one if none is free.
   *
   * @param signal - Gives up the wait.
   * @returns Gives the place back; calling it again does nothing.
   * @throws The signal's reason, when it aborts first.
   */
  async take(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.#free > 0) this.#free -= 1;
    else {
      await new Promise<void>((resolve, reject) => {
        const turn = () => {
          signal.removeEventListener("abort", leave);
          resolve();
        };
        const leave = () => {
          this.#waiting.delete(turn);
          reject(signal.reason as Error);
        };
        this.#waiting.add(turn);
        signal.addEventListener("abort", leave, { once: true });
      });
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const [next] = this.#waiting;
      if (next === undefined) {
        this.#free += 1;
        return;
      }
      this.#waiting.delete(next);
      next();
    };
  }
}

/**
 * What every live call to one Immich server shares: the places, and the pause after it didn't answer. Without the
 * pause, each picture of a grid would wait out its own time limit while Immich is down and hold one of the browser's
 * few connections to Lantern, so the rest of the app would stall too.
 */
export class LiveGate {
  readonly limits: LiveLimits;
  readonly stills: Places;
  readonly clips: Places;
  #pausedUntil = 0;

  /**
   * Creates the gate.
   *
   * @param limits - Limits other than the usual ones, for tests.
   */
  constructor(limits: Partial<LiveLimits> = {}) {
    this.limits = { ...LIMITS, ...limits };
    this.stills = new Places(this.limits.stills);
    this.clips = new Places(this.limits.clips);
  }

  /**
   * Refuses a call during the pause.
   *
   * @throws NoAnswerError until the pause is over.
   */
  check(): void {
    // A monotonic clock: a change to the server's time neither stretches nor skips the pause.
    if (performance.now() < this.#pausedUntil) throw new NoAnswerError();
  }

  /** Notes that Immich answered, which ends a pause that another call's failure began. */
  answered(): void {
    this.#pausedUntil = 0;
  }

  /** Notes that Immich didn't answer, and begins the pause. */
  silent(): void {
    this.#pausedUntil = performance.now() + this.limits.pauseMs;
  }
}

/** The gate of the server last asked for, with its address. */
let current: { readonly base: string; readonly gate: LiveGate } | undefined;

/**
 * The gate for a server, shared by every client made for it, since the media route makes one per request. A household
 * has one Immich, so one gate is kept, and a new address starts its own.
 *
 * @param base - The API's base address.
 * @returns The gate.
 */
export function sharedGate(base: string): LiveGate {
  if (current?.base !== base) current = { base, gate: new LiveGate() };
  return current.gate;
}

/** Immich's renditions shown: never `fullsize`, which can lead to the original, its location included. */
export type StillSize = "preview" | "thumbnail";

const STILL_TYPES = {
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
} as const satisfies Record<ImageType, string>;

/** A still, whole, with the type its first bytes show. */
export interface LiveStill {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: (typeof STILL_TYPES)[ImageType];
}

/** One byte range: from `start` to `end`, both included (null for the clip's end), or the `last` bytes. */
export type ClipRange =
  { readonly start: number; readonly end: number | null } | { readonly last: number };

/**
 * A clip's answer. The body's reader gets an error, never an early end, when the clip is cut short, so a caller must
 * not end its own answer normally then: the browser would keep a broken clip. It closes Immich's answer when it's read
 * to its end, cancelled, or the call's signal aborts, and one of those must happen.
 */
export type LiveClip =
  | {
      /** The whole clip: no range was asked for, or Immich (or a proxy) ignored it. */
      readonly status: 200;
      readonly contentType: "video/mp4";
      /** Its length, or null when Immich didn't say. */
      readonly size: number | null;
      readonly body: ReadableStream<Uint8Array>;
    }
  | {
      readonly status: 206;
      readonly contentType: "video/mp4";
      /** The first and last bytes sent, and the whole clip's length. */
      readonly start: number;
      readonly end: number;
      readonly size: number;
      readonly body: ReadableStream<Uint8Array>;
    }
  /** The range lies past the clip's end. */
  | { readonly status: 416; readonly size: number | null };

/** What a live call asks the client to send. */
export interface LiveRequest {
  readonly headers: Readonly<Record<string, string>>;
  /** Whether an answer besides a 2xx comes back rather than failing. */
  readonly accepts?: (response: Response) => boolean;
}

/** Sends one GET with the key, following redirects on the same host; throws for a refusal or no answer. */
export type LiveSend = (
  path: string,
  request: LiveRequest,
  signal: AbortSignal,
) => Promise<Response>;

/** The live calls, which are part of the Immich client. */
export interface LiveCalls {
  /**
   * Reads a photo's rendition, or a video's still, whole.
   *
   * @param assetId - The asset.
   * @param size - `preview` for a large view, `thumbnail` for a grid.
   * @param signal - The browser's request: aborting it closes Immich's answer.
   * @returns The picture.
   * @throws UnavailableError with an `ImmichErrorCode`; the signal's own reason once it aborts.
   */
  openStill(assetId: string, size: StillSize, signal?: AbortSignal): Promise<LiveStill>;
  /**
   * Opens a video's playback encoding, whole or a range of it.
   *
   * @param assetId - The video.
   * @param range - The range, or null for all of it. One that isn't two ordered offsets asks for all of it.
   * @param signal - The browser's request: aborting it closes Immich's answer, during the body too.
   * @returns The answer, its body unread.
   * @throws UnavailableError with an `ImmichErrorCode`; the signal's own reason once it aborts.
   */
  openClip(assetId: string, range: ClipRange | null, signal?: AbortSignal): Promise<LiveClip>;
}

/** One live call: its abort, which the browser's request and its time limits share, and the place it holds. */
class Call {
  readonly #controller = new AbortController();
  readonly #outer: AbortSignal | undefined;
  readonly #leave = () => {
    this.#controller.abort(this.#outer?.reason);
  };
  #release: () => void = () => undefined;

  /**
   * Creates the call.
   *
   * @param outer - The browser's request, if it has one.
   */
  constructor(outer: AbortSignal | undefined) {
    this.#outer = outer;
    if (outer?.aborted === true) this.#leave();
    else outer?.addEventListener("abort", this.#leave, { once: true });
  }

  /**
   * The call's own signal.
   *
   * @returns It; it aborts when the browser leaves, a time limit passes, or the call fails.
   */
  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  /**
   * Whether the browser left.
   *
   * @returns True once its request is aborted.
   */
  get left(): boolean {
    return this.#outer?.aborted === true;
  }

  /**
   * Keeps the call's place until the call ends.
   *
   * @param release - Gives the place back.
   */
  hold(release: () => void): void {
    this.#release = release;
  }

  /**
   * Runs a step, aborting the call once the step's time is up.
   *
   * @param ms - The time.
   * @param step - The step, which the call's signal stops.
   * @returns What the step gives.
   */
  async within<T>(ms: number, step: () => Promise<T>): Promise<T> {
    const timer = setTimeout(() => {
      this.#controller.abort(failure("immich_unreachable"));
    }, ms);
    try {
      return await step();
    } finally {
      clearTimeout(timer);
    }
  }

  /** Ends the call once its answer is read: the place goes to the next. */
  finish(): void {
    this.#outer?.removeEventListener("abort", this.#leave);
    this.#release();
  }

  /**
   * Ends the call early, closing Immich's answer.
   *
   * @param reason - Why.
   */
  stop(reason: unknown): void {
    this.finish();
    this.#controller.abort(reason);
  }

  /**
   * Ends the call early for a failure.
   *
   * @param error - Why.
   * @returns The error for the caller.
   * @throws The browser's own reason, when it left.
   */
  fail(error: unknown): UnavailableError {
    const told =
      error instanceof UnavailableError
        ? error
        : Object.assign(
            failure(
              error instanceof BodyTooLargeError ? "immich_bad_response" : "immich_unreachable",
            ),
            { cause: error },
          );
    this.stop(told);
    this.#outer?.throwIfAborted();
    return told;
  }
}

/**
 * The live calls over a client's requests.
 *
 * @param send - Sends a request.
 * @param gate - The server's gate.
 * @returns The calls.
 */
export function liveCalls(send: LiveSend, gate: LiveGate): LiveCalls {
  const { limits } = gate;

  /**
   * Takes a place and asks Immich, both within their time limits, and notes whether it answered.
   *
   * @param places - The stills' or the clips' places.
   * @param call - The call, which holds the place.
   * @param path - The path under `/api`.
   * @param request - The headers.
   * @param begin - Reads what the caller needs of the answer before the time limit ends.
   * @returns What `begin` gives.
   */
  async function ask<T>(
    places: Places,
    call: Call,
    path: string,
    request: LiveRequest,
    begin: (response: Response) => T | Promise<T>,
  ): Promise<T> {
    gate.check();
    call.hold(await call.within(limits.waitMs, () => places.take(call.signal)));
    // Again, since Immich may have gone quiet during the wait.
    gate.check();
    return call.within(limits.answerMs, async () => {
      let response: Response;
      try {
        response = await send(path, request, call.signal);
      } catch (error) {
        if (!(error instanceof NoAnswerError)) gate.answered();
        // A browser that left says nothing about Immich.
        else if (!call.left) gate.silent();
        throw error;
      }
      gate.answered();
      return begin(response);
    });
  }

  return {
    openStill: async (assetId, size, signal) => {
      const call = new Call(signal);
      try {
        const response = await ask(
          gate.stills,
          call,
          `/assets/${encodeURIComponent(assetId)}/thumbnail?size=${size}`,
          { headers: { accept: "image/*", "accept-encoding": "identity" } },
          (answer) => answer,
        );
        const declared = declaredLength(response);
        if (response.status !== 200 || (declared ?? 0) > MAX_STILL_BYTES) {
          throw failure("immich_bad_response");
        }
        const bytes = await call.within(limits.stillMs, () =>
          readCappedBytes(response, MAX_STILL_BYTES),
        );
        // A picture cut short would be kept by the browser for a year.
        if (declared !== null && declared !== bytes.byteLength) throw failure("immich_unreachable");
        // SVG and HTML, which can run scripts, and formats browsers may not draw, are none of these.
        const type = sniffImage(bytes);
        if (type === null) throw unreadable(response);
        call.finish();
        return { bytes, contentType: STILL_TYPES[type] };
      } catch (error) {
        throw call.fail(error);
      }
    },

    openClip: async (assetId, range, signal) => {
      const call = new Call(signal);
      try {
        const asked = rangeHeader(range);
        return await ask(
          gate.clips,
          call,
          `/assets/${encodeURIComponent(assetId)}/video/playback`,
          {
            headers: {
              accept: "video/*",
              // A range of a compressed body would be a range of something else.
              "accept-encoding": "identity",
              ...(asked === null ? {} : { range: asked }),
            },
            ...(asked === null ? {} : { accepts: isPastEnd }),
          },
          (response) => openedClip(response, asked === null ? null : range, call, limits.bytesMs),
        );
      } catch (error) {
        throw call.fail(error);
      }
    },
  };
}

/**
 * A range as the header sent, written again from its numbers so nothing of the browser's own header goes on.
 *
 * @param range - The range.
 * @returns The header; null for none, or for one that isn't two ordered offsets, which may be ignored (RFC 9110,
 *   Section 14.2).
 */
function rangeHeader(range: ClipRange | null): string | null {
  if (range === null) return null;
  const whole = (value: number) => Number.isSafeInteger(value) && value >= 0;
  if ("last" in range) return whole(range.last) ? `bytes=-${String(range.last)}` : null;
  const { start, end } = range;
  if (!whole(start) || (end !== null && (!whole(end) || end < start))) return null;
  return `bytes=${String(start)}-${end === null ? "" : String(end)}`;
}

/**
 * The body's length as the answer declares it.
 *
 * @param response - The answer.
 * @returns The bytes; null when it doesn't say, or when it was compressed all the same, so the length isn't the body's.
 */
function declaredLength(response: Response): number | null {
  const length = response.headers.get("content-length") ?? "";
  return /^\d+$/.test(length) && !isEncoded(response) ? Number(length) : null;
}

/**
 * Whether an answer was compressed although that wasn't asked for, as a proxy might.
 *
 * @param response - The answer.
 * @returns True for any encoding.
 */
function isEncoded(response: Response): boolean {
  return (response.headers.get("content-encoding") ?? "identity").toLowerCase() !== "identity";
}

/**
 * The error for an answer that isn't a picture or a clip.
 *
 * @param response - The answer.
 * @returns NotImmichError for a web page, which Immich never sends for either.
 */
function unreadable(response: Response): UnavailableError {
  const type = response.headers.get("content-type") ?? "";
  return /^text\/html\b/i.test(type) ? new NotImmichError() : failure("immich_bad_response");
}

/**
 * Whether an answer says the range lies past the clip's end. A proxy says so with a 416. Immich itself turns that into
 * its own error, a 500 in 2.0 and a 404 in 3.3, and leaves the header that gives the clip's length.
 *
 * @param response - The answer to a range.
 * @returns True when it does.
 */
function isPastEnd(response: Response): boolean {
  return response.status === 416 || UNSATISFIED.test(response.headers.get("content-range") ?? "");
}

/** The `Content-Range` of an answer without the range asked for, which gives only the whole length. */
const UNSATISFIED = /^bytes \*\/(\d+)$/;

/**
 * Checks a clip's answer against what was asked for, and opens its body.
 *
 * @param response - The answer: a 2xx, or one saying the range lies past the end.
 * @param range - The range sent, or null.
 * @param call - The call, which the body ends.
 * @param bytesMs - The wait for the body's next bytes.
 * @returns The clip.
 * @throws UnavailableError `immich_bad_response` for anything but the clip or the range asked for.
 */
async function openedClip(
  response: Response,
  range: ClipRange | null,
  call: Call,
  bytesMs: number,
): Promise<LiveClip> {
  const described = response.headers.get("content-range") ?? "";
  if (range !== null && isPastEnd(response)) {
    void response.body?.cancel().catch(() => undefined);
    call.finish();
    const size = UNSATISFIED.exec(described)?.[1];
    return { status: 416, size: size === undefined ? null : Number(size) };
  }
  // A sign-in page or several ranges in one body are refused by their own type; a clip's bytes are then checked too.
  const isVideo = /^(?:video\/|application\/octet-stream\b)/i.test(
    response.headers.get("content-type") ?? "",
  );
  if (!isVideo || isEncoded(response) || response.body === null) throw unreadable(response);
  const declared = declaredLength(response);
  if (response.status === 200) {
    if ((declared ?? 0) > MAX_CLIP_BYTES) throw failure("immich_bad_response");
    const body = await clipBody(response.body, declared, true, call, bytesMs);
    return { status: 200, contentType: "video/mp4", size: declared, body };
  }
  const part = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(described);
  if (response.status !== 206 || range === null || part === null) {
    throw failure("immich_bad_response");
  }
  const [start = 0, end = 0, size = 0] = part.slice(1).map(Number);
  // What a browser is told it gets must be what it asked for, or it would join the wrong pieces. The end may come
  // sooner, as a server may send less of a range than was asked for.
  const first = "last" in range ? Math.max(0, size - range.last) : range.start;
  const last = "last" in range ? size - 1 : Math.min(range.end ?? size - 1, size - 1);
  const length = end - start + 1;
  if (
    start !== first ||
    end < start ||
    end > last ||
    size > MAX_CLIP_BYTES ||
    (declared !== null && declared !== length)
  ) {
    throw failure("immich_bad_response");
  }
  const body = await clipBody(response.body, length, start === 0, call, bytesMs);
  return { status: 206, contentType: "video/mp4", start, end, size, body };
}

/**
 * A clip's body as it's passed on: read from Immich only as fast as it's taken, its length checked, and its start
 * checked to be an MP4 by its `ftyp` box rather than by the type Immich sends.
 *
 * @param upstream - Immich's body.
 * @param expected - Its length, or null when Immich didn't say.
 * @param fromStart - Whether it holds the clip's first bytes.
 * @param call - The call, ended with the body.
 * @param bytesMs - The wait for the next bytes.
 * @returns The body.
 * @throws UnavailableError `immich_bad_response` for a clip that isn't an MP4.
 */
async function clipBody(
  upstream: ReadableStream<Uint8Array>,
  expected: number | null,
  fromStart: boolean,
  call: Call,
  bytesMs: number,
): Promise<ReadableStream<Uint8Array>> {
  const reader = upstream.getReader();
  const held: Uint8Array[] = [];
  // Safari first asks for two bytes, which are too few to check; the range it asks for next is checked.
  if (fromStart && (expected ?? 8) >= 8) {
    let head = new Uint8Array();
    while (head.byteLength < 8) {
      const { value } = await reader.read();
      if (value === undefined) break;
      held.push(value);
      head = Uint8Array.from([...head, ...value.subarray(0, 8)]);
    }
    if (new TextDecoder().decode(head.subarray(4, 8)) !== "ftyp") {
      throw failure("immich_bad_response");
    }
  }
  call.signal.throwIfAborted();
  let sent = 0;
  return new ReadableStream<Uint8Array>(
    {
      start: (controller) => {
        // Every early end comes through here, the browser leaving between two reads included.
        call.signal.addEventListener(
          "abort",
          () => {
            call.finish();
            void reader.cancel().catch(() => undefined);
            controller.error(call.signal.reason);
          },
          { once: true },
        );
      },
      pull: async (controller) => {
        try {
          const chunk = held.shift() ?? (await call.within(bytesMs, () => reader.read())).value;
          if (chunk === undefined) {
            if (expected !== null && sent !== expected) throw failure("immich_unreachable");
            call.finish();
            controller.close();
            return;
          }
          sent += chunk.byteLength;
          if (sent > (expected ?? MAX_CLIP_BYTES)) throw failure("immich_bad_response");
          controller.enqueue(chunk);
        } catch (error) {
          throw call.fail(error);
        }
      },
      cancel: (reason) => {
        call.stop(reason);
      },
    },
    // Nothing is read ahead: a player that pauses stops Immich's sending too.
    { highWaterMark: 0 },
  );
}
