// problem.ts: the shape of every API error, RFC 9457 problem+json with Lantern's `code` and `issues` extensions, and
// the error the typed client throws for one.

import * as z from "zod";

/** The media type of an error response. */
export const PROBLEM_CONTENT_TYPE = "application/problem+json";

/** One field that failed validation, with its path in dot notation (`members.0.name`). */
export const problemIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
  code: z.string(),
});

/**
 * An API error body. `type` is `about:blank` (RFC 9457's generic type); `code` is the machine-readable reason clients
 * branch on, never `title` or `detail` text: `invalid_json`, `validation` (with `issues`), `unauthenticated`,
 * `forbidden`, `not_found`, `conflict`, `unprocessable`, `method_not_allowed`, `internal`, or a more specific code a
 * domain error carries, such as `household_exists`.
 */
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.int().min(100).max(599),
  detail: z.string().optional(),
  code: z.string(),
  issues: z.array(problemIssueSchema).optional(),
});

export type ProblemIssue = z.infer<typeof problemIssueSchema>;
export type Problem = z.infer<typeof problemSchema>;

/** A request that the API answered with a problem+json error, or with a status the client couldn't interpret. */
export class ApiError extends Error {
  readonly problem: Problem;

  /**
   * Wraps a problem in an error.
   *
   * @param problem - The error body the API returned, or one built from the status when it returned none.
   */
  constructor(problem: Problem) {
    super(problem.detail === undefined ? problem.title : `${problem.title}: ${problem.detail}`);
    this.name = "ApiError";
    this.problem = problem;
  }

  /**
   * The HTTP status.
   *
   * @returns The problem's `status`.
   */
  get status(): number {
    return this.problem.status;
  }

  /**
   * The machine-readable reason.
   *
   * @returns The problem's `code`.
   */
  get code(): string {
    return this.problem.code;
  }
}
