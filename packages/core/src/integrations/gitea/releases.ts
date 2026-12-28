// releases.ts: Lantern's releases from a Gitea instance's Releases API, for the opt-in update check and nothing else:
// the latest release, or the newest of the recent ones, betas included.

// The address is APP_UPDATE_CHECK_URL, which the admin sets, so it's trusted like Immich's and not fetched through the
// SSRF guard (SPEC Section 10); the answer is still capped in time and size (docs/integrations/gitea.md).

import { Temporal, compareReleases, isReleaseVersion } from "@app/shared";
import * as z from "zod";
import { UnavailableError } from "../../errors";
import { BodyTooLargeError, readCappedBytes } from "../../net/read-body";

const TIMEOUT_MS = 10_000;

/** A release's notes are a changelog section or a list of pull requests; a megabyte is far more than any. */
const MAX_BYTES = 1024 * 1024;

/** The recent releases read for the `next` channel, newest first by when they were made. */
export const RECENT_RELEASES = 20;

/** That many releases, each with its notes and its assets; four megabytes is far more. */
const MAX_LIST_BYTES = 4 * 1024 * 1024;

export interface ReleaseOptions {
  /** A read-only token, for a private repository (`APP_UPDATE_CHECK_TOKEN`). */
  readonly token?: string;
  readonly fetch?: typeof fetch;
}

/** A release as Lantern keeps it. */
export interface LatestRelease {
  /** `tag_name` as tagged, `v1.2.0`. */
  readonly tag: string;
  readonly name: string;
  readonly notes: string;
  readonly url: string;
  readonly publishedAt: Temporal.Instant | null;
}

// The fields Lantern reads from Gitea's Release. Drafts and prereleases never come from releases/latest; the list
// says which ones are drafts.
const releaseSchema = z.object({
  tag_name: z.string().min(1),
  name: z.string().nullish(),
  body: z.string().nullish(),
  html_url: z.string(),
  published_at: z.string().nullish(),
  draft: z.boolean().nullish(),
});

/**
 * Reads the repository's latest release, the one a household on the `stable` channel is offered. Gitea's latest
 * release is never a draft or a prerelease, so it's never a beta.
 *
 * @param url - The `releases/latest` address, such as `https://GITEA_HOST/api/v1/repos/OWNER/lantern-web/releases/latest`.
 * @param options - The token and the fetch.
 * @returns The release, or null when the repository has none yet. Gitea answers 404 for that, and a wrong address
 *   looks the same.
 * @throws UnavailableError with `update_unreachable` when the instance can't be reached or answers 5xx (or anything
 *   else unexpected), `update_unauthorized` for 401 or 403, and `update_bad_response` for an answer that isn't a
 *   release or is over a megabyte.
 * Network calls: one GET to the address.
 */
export async function fetchLatestRelease(
  url: string,
  options: ReleaseOptions = {},
): Promise<LatestRelease | null> {
  const parsed = await readReleases(url, releaseSchema, MAX_BYTES, options);
  return parsed === null ? null : keptRelease(parsed);
}

/**
 * Reads the repository's recent releases and picks the newest by `compareReleases`, betas included: what a household
 * on the `next` channel is offered, so it hears of each beta and of the release that follows. Drafts and tags that
 * aren't a release's version are skipped. Gitea lists the releases made last first, so the highest version is among
 * the last {@link RECENT_RELEASES} unless that many releases of older lines were made after it.
 *
 * @param url - The releases list, such as `https://GITEA_HOST/api/v1/repos/OWNER/lantern-web/releases?limit=20`
 *   ({@link recentReleasesUrl}).
 * @param options - The token and the fetch.
 * @returns The newest release, or null when the repository has none that's a release's version (404 included).
 * @throws UnavailableError with the codes {@link fetchLatestRelease} throws, `update_bad_response` for an answer that
 *   isn't a list of releases or is over four megabytes.
 * Network calls: one GET to the address.
 */
export async function fetchNewestRelease(
  url: string,
  options: ReleaseOptions = {},
): Promise<LatestRelease | null> {
  const parsed = await readReleases(url, z.array(releaseSchema), MAX_LIST_BYTES, options);
  let newest: z.infer<typeof releaseSchema> | null = null;
  for (const release of parsed ?? []) {
    if (release.draft === true) continue;
    const version = release.tag_name.replace(/^v/, "");
    if (!isReleaseVersion(version)) continue;
    if (newest === null || compareReleases(version, newest.tag_name.replace(/^v/, "")) === 1) {
      newest = release;
    }
  }
  return newest === null ? null : keptRelease(newest);
}

/**
 * The recent releases list beside a `releases/latest` address: the same repository's `releases?limit=20`, keeping any
 * other query, so the `next` channel needs no address of its own.
 *
 * @param latestUrl - `APP_UPDATE_CHECK_URL`.
 * @returns The list's address, or null when the address doesn't end in `/releases/latest` and so names no list.
 */
export function recentReleasesUrl(latestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(latestUrl);
  } catch {
    return null;
  }
  const path = url.pathname.replace(/\/releases\/latest\/?$/, "/releases");
  if (path === url.pathname) return null;
  url.pathname = path;
  url.searchParams.set("limit", String(RECENT_RELEASES));
  return url.toString();
}

// One GET, its failures as the update check's codes, and the answer read within its cap and parsed with the schema;
// null for 404, which is how Gitea answers a repository with no release.
async function readReleases<T>(
  url: string,
  schema: z.ZodType<T>,
  maxBytes: number,
  options: ReleaseOptions,
): Promise<T | null> {
  const doFetch = options.fetch ?? fetch;
  const headers: Record<string, string> = { Accept: "application/json" };
  // Gitea's own form for an API token (its swagger's AuthorizationHeaderToken).
  if (options.token !== undefined && options.token !== "") {
    headers.Authorization = `token ${options.token}`;
  }
  let response: Response;
  try {
    response = await doFetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new UnavailableError("The update server can't be reached.", "update_unreachable");
  }
  if (response.status === 404) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => undefined);
    throw new UnavailableError("The update server refused the token.", "update_unauthorized");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new UnavailableError(
      `The update server answered ${String(response.status)}.`,
      "update_unreachable",
    );
  }
  try {
    const bytes = await readCappedBytes(response, maxBytes);
    return schema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    if (
      !(error instanceof BodyTooLargeError) &&
      !(error instanceof SyntaxError) &&
      !(error instanceof z.ZodError)
    ) {
      // The body stopped arriving: a timeout or a dropped connection.
      throw new UnavailableError("The update server can't be reached.", "update_unreachable");
    }
    throw new UnavailableError(
      "The update server's answer isn't a release.",
      "update_bad_response",
    );
  }
}

// Gitea's release as Lantern keeps it.
function keptRelease(parsed: z.infer<typeof releaseSchema>): LatestRelease {
  return {
    tag: parsed.tag_name,
    // Gitea shows a release without a title by its tag.
    name: parsed.name == null || parsed.name === "" ? parsed.tag_name : parsed.name,
    notes: parsed.body ?? "",
    // Only a web page: the app links to it, so a `javascript:` or `data:` address from the server is dropped (ASVS
    // 1.2.2).
    url: /^https?:\/\//i.test(parsed.html_url) ? parsed.html_url : "",
    publishedAt: instantOf(parsed.published_at),
  };
}

// Gitea writes RFC 3339 times; one that doesn't read is left out rather than failing the check.
function instantOf(text: string | null | undefined): Temporal.Instant | null {
  if (text == null || text === "") return null;
  try {
    return Temporal.Instant.from(text);
  } catch {
    return null;
  }
}
