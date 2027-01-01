// failure.ts: the errors a call to the storage bucket fails with, each with a code to branch on and words an admin can
// act on.

import { UnavailableError } from "../../errors";

/** Why a call failed. */
export type S3ErrorCode =
  "s3_unreachable" | "s3_unauthorized" | "s3_no_bucket" | "s3_wrong_region" | "s3_bad_response";

const MESSAGES: Record<S3ErrorCode, string> = {
  s3_unreachable: "The storage bucket can't be reached.",
  // A wrong clock is refused just as a wrong key is, and nothing else would point an admin to it.
  s3_unauthorized:
    "The storage bucket refused Lantern's key. Check APP_S3_ACCESS_KEY_ID and APP_S3_SECRET_ACCESS_KEY, that the key may read and write in this bucket, and that the server's clock is right.",
  s3_no_bucket: "The storage bucket doesn't exist. Check APP_S3_BUCKET and APP_S3_ENDPOINT.",
  s3_wrong_region: "The storage bucket is in another region. Check APP_S3_REGION.",
  s3_bad_response: "The storage bucket answered in a way Lantern doesn't understand.",
};

/** A call to the bucket that failed. Nothing about it says that an object is missing. */
export class S3Error extends UnavailableError {
  declare readonly code: S3ErrorCode;

  /**
   * Creates the error.
   *
   * @param code - Why the call failed.
   * @param detail - What the service or the connection named, such as `503 SlowDown`. Never more of an answer than its
   *   status and code: some services' errors repeat the key's id and the whole signed request.
   */
  constructor(code: S3ErrorCode, detail?: string) {
    super(detail === undefined ? MESSAGES[code] : `${MESSAGES[code]} (${detail})`, code);
  }
}
