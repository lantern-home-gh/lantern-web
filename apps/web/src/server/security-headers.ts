// security-headers.ts: the headers Lantern's responses carry, set in next.config.ts (ASVS 3.2.1 and 3.4.1), and the
// fetch-only Content-Security-Policy its pages carry.

// The policy goes on every path outside /api/: the media, linked media, receipt, and upload file routes, all under
// /api/v1, send their own sandboxing `default-src 'none'; sandbox`, which a policy set for every path would sit beside,
// and a JSON answer isn't a document a policy protects (docs/decisions/1771-fetch-csp.md).

/** A header and its value, as next.config.ts's `headers()` takes them. */
export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

/**
 * The headers, for every path.
 *
 * - `Strict-Transport-Security`: a year, so a browser that has reached Lantern over HTTPS never falls back to plain
 *   HTTP. Browsers ignore it over HTTP, so the local stack is unaffected. Not `includeSubDomains`: a household's other
 *   services may share the domain, and they're not Lantern's to decide for.
 * - `X-Content-Type-Options: nosniff`: a response is only what its `Content-Type` says.
 * - `Referrer-Policy: same-origin`: a link to a recipe's site or a release page doesn't tell it which Lantern page it
 *   came from.
 * - `X-Frame-Options: DENY`: no other site can frame Lantern's pages to trick a click.
 */
export const SECURITY_HEADERS: readonly SecurityHeader[] = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
];

/**
 * Where a page may load images, fonts, and connections from: Lantern itself, and for images the `data:` and `blob:`
 * addresses a page makes (QR codes, a receipt fetched with the session).
 *
 * SECURITY: only fetch directives, so something injected into a page that slipped past escaping can't load from, or
 * send to, another host, as a budget category's name once could through a chart's `url()` (#1760). No `default-src`,
 * so frames (a receipt's PDF), media, and workers stay as they were; no `script-src` or `style-src`, which would need
 * Next.js's nonces for its inline scripts and styles (#1771).
 */
export const CONTENT_SECURITY_POLICY =
  "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'";

/**
 * The paths that carry {@link CONTENT_SECURITY_POLICY}: every one but those under /api/, as next.config.ts's `source`
 * reads it (path-to-regexp, a named parameter with a negative lookahead). The sandboxed file routes are all under
 * /api/v1, so their own policy stays theirs alone.
 */
export const CONTENT_SECURITY_POLICY_SOURCE = "/:path((?!api/).*)";
