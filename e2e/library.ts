// library.ts: a made-up photo library for the E2E tests, served in place of Lantern's photo routes in the browser, so a
// screen shows photos though the test stack has no worker to process them and no Immich to sync from.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

const JPEG = readFileSync(
  new URL("../packages/core/src/images/fixtures/jpeg-orientation-6.jpg", import.meta.url),
);

/** A photo as GET /photos lists it, ready, with the fields the specs check. */
export interface LibraryPhoto {
  readonly id: string;
  readonly caption: string | null;
  /** Its display rendition's address, which a screen showing it loads. */
  readonly displayUrl: string;
  /** A short video's clip and length (PHO-7); absent for a still. */
  readonly clip?: { readonly url: string; readonly durationMs: number };
}

/** What the made-up library answers. */
export interface LibraryAnswers {
  /** Recently added's page. */
  readonly recent: readonly LibraryPhoto[];
  /** Every other page: the whole library's. */
  readonly library: readonly LibraryPhoto[];
}

/**
 * A ready Immich photo with a caption.
 *
 * @param n - Its number, 1 to 9, which makes its id.
 * @param caption - Its caption; none for a photo without one.
 * @returns The photo.
 */
export function libraryPhoto(n: number, caption: string | null): LibraryPhoto {
  const id = `0190f3a0-0000-7000-8000-00000000e00${String(n)}`;
  return { id, caption, displayUrl: `/api/v1/media/${id}.display.webp` };
}

/**
 * Matches an image's `src` showing a wire address: the address itself, or the browser's absolute form of it. Next's
 * image component sets `img.src` to itself once an image with an error handler mounts (to replay an error lost during
 * hydration), which the browser resolves against the page, so a slideshow's `src` reads `http://host/api/v1/media/…`.
 *
 * @param url - The address on the wire (`/api/v1/media/…`).
 * @returns A pattern for `toHaveAttribute("src", …)`.
 */
export function srcOf(url: string): RegExp {
  return new RegExp(`${url.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

/**
 * A ready short video from Immich: its poster's renditions and its clip (PHO-7).
 *
 * @param n - Its number, 1 to 9, which makes its id.
 * @param caption - Its caption.
 * @param durationMs - Its length.
 * @returns The photo.
 */
export function libraryClip(n: number, caption: string | null, durationMs: number): LibraryPhoto {
  const photo = libraryPhoto(n, caption);
  return { ...photo, clip: { url: `/api/v1/media/${photo.id}.clip.mp4`, durationMs } };
}

/**
 * Answers a page's library reads (`GET /api/v1/photos`, Recently added's or any other) and its photos' renditions,
 * which are all the same JPEG. A clip's address answers with that JPEG too, so a clip never plays: specs check what
 * the screens ask for, not playback. The page's service worker must be blocked (`serviceWorkers: "block"`): it answers
 * media requests itself, and the page's routes never see those.
 *
 * @param page - The page.
 * @param answers - What the library holds.
 * @returns The queries of the library reads it answered, in order, for a spec to check what the screen asked for.
 */
export async function serveLibrary(
  page: Page,
  answers: LibraryAnswers,
): Promise<URLSearchParams[]> {
  const asked: URLSearchParams[] = [];
  const wire = ({ clip, ...photo }: LibraryPhoto) => ({
    ...photo,
    kind: clip === undefined ? "image" : "video",
    clipUrl: clip?.url ?? null,
    durationMs: clip?.durationMs ?? null,
    status: "ready",
    error: null,
    source: "immich",
    takenAt: null,
    createdAt: new Date().toISOString(),
    width: 1600,
    height: 1200,
    thumbUrl: photo.displayUrl.replace(".display.", ".thumb."),
    hidden: false,
  });
  await page.route(
    (url) => url.pathname === "/api/v1/photos",
    (route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(query);
      const photos = query.get("album") === "recent" ? answers.recent : answers.library;
      return route.fulfill({ json: { photos: photos.map(wire), next: null } });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/media/"),
    (route) => route.fulfill({ body: JPEG, contentType: "image/jpeg" }),
  );
  return asked;
}
