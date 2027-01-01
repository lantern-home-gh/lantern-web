// guarded-fetch.ts: fetching a URL a user gave Lantern without letting it reach the server's own network (SPEC Section
// 10, SSRF): the address is checked at connect time, on every connection and redirect.

// Calendar subscriptions, recipe imports, pushes, and linked households always use it. Services an admin configures
// (list sync, a recipe box, Immich, an OpenAI-compatible server) are trusted on a self-hosted install and guarded on a
// hosted one, through serviceFetch (docs/decisions/1759-hosted-services-guarded.md); the inbox's IMAP socket checks
// its address by the same rule (imapConnectOptions in integrations/imap/client.ts).

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { pipeline, Readable } from "node:stream";
import zlib from "node:zlib";

/** A request refused because its address is inside a private network. */
export class BlockedAddressError extends Error {
  /**
   * Creates the error.
   *
   * @param host - The host the request was for.
   * @param address - The address it resolved to.
   */
  constructor(
    readonly host: string,
    readonly address: string,
  ) {
    super(`${host} resolves to ${address}, a private address Lantern doesn't fetch from.`);
    this.name = "BlockedAddressError";
  }
}

/**
 * Addresses a user-submitted URL may not reach: loopback, private (RFC 1918 and IPv6 unique local), link-local
 * (where cloud metadata services live), carrier-grade NAT, "this network", benchmarking, multicast, and reserved
 * space. IPv4-mapped IPv6 addresses are checked as the IPv4 address they carry; the NAT64 prefixes and the old
 * IPv4-compatible range are blocked whole, since either can carry a private IPv4 address through a translator.
 */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  // IPv4-compatible addresses (::a.b.c.d, deprecated), which also covers :: and ::1.
  ["::", 96],
  // NAT64, well-known and local-use (RFC 6052, RFC 8215).
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv6");
}

/**
 * Whether an address is one a user-submitted URL may not reach.
 *
 * @param address - An IPv4 or IPv6 address.
 * @returns True for a blocked address, and for anything that isn't an address.
 */
export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped !== undefined) return BLOCKED.check(mapped, "ipv4");
  const family = isIP(address);
  if (family === 4) return BLOCKED.check(address, "ipv4");
  if (family === 6) return BLOCKED.check(address, "ipv6");
  return true;
}

export interface GuardOptions {
  /** Hosts allowed to resolve to private addresses (APP_ALLOW_PRIVATE_FETCH), compared without case. */
  readonly allowHosts?: readonly string[];
  /** The most redirects followed; 5 by default. */
  readonly maxRedirects?: number;
}

/**
 * The hosts APP_ALLOW_PRIVATE_FETCH lists.
 *
 * @param value - The variable's value: hosts separated by commas.
 * @returns The hosts, lowercase.
 */
export function allowedPrivateHosts(
  value: string | undefined = process.env.APP_ALLOW_PRIVATE_FETCH,
): string[] {
  return (value ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== "");
}

/**
 * The fetch for a service at an address an admin entered (list sync's Home Assistant, Grocy, or Mealie, a recipe box's
 * Mealie or Tandoor, Immich, an OpenAI-compatible server): the one place that decides whether such an address is
 * trusted.
 *
 * SECURITY: on a self-hosted install the admin owns the network and these services usually live on it, so their
 * addresses are trusted (SPEC Section 10). On a hosted instance (`APP_PLAN` set, HOST-2) the admin is any customer who
 * signed up, and the hosting network holds the shared database, the other households, and the control plane, so every
 * request goes through the guard, which refuses private addresses unless `APP_ALLOW_PRIVATE_FETCH` lists the host
 * (docs/decisions/1759-hosted-services-guarded.md). Any value of `APP_PLAN` counts as hosted, so a mistyped plan
 * never opens the guard.
 *
 * @param plan - The raw `APP_PLAN`; read from the environment on each call, so tests can set it.
 * @param allow - The raw `APP_ALLOW_PRIVATE_FETCH`, likewise.
 * @returns The global fetch on a self-hosted install, else a guarded fetch with the allowlist.
 */
export function serviceFetch(
  plan: string | undefined = process.env.APP_PLAN,
  allow: string | undefined = process.env.APP_ALLOW_PRIVATE_FETCH,
): typeof fetch {
  if (!servicesGuarded(plan)) return fetch;
  return createGuardedFetch({ allowHosts: allowedPrivateHosts(allow) });
}

/**
 * Whether services at an address an admin entered are guarded: the decision {@link serviceFetch} makes for HTTP, and
 * the inbox's IMAP connection makes for its socket (`imapConnectOptions`).
 *
 * @param plan - The raw `APP_PLAN`; read from the environment on each call.
 * @returns True on a hosted instance: `APP_PLAN` set to anything, a mistyped value too, so it fails closed.
 */
export function servicesGuarded(plan: string | undefined = process.env.APP_PLAN): boolean {
  return (plan ?? "").trim() !== "";
}

/**
 * Agents that never keep a connection alive.
 *
 * SECURITY: the address check runs in a connection's DNS lookup, and a pooled socket skips the lookup, so a
 * kept-alive connection to an allowed host could carry a later request whose check never ran. Every request opens a
 * new connection instead.
 */
const AGENTS = {
  "http:": new http.Agent({ keepAlive: false }),
  "https:": new https.Agent({ keepAlive: false }),
} as const;

/** The methods a guarded request may use: a user's URL is read, and a service's API (list sync's) is written to. */
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/** A method in {@link METHODS}. */
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * A `fetch` for user-submitted URLs, and for services an admin configures on a hosted instance: a GET, or a POST,
 * PUT, PATCH, or DELETE with a body (a push to the endpoint a browser chose, a list sync's write), over http or https,
 * whose every connection (the first and each redirect's) is refused when its host resolves to a private address and
 * isn't allowlisted. Only a GET's redirects are followed, and only with `redirect: "follow"`, the default: other
 * methods' answers come back as they are, since sending a body somewhere else is the caller's decision; `"manual"`
 * returns a GET's redirect too, and `"error"` rejects one, as a browser's fetch does, so a caller sending a token can
 * keep it from another host. The check runs inside the connection's DNS lookup, on the address actually connected to,
 * so a name that resolves to a public address when checked and a private one when used (DNS rebinding) can't slip
 * through. Bodies are decoded (gzip, deflate, brotli) as a browser's fetch would, and the response's `url` and
 * `redirected` say where it ended up.
 *
 * @param options - The allowlist and the redirect limit.
 * @returns The fetch. It rejects with BlockedAddressError for a blocked address, and TypeError for too many
 *   redirects, a redirect with `redirect: "error"`, an unsupported method or scheme, or a streamed body.
 */
export function createGuardedFetch(options: GuardOptions = {}): typeof fetch {
  const allow = new Set((options.allowHosts ?? []).map((host) => host.toLowerCase()));
  const maxRedirects = options.maxRedirects ?? 5;
  const guarded = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    let url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init.method ?? "GET").toUpperCase();
    if (!METHODS.has(method)) throw new TypeError(`Unsupported method ${method}`);
    const sent = await asBytes(init);
    for (let redirects = 0; ; redirects += 1) {
      const answer = await requestOnce(url, method as Method, sent, allow);
      const { location } = answer.headers;
      const redirect =
        [301, 302, 303, 307, 308].includes(answer.statusCode ?? 0) && typeof location === "string";
      if (redirect && init.redirect === "error") {
        answer.resume();
        throw new TypeError("The answer was a redirect, which this request doesn't follow.");
      }
      if (redirect && method === "GET" && (init.redirect ?? "follow") === "follow") {
        answer.resume();
        if (redirects >= maxRedirects) throw new TypeError("Too many redirects.");
        url = new URL(location, url);
        continue;
      }
      return toResponse(answer, url, redirects > 0);
    }
  };
  return guarded;
}

/**
 * A request's body as bytes or text, which the guarded request writes with its length. A form (Immich's upload), a
 * blob, or search parameters are encoded as fetch would encode them, their content type with them unless the caller
 * set one.
 *
 * @param init - The request.
 * @returns The same request, its body bytes or text.
 * @throws TypeError for a streamed body, whose length isn't known.
 */
async function asBytes(init: RequestInit): Promise<RequestInit> {
  const { body } = init;
  if (body === undefined || body === null || typeof body === "string") return init;
  if (body instanceof Uint8Array) return init;
  if (body instanceof ArrayBuffer) return { ...init, body: new Uint8Array(body) };
  if (body instanceof ReadableStream) {
    throw new TypeError("A guarded request's body is bytes, text, a blob, or a form.");
  }
  // NOTE: a Request encodes the body exactly as fetch would (a form's multipart boundary included); its address is
  // never fetched.
  const encoded = new Request("http://body.invalid/", { method: "POST", body });
  const headers = new Headers(init.headers);
  const type = encoded.headers.get("content-type");
  if (!headers.has("content-type") && type !== null) headers.set("content-type", type);
  return { ...init, headers, body: new Uint8Array(await encoded.arrayBuffer()) };
}

/**
 * One request, with the address check in its DNS lookup.
 *
 * @param url - The address.
 * @param method - The method.
 * @param init - The headers, the abort signal, and any body: bytes or text ({@link asBytes}).
 * @param allow - The allowlisted hosts.
 * @returns The response head and body stream.
 */
function requestOnce(
  url: URL,
  method: Method,
  init: RequestInit,
  allow: ReadonlySet<string>,
): Promise<http.IncomingMessage> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return Promise.reject(new TypeError(`Unsupported scheme ${url.protocol}`));
  }
  const { body } = init;
  if (
    body !== undefined &&
    body !== null &&
    typeof body !== "string" &&
    !(body instanceof Uint8Array)
  ) {
    return Promise.reject(new TypeError("A guarded request's body is bytes or text."));
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const allowed = allow.has(host);
  // An IP literal never reaches the lookup, so it is checked here.
  if (!allowed && isIP(host) !== 0 && isPrivateAddress(host)) {
    return Promise.reject(new BlockedAddressError(host, host));
  }
  const lookup: LookupFunction = (hostname, lookupOptions, callback) => {
    dnsLookup(hostname, { ...lookupOptions, all: true }, (error, addresses) => {
      if (error !== null) {
        callback(error, "", 4);
        return;
      }
      const list = addresses;
      const blocked = allowed ? undefined : list.find((entry) => isPrivateAddress(entry.address));
      if (blocked !== undefined) {
        callback(new BlockedAddressError(hostname, blocked.address), "", 4);
        return;
      }
      const all = lookupOptions.all === true;
      const first = list[0];
      if (all) {
        (callback as unknown as (error: null, addresses: LookupAddress[]) => void)(null, list);
      } else if (first === undefined) callback(new Error(`${hostname} has no address.`), "", 4);
      else callback(null, first.address, first.family);
    });
  };
  const headers = new Headers(init.headers);
  // A caller's own stands: a byte range (an Immich clip's) is true only of a body sent as it is.
  if (!headers.has("accept-encoding")) headers.set("Accept-Encoding", "gzip, deflate, br");
  // A length rather than chunked encoding, which not every push service takes.
  if (typeof body === "string" || body instanceof Uint8Array) {
    headers.set("Content-Length", String(Buffer.byteLength(body)));
  }
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(url, {
      method,
      headers: Object.fromEntries(headers.entries()),
      agent: AGENTS[url.protocol as keyof typeof AGENTS],
      lookup,
      signal: init.signal ?? undefined,
    });
    request.on("response", resolve);
    request.on("error", reject);
    request.end(body ?? undefined);
  });
}

/**
 * A node response as a web Response, its body decoded, with the address it came from.
 *
 * @param answer - The response.
 * @param url - The address it came from, after any redirects.
 * @param redirected - Whether a redirect led there.
 * @returns It.
 */
function toResponse(answer: http.IncomingMessage, url: URL, redirected: boolean): Response {
  const status = answer.statusCode ?? 502;
  const headers = new Headers();
  for (const [name, value] of Object.entries(answer.headers)) {
    if (value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
  }
  if ([101, 204, 205, 304].includes(status)) {
    answer.resume();
    return located(new Response(null, { status, headers }), url, redirected);
  }
  const encoding = (headers.get("content-encoding") ?? "").toLowerCase();
  const decoder =
    encoding === "gzip"
      ? zlib.createGunzip()
      : encoding === "deflate"
        ? zlib.createInflate()
        : encoding === "br"
          ? zlib.createBrotliDecompress()
          : null;
  // NOTE: pipeline, not pipe: pipe neither forwards the answer's errors nor ends the decoder when the connection drops
  // or the caller's signal destroys it, so a decoded body that stalled mid-way never ended and its reader waited
  // forever (#1339). pipeline destroys the decoder with the answer's error, which errors the body for the reader.
  const body: Readable =
    decoder === null
      ? answer
      : pipeline(answer, decoder, () => {
          // Errors reach the reader through the destroyed decoder; nothing more to do here.
        });
  if (decoder !== null) {
    // The body is decoded here, so its length and encoding no longer describe it.
    headers.delete("content-encoding");
    headers.delete("content-length");
  }
  return located(
    new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, { status, headers }),
    url,
    redirected,
  );
}

/**
 * Sets a constructed Response's `url` and `redirected`, which its constructor can't, as a browser's fetch would: a
 * recipe import needs the page's final address to resolve its image's.
 *
 * @param response - The response.
 * @param url - Where it came from.
 * @param redirected - Whether a redirect led there.
 * @returns The same response.
 */
function located(response: Response, url: URL, redirected: boolean): Response {
  Object.defineProperty(response, "url", { value: url.href });
  Object.defineProperty(response, "redirected", { value: redirected });
  return response;
}
