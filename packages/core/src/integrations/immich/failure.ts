// failure.ts: the errors a call to Immich fails with, each carrying the code Settings, the sync, and the screens word.

import type { ImmichErrorCode } from "@app/shared";
import { UnavailableError } from "../../errors";

const MESSAGES: Record<ImmichErrorCode, string> = {
  immich_unreachable: "Immich can't be reached.",
  immich_unauthorized: "Immich refused the API key, or the key lacks a permission Lantern needs.",
  immich_not_found: "Immich doesn't have that album or photo any more.",
  immich_unsupported: "This Immich server is older than 2.0, which Lantern needs.",
  immich_bad_response: "Immich answered in a way Lantern doesn't understand.",
};

/**
 * The error for a code.
 *
 * @param code - Why the call failed.
 * @returns The error to throw.
 */
export function failure(code: ImmichErrorCode): UnavailableError {
  return new UnavailableError(MESSAGES[code], code);
}

/**
 * `immich_unreachable` because nothing answered: no connection, or no response head in time. A 5xx has the same code
 * but is an answer, and only the lack of one makes the next pictures fail at once rather than wait (live.ts).
 */
export class NoAnswerError extends UnavailableError {
  /** Creates the error. */
  constructor() {
    super(MESSAGES.immich_unreachable, "immich_unreachable");
  }
}

/**
 * `immich_bad_response` because something other than Immich answered at its address, such as the sign-in page of a proxy
 * in front of it: a redirect to another host, or a web page in a picture's place. Lantern can't mend that, unlike an
 * answer of Immich's own that it can't read.
 */
export class NotImmichError extends UnavailableError {
  /** Creates the error. */
  constructor() {
    super(MESSAGES.immich_bad_response, "immich_bad_response");
  }
}
