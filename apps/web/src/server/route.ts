// route.ts: the one wrapper every /api/v1 Route Handler is defined through (SPEC Section 7).

// It checks the method and, for mutations, the request's origin; resolves the principal; parses params, query, and body
// with Zod; calls the handler; and turns what it returns or throws into a JSON or problem+json response. Handlers stay
// thin: they call @app/core and return data.

import {
  DomainError,
  UnauthenticatedError,
  assertPlanAllows,
  fingerprintRequest,
  getDb,
  idempotencyPrincipal,
  recordServerError,
  withIdempotency,
  type DomainErrorKind,
  type Principal,
  type StoredResponse,
} from "@app/core";
import {
  IDEMPOTENCY_KEY_HEADER,
  PROBLEM_CONTENT_TYPE,
  idempotencyKeySchema,
  serverRoutePattern,
  type PlanFeature,
  type Problem,
  type ProblemIssue,
} from "@app/shared";
import type { ZodType } from "zod";
import { logger } from "./logger";
import { resolvePrincipal, type PrincipalResolver } from "./principal";

/** HTTP methods a route can be defined for. */
export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** What a handler receives: the parsed parts of the request and who sent it. */
export interface RouteContext<Body, Query, Params> {
  readonly request: Request;
  readonly principal: Principal;
  /** The JSON body parsed by the `body` schema, or `undefined` when the route has none. */
  readonly body: Body;
  /** The query string parsed by the `query` schema, or `undefined` when the route has none. */
  readonly query: Query;
  /** The dynamic path segments parsed by the `params` schema, or `undefined` when the route has none. */
  readonly params: Params;
}

/** How one route is defined. */
export interface RouteOptions<Body, Query, Params, Result> {
  readonly method: Method;
  /**
   * `public`: anonymous requests are allowed. `required`: a user or a device must be present, or the answer is 401.
   * Everything beyond that (roles, ownership, what a display may do) is decided in @app/core, which throws
   * `ForbiddenError`.
   */
  readonly auth: "public" | "required";
  /** Validates the JSON body. Without it the body is not read. */
  readonly body?: ZodType<Body>;
  /** Validates the query string, given as an object of strings (a repeated key becomes an array). */
  readonly query?: ZodType<Query>;
  /** Validates the dynamic path segments. */
  readonly params?: ZodType<Params>;
  /**
   * The answer holds a show-once secret (a new token, link, or code), so no outcome is kept for an `Idempotency-Key`:
   * a stored one kept the secret in plain text for a week, though Lantern keeps only its hash (#1355). The key is
   * ignored instead, and a repeat makes another, which can be revoked like any.
   */
  readonly secretResponse?: boolean;
  /**
   * The feature of the household's plan the route belongs to (HOST-1): on the free plan, which leaves it out, every
   * request is refused with 403 `not_in_plan` before anything else is read.
   */
  readonly plan?: PlanFeature;
  /** Returns the response body (sent as JSON with status 200), or a `Response` for anything else. */
  readonly handler: (
    context: RouteContext<Body, Query, Params>,
  ) => Result | Response | Promise<Result | Response>;
}

/**
 * The second argument Next.js passes to a Route Handler. A route without dynamic segments gets no `params` (Next.js 16
 * passes `undefined`), so every read of it allows for that (#1501).
 */
export interface NextRouteContext {
  readonly params?: Promise<Record<string, string | string[] | undefined>>;
}

/** A Route Handler, ready to be exported as `GET`, `POST`, and so on from a `route.ts`. */
export type RouteHandler = (request: Request, context: NextRouteContext) => Promise<Response>;

/** What the wrapper depends on; tests replace the principal resolvers and the database. */
export interface RouteDependencies {
  readonly resolvers?: readonly PrincipalResolver[];
  /** The database the idempotency keys live in; defaults to the shared client. */
  readonly db?: () => ReturnType<typeof getDb>;
}

/** Methods that change state, and so must come from this origin when the request carries cookies. */
const MUTATIONS: ReadonlySet<Method> = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/** Reason phrases for the statuses the wrapper produces. */
const TITLES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  413: "Content Too Large",
  422: "Unprocessable Content",
  500: "Internal Server Error",
  502: "Bad Gateway",
};

/** Status and default code for each kind of domain error. */
const DOMAIN_STATUS: Readonly<Record<DomainErrorKind, { status: number; code: string }>> = {
  unauthenticated: { status: 401, code: "unauthenticated" },
  forbidden: { status: 403, code: "forbidden" },
  not_found: { status: 404, code: "not_found" },
  conflict: { status: 409, code: "conflict" },
  validation_failed: { status: 422, code: "unprocessable" },
  unavailable: { status: 502, code: "upstream_unavailable" },
};

/** Thrown inside the wrapper for a request it rejects before, or instead of, calling the handler. */
class RequestProblem extends Error {
  readonly problem: Problem;

  constructor(status: number, code: string, detail: string, issues?: ProblemIssue[]) {
    super(detail);
    this.problem = {
      type: "about:blank",
      title: TITLES[status] ?? "Error",
      status,
      detail,
      code,
      ...(issues === undefined ? {} : { issues }),
    };
  }
}

/**
 * The most a JSON body may be: far above any form Lantern sends, and small enough that a crafted one, sent to a public
 * route such as `/app-tokens` or `/setup/check`, can't fill the web process's memory (#1356). Routes that take files
 * read their own bodies, with their own limits.
 */
const MAX_JSON_BODY = 1024 * 1024;

/**
 * A request's body as text, at most {@link MAX_JSON_BODY} bytes: a declared length over it is refused before reading,
 * and a body that runs past it while streaming is cut off there rather than buffered whole.
 *
 * @param request - The request.
 * @returns The body's text.
 * @throws RequestProblem 413 `body_too_large`.
 */
async function readBodyText(request: Request): Promise<string> {
  const tooLarge = () =>
    new RequestProblem(
      413,
      "body_too_large",
      "The request body is larger than this route accepts.",
    );
  if (Number(request.headers.get("content-length") ?? "0") > MAX_JSON_BODY) throw tooLarge();
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_JSON_BODY) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Defines a Route Handler.
 *
 * Order of checks: method, origin (mutations with cookies only), principal, `auth`, params, query, body, handler.
 * The first failure answers with problem+json: 400 for a body that isn't JSON or input a schema rejects (with
 * `issues`), 401 when `auth` is `required` and nobody is signed in, 403 for a cross-origin mutation, and the status of
 * any `DomainError` the handler throws (401, 403, 404, 409, 422) with its message as `detail`. Any other error is
 * logged and answered with a bare 500. Every response carries `Cache-Control: no-store`.
 *
 * A mutation from a signed-in person or a paired display may carry an `Idempotency-Key` (SPEC Section 7). The first
 * request with a key runs and its outcome (any status under 500) is stored for 7 days; a later request with the same
 * key from the same principal gets the stored answer without running again, and one with a different body gets 422
 * `idempotency_mismatch`. A duplicate sent while the first is still running gets 422 `idempotency_pending`, which the
 * offline queue retries; a placeholder whose run has gone stale is taken over
 * (docs/decisions/1340-keyed-writes-outside-a-transaction.md). Anonymous requests can't keep a key.
 *
 * @param options - The method, auth requirement, schemas, and handler.
 * @param dependencies - Principal resolvers to use instead of the real ones; for tests.
 * @returns The handler to export from `route.ts`.
 */
export function defineRoute<
  Body = undefined,
  Query = undefined,
  Params = undefined,
  Result = unknown,
>(
  options: RouteOptions<Body, Query, Params, Result>,
  dependencies: RouteDependencies = {},
): RouteHandler {
  return async (request, context) => {
    // Logged as its pattern, never its values: some paths are themselves a capability, such as an upload link's (#1355).
    const logPath = routePattern(
      new URL(request.url).pathname,
      (await context.params?.catch(() => ({}))) ?? {},
    );
    // A 5xx produced inside the idempotent run is handed out from here instead of being stored, and so is a 409
    // `retry`: a transaction that lost a race says nothing about the request, and storing it would answer every retry
    // of that key with the same conflict, so a queued write could never land (#219).
    const unstored: { response: Response | null; retry: boolean } = {
      response: null,
      retry: false,
    };
    try {
      // HEAD is GET without a body: Next.js answers it with the GET handler and advertises it, so it isn't refused.
      const method = request.method === "HEAD" ? "GET" : request.method;
      if (method !== options.method) {
        throw new RequestProblem(
          405,
          "method_not_allowed",
          `This route answers ${options.method} requests.`,
        );
      }
      if (MUTATIONS.has(options.method)) checkOrigin(request);
      if (options.plan !== undefined) assertPlanAllows(options.plan);

      const principal = await resolvePrincipal(request, dependencies.resolvers);
      if (options.auth === "required" && principal.kind === "anonymous") {
        throw new UnauthenticatedError("Sign in, or pair this display, first.");
      }

      const text = options.body === undefined ? "" : await readBodyText(request);
      const handle = async (): Promise<Response> => {
        try {
          const params = parse("params", options.params, await context.params);
          const query = parse("query", options.query, readQuery(request));
          const body =
            options.body === undefined
              ? (undefined as Body)
              : parse("body", options.body, readJson(text));
          const result = await options.handler({ request, principal, body, query, params });
          return result instanceof Response ? result : json(result);
        } catch (error) {
          if (error instanceof DomainError && error.kind === "conflict" && error.code === "retry") {
            unstored.retry = true;
          }
          return toResponse(error, request, logPath);
        }
      };

      const scope = idempotencyScope(request, principal, text);
      if (scope === null || !MUTATIONS.has(options.method) || options.secretResponse === true) {
        return await handle();
      }
      const db = dependencies.db ?? getDb;
      const { response } = await withIdempotency(
        db(),
        scope,
        async () => {
          const fresh = await handle();
          // A 5xx or a lost race is not an outcome: the placeholder is removed and the client's retry runs the
          // mutation again.
          if (fresh.status >= 500 || unstored.retry) {
            unstored.response = fresh;
            return null;
          }
          return toStored(fresh);
        },
        { logger },
      );
      if (response === null) return unstored.response ?? problemResponse(INTERNAL);
      return fromStored(response);
    } catch (error) {
      return toResponse(error, request, logPath);
    }
  };
}

/** A 500 problem, for the one path that has no error object to build it from. */
const INTERNAL: Problem = {
  type: "about:blank",
  title: "Internal Server Error",
  status: 500,
  code: "internal",
};

/**
 * The idempotency scope of a request, when it has one.
 *
 * @param request - The request.
 * @param principal - Who sends it.
 * @param body - The raw body text, part of the fingerprint.
 * @returns The scope, or `null` without a key or for an anonymous request.
 * @throws {RequestProblem} 400 for a key that is empty or too long.
 */
function idempotencyScope(
  request: Request,
  principal: Principal,
  body: string,
): Parameters<typeof withIdempotency>[1] | null {
  const header = request.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (header === null) return null;
  const principalId = idempotencyPrincipal(principal);
  if (principalId === null) return null;
  const key = idempotencyKeySchema.safeParse(header);
  if (!key.success) {
    throw new RequestProblem(400, "validation", "The Idempotency-Key header isn't usable.");
  }
  const url = new URL(request.url);
  return {
    principalId,
    key: key.data,
    requestHash: fingerprintRequest(request.method, `${url.pathname}${url.search}`, body),
  };
}

/**
 * What of a response is stored for a replay.
 *
 * @param response - A fresh response; its body is consumed.
 * @returns The status, content type, and JSON body (`null` for an empty one).
 */
async function toStored(response: Response): Promise<StoredResponse> {
  const text = await response.text();
  return {
    status: response.status,
    contentType: response.headers.get("Content-Type"),
    body: text === "" ? null : (JSON.parse(text) as unknown),
  };
}

/**
 * The response for a stored outcome, fresh or replayed.
 *
 * @param stored - The outcome.
 * @returns A response with the stored status, content type, and body, uncacheable.
 */
function fromStored(stored: StoredResponse): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (stored.contentType !== null) headers["Content-Type"] = stored.contentType;
  return new Response(stored.body === null ? null : JSON.stringify(stored.body), {
    status: stored.status,
    headers,
  });
}

/**
 * A JSON response for a handler that needs a status other than 200, such as 201 for a created record.
 *
 * @param body - Serialized with `JSON.stringify`, so Temporal values become their ISO strings.
 * @param status - The HTTP status; defaults to 200.
 * @returns The response, uncacheable.
 */
export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * An empty 204 response, for deletes.
 *
 * @returns The response, uncacheable.
 */
export function noContent(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

/**
 * A problem+json response.
 *
 * @param problem - The error body.
 * @returns The response, with the problem's status and media type, uncacheable.
 */
export function problemResponse(problem: Problem): Response {
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: { "Content-Type": PROBLEM_CONTENT_TYPE, "Cache-Control": "no-store" },
  });
}

/**
 * Rejects a cross-origin mutation (SPEC Section 10). Browsers attach cookies to requests other sites make, so a
 * request that carries cookies must come from this site. Browsers send `Origin` on every cross-origin request and on
 * every POST, so a mismatch is conclusive; when it's missing, `Sec-Fetch-Site` (sent by browsers, not by other
 * clients) still tells a cross-site request apart. A request without cookies can't ride on a session, so it passes:
 * that keeps `curl` and the admin CLI working.
 *
 * The request's own origin (from the `Host` the browser sent) and `APP_BASE_URL`'s origin are both accepted, because
 * the app may be reached directly or through the proxy that serves the public URL.
 *
 * @param request - A mutation.
 * @throws {RequestProblem} 403 when the request comes from another origin.
 */
function checkOrigin(request: Request): void {
  if (!request.headers.has("cookie")) return;
  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (!allowedOrigins(request).has(origin)) {
      throw new RequestProblem(403, "forbidden", "Requests from other origins aren't allowed.");
    }
    return;
  }
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    throw new RequestProblem(403, "forbidden", "Requests from other origins aren't allowed.");
  }
}

/**
 * The origins a browser may send mutations from.
 *
 * @param request - The request, for its own origin.
 * @returns Its origin, plus `APP_BASE_URL`'s when that is set and is a URL.
 */
function allowedOrigins(request: Request): Set<string> {
  const origins = new Set([new URL(request.url).origin]);
  const base = process.env.APP_BASE_URL;
  if (base !== undefined && base !== "" && URL.canParse(base)) origins.add(new URL(base).origin);
  return origins;
}

/**
 * Reads the query string as an object, so a Zod object schema can validate it.
 *
 * @param request - The request.
 * @returns One string per key, or an array when the key repeats (`?members=a&members=b`).
 */
function readQuery(request: Request): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of new URL(request.url).searchParams) {
    const existing = query[key];
    query[key] =
      existing === undefined
        ? value
        : Array.isArray(existing)
          ? [...existing, value]
          : [existing, value];
  }
  return query;
}

/**
 * Reads the body as JSON.
 *
 * @param text - The raw body.
 * @returns The parsed value, or `undefined` for an empty body (which the body schema then rejects).
 * @throws {RequestProblem} 400 when the body isn't JSON.
 */
function readJson(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new RequestProblem(400, "invalid_json", "The request body isn't valid JSON.");
  }
}

/**
 * Validates one part of the request.
 *
 * @param part - Which part, for the issue paths (`query.echo`).
 * @param schema - Its schema; without one the part is `undefined`.
 * @param value - The raw value.
 * @returns The parsed value.
 * @throws {RequestProblem} 400 with the issues when the schema rejects the value.
 */
function parse<T>(
  part: "params" | "query" | "body",
  schema: ZodType<T> | undefined,
  value: unknown,
): T {
  if (schema === undefined) return undefined as T;
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue): ProblemIssue => ({
    path: [part, ...issue.path.map(String)].join("."),
    message: issue.message,
    code: issue.code,
  }));
  throw new RequestProblem(400, "validation", `The ${part} failed validation.`, issues);
}

/**
 * Turns anything thrown into the response for it.
 *
 * Side effects: logs unexpected errors, with the method and the route's pattern but never the body, the headers, or the
 * path's values, and keeps an error report. An error that is the request's own abort does neither.
 *
 * @param error - What was thrown.
 * @param request - The request, for the log line.
 * @param logPath - The path with its parameters named, from {@link routePattern}.
 * @returns A problem+json response.
 */
function toResponse(error: unknown, request: Request, logPath: string): Response {
  if (error instanceof RequestProblem) return problemResponse(error.problem);
  // The browser left, and what the handler was doing for it stopped with its signal. Nobody reads this answer and
  // nothing went wrong, so it's neither logged nor reported: a closed tab stops every picture it was waiting for.
  if (request.signal.aborted && error === request.signal.reason) return problemResponse(INTERNAL);
  if (error instanceof DomainError) {
    const { status, code } = DOMAIN_STATUS[error.kind];
    return problemResponse({
      type: "about:blank",
      title: TITLES[status] ?? "Error",
      status,
      detail: error.message,
      code: error.code ?? code,
    });
  }
  // A ZodError here comes from the handler, not from the request: a bug, so it's a 500 like any other.
  logger.error(
    { err: error, method: request.method, path: logPath },
    "Unhandled error in a route handler",
  );
  // Kept as an error report while the household sends them (TEL-3), never awaited by the answer, and never failing it.
  void recordServerError(getDb, error, serverRoutePattern(logPath));
  return problemResponse({
    type: "about:blank",
    title: "Internal Server Error",
    status: 500,
    code: "internal",
  });
}

/**
 * A path with each dynamic segment replaced by its parameter's name, such as `/api/v1/upload/:token`.
 *
 * @param pathname - The request's path.
 * @param params - Next.js's parameters for it, decoded.
 * @returns The route's pattern.
 */
function routePattern(
  pathname: string,
  params: Readonly<Record<string, string | string[] | undefined>>,
): string {
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(params)) {
    for (const one of [value ?? []].flat()) names.set(one, name);
  }
  return pathname
    .split("/")
    .map((segment) => {
      let decoded = segment;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        // Malformed escapes stay as sent; such a segment matches no parameter.
      }
      const name = names.get(decoded) ?? names.get(segment);
      return segment === "" || name === undefined ? segment : `:${name}`;
    })
    .join("/");
}
