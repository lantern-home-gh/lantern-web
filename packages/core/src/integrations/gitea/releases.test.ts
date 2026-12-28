// releases.test.ts: Gitea's Releases API with a fake fetch: the latest release (what's kept, the token's header, a
// repository without releases, each failure's code), and the newest of the recent ones for the `next` channel.

import { Temporal } from "@app/shared";
import { describe, expect, it, vi } from "vitest";
import { UnavailableError } from "../../errors";
import { fetchLatestRelease, fetchNewestRelease, recentReleasesUrl } from "./releases";

const URL = "https://git.example.com/api/v1/repos/owner/lantern/releases/latest";

// Gitea's Release, with the fields Lantern reads and some it ignores.
const RELEASE = {
  id: 7,
  tag_name: "v1.2.0",
  target_commitish: "main",
  name: "v1.2.0",
  body: "## Changes since v1.1.0\n\n- OPS-4: The update check (#891)",
  html_url: "https://git.example.com/owner/lantern/releases/tag/v1.2.0",
  draft: false,
  prerelease: false,
  created_at: "2031-03-01T09:00:00Z",
  published_at: "2031-03-01T09:05:00Z",
  assets: [],
};

const answering = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
    ),
  );

// The code of the UnavailableError a read throws.
async function codeOf(read: Promise<unknown>): Promise<string | undefined> {
  const error: unknown = await read.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(UnavailableError);
  return (error as UnavailableError).code;
}

describe("fetchLatestRelease", () => {
  it("OPS-4: keeps the tag, the title, the notes, the page, and when it was published", async () => {
    const fetch = answering(200, RELEASE);
    expect(await fetchLatestRelease(URL, { fetch })).toEqual({
      tag: "v1.2.0",
      name: "v1.2.0",
      notes: RELEASE.body,
      url: RELEASE.html_url,
      publishedAt: Temporal.Instant.from("2031-03-01T09:05:00Z"),
    });
    expect(fetch).toHaveBeenCalledWith(URL, expect.anything());
    const headers = fetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it("OPS-4: sends a private repository's token in Gitea's own form", async () => {
    const fetch = answering(200, RELEASE);
    await fetchLatestRelease(URL, { fetch, token: "read-only-token" });
    const headers = fetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("token read-only-token");
  });

  it("OPS-4: a release without a title or notes is named by its tag", async () => {
    const fetch = answering(200, { ...RELEASE, name: "", body: null, published_at: null });
    expect(await fetchLatestRelease(URL, { fetch })).toMatchObject({
      name: "v1.2.0",
      notes: "",
      publishedAt: null,
    });
    const untitled = answering(200, { ...RELEASE, name: null });
    expect((await fetchLatestRelease(URL, { fetch: untitled }))?.name).toBe("v1.2.0");
  });

  it("OPS-4: keeps only a web page as the release's page, since the app links to it", async () => {
    const fetch = answering(200, { ...RELEASE, html_url: "javascript:alert(1)" });
    expect((await fetchLatestRelease(URL, { fetch }))?.url).toBe("");
  });

  it("OPS-4: a repository with no release yet answers 404, which is no release", async () => {
    expect(await fetchLatestRelease(URL, { fetch: answering(404, { message: "Not Found" }) })).toBe(
      null,
    );
  });

  it("OPS-4: names each failure", async () => {
    expect(await codeOf(fetchLatestRelease(URL, { fetch: answering(401, {}) }))).toBe(
      "update_unauthorized",
    );
    expect(await codeOf(fetchLatestRelease(URL, { fetch: answering(403, {}) }))).toBe(
      "update_unauthorized",
    );
    expect(await codeOf(fetchLatestRelease(URL, { fetch: answering(502, "Bad gateway") }))).toBe(
      "update_unreachable",
    );
    const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));
    expect(await codeOf(fetchLatestRelease(URL, { fetch: offline }))).toBe("update_unreachable");
    expect(await codeOf(fetchLatestRelease(URL, { fetch: answering(200, "<html>") }))).toBe(
      "update_bad_response",
    );
    expect(await codeOf(fetchLatestRelease(URL, { fetch: answering(200, { id: 7 }) }))).toBe(
      "update_bad_response",
    );
  });

  it("OPS-4: stops reading an answer over a megabyte", async () => {
    const huge = { ...RELEASE, body: "x".repeat(1024 * 1024) };
    expect(await codeOf(fetchLatestRelease(URL, { fetch: answering(200, huge) }))).toBe(
      "update_bad_response",
    );
  });
});

describe("fetchNewestRelease", () => {
  const LIST = "https://git.example.com/api/v1/repos/owner/lantern/releases?limit=20";
  const listed = (tag: string, extra: Record<string, unknown> = {}) => ({
    ...RELEASE,
    tag_name: tag,
    name: tag,
    html_url: `https://git.example.com/owner/lantern/releases/tag/${tag}`,
    ...extra,
  });

  // Gitea lists releases by when they were made, so a release made after a beta can still be the older version.
  it("OPS-8: picks the newest version, betas included, whatever order they're listed in", async () => {
    const fetch = answering(200, [
      listed("v0.9.4"),
      listed("v1.0.0-beta.2", { prerelease: true }),
      listed("v1.0.0-beta.10", { prerelease: true }),
      listed("v1.0.0-beta.1", { prerelease: true }),
    ]);
    expect((await fetchNewestRelease(LIST, { fetch, token: "read-only-token" }))?.tag).toBe(
      "v1.0.0-beta.10",
    );
    expect(fetch).toHaveBeenCalledWith(LIST, expect.anything());
    const headers = fetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("token read-only-token");

    const released = answering(200, [listed("v1.0.0-beta.3"), listed("v1.0.0")]);
    expect(await fetchNewestRelease(LIST, { fetch: released })).toMatchObject({
      tag: "v1.0.0",
      url: "https://git.example.com/owner/lantern/releases/tag/v1.0.0",
    });
  });

  it("OPS-8: skips drafts and tags that aren't a release's version", async () => {
    const fetch = answering(200, [
      listed("v2.0.0", { draft: true }),
      listed("nightly"),
      listed("v1.1.0-rc.1"),
      listed("v1.0.0-beta.2"),
    ]);
    expect((await fetchNewestRelease(LIST, { fetch }))?.tag).toBe("v1.0.0-beta.2");
    expect(await fetchNewestRelease(LIST, { fetch: answering(200, [listed("nightly")]) })).toBe(
      null,
    );
  });

  it("OPS-8: no releases, or a 404, is no release, and a list that isn't one fails", async () => {
    expect(await fetchNewestRelease(LIST, { fetch: answering(200, []) })).toBe(null);
    expect(
      await fetchNewestRelease(LIST, { fetch: answering(404, { message: "Not Found" }) }),
    ).toBe(null);
    expect(await codeOf(fetchNewestRelease(LIST, { fetch: answering(200, RELEASE) }))).toBe(
      "update_bad_response",
    );
    expect(await codeOf(fetchNewestRelease(LIST, { fetch: answering(403, {}) }))).toBe(
      "update_unauthorized",
    );
  });
});

describe("recentReleasesUrl", () => {
  it("OPS-8: turns a releases/latest address into the same repository's recent releases", () => {
    expect(
      recentReleasesUrl("https://git.example.com/api/v1/repos/owner/lantern/releases/latest"),
    ).toBe("https://git.example.com/api/v1/repos/owner/lantern/releases?limit=20");
    expect(recentReleasesUrl("https://git.example.com/api/v1/repos/o/l/releases/latest/?x=1")).toBe(
      "https://git.example.com/api/v1/repos/o/l/releases?x=1&limit=20",
    );
  });

  it("OPS-8: names no list for an address that isn't releases/latest", () => {
    expect(recentReleasesUrl("https://git.example.com/api/v1/repos/owner/lantern/releases")).toBe(
      null,
    );
    expect(recentReleasesUrl("not an address")).toBe(null);
  });
});
