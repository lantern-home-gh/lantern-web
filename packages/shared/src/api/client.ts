// client.ts: the typed fetch client every screen uses for /api/v1: builds the URL, sends JSON or a file, parses the
// response with the endpoint's Zod schema (so Temporal values arrive decoded), and throws ApiError on a problem+json one.

import type { ZodType } from "zod";
import { API_BASE_PATH } from "../constants";
import { ApiError, PROBLEM_CONTENT_TYPE, problemSchema, type Problem } from "../problem";

/**
 * Where the API is when it isn't the page's own origin, and the token that proves who is asking: the mobile app's
 * bundle, which runs at the app's origin and holds an app token instead of a session cookie
 * (docs/decisions/979-app-bundle.md).
 */
export interface ApiEndpoint {
  /** The household's server, such as `https://lantern.example.com`, without a trailing slash. */
  readonly baseUrl: string;
  /** The app token, sent as `Authorization: Bearer`. */
  readonly token: () => string;
}

/** The endpoint every request uses unless it names its own; `null` on the web, where the page's origin is the API's. */
let currentEndpoint: ApiEndpoint | null = null;

/**
 * Points every request at a server of the caller's choosing, with its token; `null` goes back to the page's origin.
 *
 * @param endpoint - The server and token, or `null`.
 */
export function setApiEndpoint(endpoint: ApiEndpoint | null): void {
  currentEndpoint = endpoint;
}

/**
 * The endpoint set by {@link setApiEndpoint}.
 *
 * @returns It, or `null` on the web.
 */
export function apiEndpoint(): ApiEndpoint | null {
  return currentEndpoint;
}

/** HTTP methods the API uses. */
export type ApiMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** Options of one request. */
export interface ApiRequest {
  /** Defaults to GET. */
  readonly method?: ApiMethod;
  /** Sent as JSON. */
  readonly body?: unknown;
  /** Sent as it is, with its own type, instead of a JSON body: an upload. */
  readonly file?: Blob;
  /** Query parameters; `undefined` values are left out, and arrays repeat the key. */
  readonly query?: Readonly<
    Record<string, string | number | boolean | readonly string[] | undefined>
  >;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  /** Sent with `keepalive`, so it outlives the page: the reports' flush as the page is hidden or left. */
  readonly keepalive?: boolean;
  /** Where the API lives; the default is the page's own origin. */
  readonly baseUrl?: string;
  /** The fetch to use; tests pass a fake. */
  readonly fetch?: typeof fetch;
}

/**
 * Calls one API endpoint and returns its decoded response.
 *
 * Side effects: one HTTP request, with the page's cookies (`credentials: "same-origin"`), or, with an endpoint set,
 * to that server with its token and no cookies.
 *
 * @param schema - The endpoint's response schema. A 204 is parsed as `undefined`, so pass `z.undefined()` for one.
 * @param path - The endpoint, relative to `/api/v1`, such as `/events`.
 * @param request - Method, body, query, and headers.
 * @returns The response body, parsed by the schema.
 * @throws {ApiError} When the API answers with an error, whether or not it is problem+json.
 * @throws {ZodError} When a successful response doesn't match the schema: a bug on one side or the other.
 */
export async function apiFetch<Output>(
  schema: ZodType<Output>,
  path: string,
  request: ApiRequest = {},
): Promise<Output> {
  const endpoint = currentEndpoint;
  const url = buildUrl(path, { ...request, baseUrl: request.baseUrl ?? endpoint?.baseUrl });
  const headers: Record<string, string> = {
    Accept: `application/json, ${PROBLEM_CONTENT_TYPE}`,
    ...(endpoint === null ? {} : { Authorization: `Bearer ${endpoint.token()}` }),
    ...request.headers,
  };
  if (request.file !== undefined) {
    headers["Content-Type"] = request.file.type || "application/octet-stream";
  } else if (request.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const doFetch = request.fetch ?? fetch;
  const response = await doFetch(url, {
    method: request.method ?? "GET",
    headers,
    body: request.file ?? (request.body === undefined ? undefined : JSON.stringify(request.body)),
    // SECURITY: never the page's cookies to another server; the token is what proves who's asking there.
    credentials: endpoint === null ? "same-origin" : "omit",
    signal: request.signal,
    ...(request.keepalive === true ? { keepalive: true } : {}),
  });

  if (!response.ok) throw new ApiError(await readProblem(response));
  if (response.status === 204) return schema.parse(undefined);
  return schema.parse(await response.json());
}

/**
 * Builds the request URL from the base URL, the API prefix, the path, and the query.
 *
 * @param path - The endpoint, relative to `/api/v1`.
 * @param request - Its `baseUrl` and `query`.
 * @returns The URL as a string.
 */
function buildUrl(path: string, request: ApiRequest): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value === undefined) continue;
    if (typeof value === "object") {
      for (const item of value) params.append(key, item);
    } else {
      params.set(key, String(value));
    }
  }
  const search = params.size === 0 ? "" : `?${params.toString()}`;
  return `${request.baseUrl ?? ""}${API_BASE_PATH}${path}${search}`;
}

/**
 * Reads the problem from an error response. A proxy or an unexpected failure may answer without one, so a problem is
 * built from the status in that case.
 *
 * @param response - A response with a non-2xx status.
 * @returns The problem to throw.
 */
async function readProblem(response: Response): Promise<Problem> {
  const fallback: Problem = {
    type: "about:blank",
    title: response.statusText === "" ? `HTTP ${String(response.status)}` : response.statusText,
    status: response.status,
    code: "unknown",
  };
  if (!(response.headers.get("Content-Type") ?? "").startsWith(PROBLEM_CONTENT_TYPE)) {
    return fallback;
  }
  try {
    const parsed = problemSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}
