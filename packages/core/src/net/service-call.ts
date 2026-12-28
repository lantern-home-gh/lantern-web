// service-call.ts: calls to a service at an admin's own address (list sync's and recipe import's), with a timeout, a
// size cap, no redirects, and every failure as one of the caller's error codes.

// The address is an admin's own: its callers' clients fetch it through serviceFetch (guarded-fetch.ts), trusted on a
// self-hosted install and through the SSRF guard on a hosted one (SPEC Section 10). Redirects are refused either way,
// so a token never goes to another host.

import * as z from "zod";
import { UnavailableError } from "../errors";
import { BodyTooLargeError, readCappedBytes } from "./read-body";

const TIMEOUT_MS = 15_000;

/** The largest answer read: Home Assistant's states for a large home run to a few megabytes. */
const MAX_BYTES = 8 * 1024 * 1024;

/** A request: GET without a body, and a method of its own for the rest. */
export interface JsonRequest {
  readonly method?: "GET" | "POST" | "PUT" | "DELETE";
  readonly body?: unknown;
}

/** Calls a path on the service, answering its JSON, or undefined for an empty answer such as a 204. */
export type JsonCall = (path: string, request?: JsonRequest) => Promise<unknown>;

/** The codes a caller's failures carry: list sync's `sync_*`, or recipe import's `box_*`. */
export interface ServiceCodes {
  /** A network failure, a timeout, or a 5xx. */
  readonly unreachable: string;
  /** 401 or 403. */
  readonly unauthorized: string;
  /** 404. */
  readonly notFound: string;
  /** Any other status, or an answer over its cap or out of shape. */
  readonly badResponse: string;
}

/** List sync's codes (`LIST_SYNC_ERROR_CODES`), the callers' default. */
export const SYNC_CODES: ServiceCodes = {
  unreachable: "sync_unreachable",
  unauthorized: "sync_unauthorized",
  notFound: "sync_not_found",
  badResponse: "sync_bad_response",
};

/**
 * A caller for one service.
 *
 * @param base - The service's address, without a trailing slash.
 * @param headers - The headers every request sends: its token.
 * @param service - Its name, for the errors' messages.
 * @param doFetch - The fetch.
 * @param codes - The codes its failures carry; list sync's by default.
 * @returns The caller. It throws `UnavailableError` with `codes.unreachable` for a network failure, a timeout, or a
 *   5xx; `codes.unauthorized` for 401 or 403; `codes.notFound` for 404; and `codes.badResponse` for any other status
 *   or an answer over 8 MB or that isn't JSON. Network calls: one request per call.
 */
export function jsonCaller(
  base: string,
  headers: Readonly<Record<string, string>>,
  service: string,
  doFetch: typeof fetch,
  codes: ServiceCodes = SYNC_CODES,
): JsonCall {
  return async (path, request = {}) => {
    const text = new TextDecoder().decode(
      await send(
        base,
        path,
        request,
        { ...headers, Accept: "application/json" },
        service,
        doFetch,
        codes,
        MAX_BYTES,
      ),
    );
    if (text.trim() === "") return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new UnavailableError(`${service}'s answer can't be read.`, codes.badResponse);
    }
  };
}

/**
 * A caller for a service's files, such as a recipe's photo.
 *
 * @param base - The service's address, without a trailing slash.
 * @param headers - The headers every request sends: its token.
 * @param service - Its name, for the errors' messages.
 * @param doFetch - The fetch.
 * @param codes - The codes its failures carry.
 * @param limit - The largest file read.
 * @returns The caller, answering a path's bytes; failures as for {@link jsonCaller}, a file over the limit too.
 *   Network calls: one GET per call.
 */
export function bytesCaller(
  base: string,
  headers: Readonly<Record<string, string>>,
  service: string,
  doFetch: typeof fetch,
  codes: ServiceCodes,
  limit: number,
): (path: string) => Promise<Uint8Array> {
  return (path) =>
    send(base, path, {}, { ...headers, Accept: "*/*" }, service, doFetch, codes, limit);
}

/**
 * One request, its answer read whole within the limit.
 *
 * @param base - The service's address.
 * @param path - The path, with any query.
 * @param request - Its method and body.
 * @param headers - The token's headers, and what the answer may be (`Accept`).
 * @param service - The service's name.
 * @param doFetch - The fetch.
 * @param codes - The failures' codes.
 * @param limit - The largest answer read.
 * @returns The answer's bytes.
 * @throws UnavailableError with one of `codes`.
 */
async function send(
  base: string,
  path: string,
  request: JsonRequest,
  headers: Readonly<Record<string, string>>,
  service: string,
  doFetch: typeof fetch,
  codes: ServiceCodes,
  limit: number,
): Promise<Uint8Array> {
  const method = request.method ?? (request.body === undefined ? "GET" : "POST");
  let response: Response;
  try {
    response = await doFetch(`${base}${path}`, {
      method,
      headers: {
        ...headers,
        ...(request.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new UnavailableError(`${service} can't be reached.`, codes.unreachable);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401 || response.status === 403) {
      throw new UnavailableError(`${service} refused the token.`, codes.unauthorized);
    }
    if (response.status === 404) {
      throw new UnavailableError(`${service} can't find it.`, codes.notFound);
    }
    throw new UnavailableError(
      `${service} answered ${String(response.status)}.`,
      response.status >= 500 ? codes.unreachable : codes.badResponse,
    );
  }
  try {
    return await readCappedBytes(response, limit);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      throw new UnavailableError(`${service}'s answer is too large.`, codes.badResponse);
    }
    // The body stopped arriving: a timeout or a dropped connection.
    throw new UnavailableError(`${service} can't be reached.`, codes.unreachable);
  }
}

/**
 * A service's answer read through its schema.
 *
 * @param schema - What the answer should be.
 * @param value - The answer.
 * @param service - The service's name, for the error's message.
 * @param codes - The codes its failures carry; list sync's by default.
 * @returns The parsed answer.
 * @throws UnavailableError with `codes.badResponse` for an answer out of shape.
 */
export function readAnswer<T>(
  schema: z.ZodType<T>,
  value: unknown,
  service: string,
  codes: ServiceCodes = SYNC_CODES,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new UnavailableError(`${service}'s answer can't be read.`, codes.badResponse);
  }
  return parsed.data;
}
