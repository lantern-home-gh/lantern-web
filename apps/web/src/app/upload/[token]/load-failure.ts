// load-failure.ts: what a relative's upload page says when it can't read its link: gone for good, or worth another
// try.

import { ApiError } from "@app/shared";

/**
 * Whether a failed read of the link means the link is gone or Lantern couldn't answer. Only a 404 is the link itself;
 * a dropped connection or a server error is worth another try, and reading those as gone sent family away for good.
 *
 * @param error - What the read threw.
 * @returns `gone` for a 404, `unavailable` otherwise.
 */
export function loadFailure(error: unknown): "gone" | "unavailable" {
  return error instanceof ApiError && error.problem.status === 404 ? "gone" : "unavailable";
}
