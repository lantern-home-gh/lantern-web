// live.ts: one shared photo read from the household that has it, as a screen asks for it: signed, whole, and checked,
// with a limit on how many at once and a short pause while that household doesn't answer.

// LNK-2 (docs/decisions/2168-linked-photos-live.md). The other Lantern usually gets the picture from its own Immich, so
// its limits come first and these leave room for them. The other household chooses the bytes, so they go through the
// same checks as Immich's: a size limit, and a type read from the first bytes and never from a header.

import { problemSchema } from "@app/shared";
import type { Db } from "../db";
import { KeysUnreadableError, NotFoundError, UnavailableError } from "../errors";
import { NoAnswerError, NotImmichError } from "../integrations/immich/failure";
import {
  LiveGate,
  liveCalls,
  type LiveSend,
  type LiveStill,
  type StillSize,
} from "../integrations/immich/live";
import { createLogger } from "../logger";
import { readCappedBytes } from "../net/read-body";
import { linkPrivateKey } from "./keys";
import { fetchLinked, type LinkSendDeps } from "./send";

const logger = createLogger("links");

/** How many of a link's pictures are asked for at once. The sharing side holds the other household to it (media.ts). */
export const LINK_STILLS = 6;

/** What reading a picture needs, and what tests replace. */
export interface LinkedStillDeps extends LinkSendDeps {
  /** The limits; the link's own shared gate by default. */
  readonly gate?: LiveGate;
}

const MESSAGES = {
  link_unreachable: "The other household can't be reached.",
  link_paused: "This household's Lantern can't ask the other one until an admin links them again.",
  link_refused: "The other household refused the request.",
  link_not_found: "The other household doesn't share this photo any more.",
  link_bad_response: "The other household sent something Lantern can't show.",
} as const;

/** Why a linked household's picture can't be shown, as the answer's `code`. */
type LinkPictureCode = keyof typeof MESSAGES;

/**
 * The error for a code.
 *
 * @param code - Why there's no picture.
 * @returns The error to throw.
 */
function failure(code: LinkPictureCode): UnavailableError {
  return new UnavailableError(MESSAGES[code], code);
}

/** Each link's gate, by its id, shared by every picture asked for through it: one household down stops no other. */
const gates = new Map<string, LiveGate>();

/** Why each link can't be asked now, as last logged. */
const outages = new Map<string, LinkPictureCode>();

/**
 * The gate of a link.
 *
 * @param linkId - The link.
 * @returns It.
 */
function gateOf(linkId: string): LiveGate {
  // The answer's time is longer than the 10 seconds the other Lantern gives its Immich, so its own "Immich is down" gets
  // here. Cut off before, that would look like a household that doesn't answer, and pause all its pictures.
  const gate =
    gates.get(linkId) ?? new LiveGate({ stills: LINK_STILLS, waitMs: 20_000, answerMs: 15_000 });
  gates.set(linkId, gate);
  return gate;
}

/**
 * A link, ready to be asked for pictures.
 *
 * @param db - The database client.
 * @param linkId - The link.
 * @param deps - The fetch, the secret, the signing clock, and the limits.
 * @returns Reads one picture: the other household's id for it, the size a screen asked for, and the browser's signal.
 *   It throws NotFoundError when the other household says it doesn't have the photo or share it; UnavailableError, with
 *   one of the codes above, for any other failure; or the signal's own reason once the browser has left.
 * @throws UnavailableError `link_paused` while this household's link key can't be read, or the link waits to be linked
 *   again: the other household would refuse the request, so it's never sent. NotFoundError for a link that's gone.
 * Network calls: one signed GET to the other household's `/api/v1/links/media/:id` for each picture read. Side effects:
 *   a warning in the log, once for an outage and each time for a picture that can't be shown.
 */
export async function askLink(
  db: Db,
  linkId: string,
  deps: LinkedStillDeps = {},
): Promise<(remoteId: string, size: StillSize, signal: AbortSignal) => Promise<LiveStill>> {
  const link = await db.link.findUnique({
    where: { id: linkId },
    select: { peerAddress: true, peerLinkId: true, relinkNeededAt: true },
  });
  if (link === null) throw new NotFoundError("The households aren't linked any more.");
  if (link.relinkNeededAt !== null) throw told(failure("link_paused"), linkId);
  const key = await linkPrivateKey(db, deps).catch((error: unknown) => {
    throw error instanceof KeysUnreadableError ? told(failure("link_paused"), linkId) : error;
  });
  // Signed once it has its place, since a request can wait for one and its signature is good for five minutes.
  const send: LiveSend = async (path, { headers }, signal) => {
    const target = { address: link.peerAddress, path, linkId: link.peerLinkId };
    const answer = await fetchLinked(key, target, { ...deps, headers, signal }).catch(() => {
      throw new NoAnswerError();
    });
    if (answer.ok) return answer;
    throw failure(await codeOf(answer));
  };
  const live = liveCalls(send, deps.gate ?? gateOf(linkId), (remoteId, size) => {
    // A Lantern from before #2168 ignores the size and sends the large one, which shows all the same.
    const query = size === "thumbnail" ? "?size=thumb" : "";
    return `/api/v1/links/media/${encodeURIComponent(remoteId)}${query}`;
  });
  return async (remoteId, size, signal) => {
    try {
      const still = await live.openStill(remoteId, size, signal);
      outages.delete(linkId);
      return still;
    } catch (error) {
      throw error instanceof UnavailableError ? told(error, linkId) : error;
    }
  };
}

/**
 * Why the other household sent no picture.
 *
 * Only its Lantern's own words mean that the photo is gone. A proxy in front of it answers 404 for everything while it's
 * stopped, and a screen told that a photo is missing would report it and not ask again.
 *
 * @param answer - Its answer, besides a 2xx; its body is read.
 * @returns The code.
 */
async function codeOf(answer: Response): Promise<LinkPictureCode> {
  if (answer.status === 401 || answer.status === 403) {
    void answer.body?.cancel().catch(() => undefined);
    return "link_refused";
  }
  let body: unknown = null;
  try {
    body = JSON.parse(new TextDecoder().decode(await readCappedBytes(answer, 64 * 1024)));
  } catch {
    // Not Lantern's answer.
  }
  const code = problemSchema.safeParse(body).data?.code;
  const isGone = code === "not_found" || code === "immich_not_found";
  return answer.status === 404 && isGone ? "link_not_found" : "link_unreachable";
}

/**
 * The error for a picture that didn't come, in a link's own code.
 *
 * Side effects: as {@link askLink}'s.
 *
 * @param cause - The failure, with a code of a link's or, from the shared live calls, of Immich's.
 * @param linkId - The link.
 * @returns NotFoundError for a photo the other household doesn't have or share, or else UnavailableError.
 */
function told(cause: UnavailableError, linkId: string): NotFoundError | UnavailableError {
  const own = cause.code !== undefined && cause.code in MESSAGES;
  // A web page in a picture's place is a proxy's, in front of a Lantern that can't be reached.
  const isPicture = cause.code === "immich_bad_response" && !(cause instanceof NotImmichError);
  const code = own
    ? (cause.code as LinkPictureCode)
    : isPicture
      ? "link_bad_response"
      : "link_unreachable";
  if (code === "link_not_found") {
    outages.delete(linkId);
    return new NotFoundError(MESSAGES[code], code);
  }
  if (code === "link_bad_response") {
    outages.delete(linkId);
    logger.warn({ code, linkId }, "A linked household sent a picture Lantern can't show");
  } else if (outages.get(linkId) !== code) {
    outages.set(linkId, code);
    logger.warn({ code, linkId }, "A linked household can't be asked for pictures");
  }
  return failure(code);
}
