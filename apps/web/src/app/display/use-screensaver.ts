// use-screensaver.ts: the display's screensaver: the photos it shows, kept fetched, and the idle timer that starts it
// and the tap that ends it.
"use client";

import { ApiError, apiFetch, MAX_PHOTO_PAGE, photosResponseSchema, type Photo } from "@app/shared";
import { useQueries } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { mediaKeeper } from "@/lib/media-keeper";
import { queryKeys } from "@/lib/query-keys";
import { screensaverDue, type ScreensaverInputs } from "./screensaver";

/** How often the idle timer looks: the screensaver starts within this of its minute. */
const CHECK_MS = 5_000;

/** How long without a touch before the display rests, and may fetch the next screensaver's first photos. */
const REST_MS = 30_000;

/** What starts a new idle time: a touch, a key, or a scroll. */
const ACTIVITY = ["pointerdown", "keydown", "wheel"] as const;

/** The most pages the screensaver reads of each source: its newest 1,000 photos, more than a family album holds. */
const MAX_PAGES = 10;

/**
 * How long the screensaver takes to fade out when it ends by itself: twice night mode's fade in, so the night is mostly
 * dark before the screen beneath shows through the photos.
 */
export const SCREENSAVER_LEAVE_MS = 3_000;

/**
 * Every page of one source, newest first, up to `MAX_PAGES`. An album that has gone has none: a display's settings keep
 * its id, and a list that only ever failed would keep showing its photos, or hold up hearing which others left.
 *
 * @param album - The album, or null for the whole library.
 * @param signal - Aborts the requests.
 * @param fetchImpl - The fetch to use; tests pass a fake.
 * @returns The photos; none for an album that has gone.
 * @throws {ApiError} When a page fails otherwise; the query keeps what it had.
 */
export async function allPhotos(
  album: string | null,
  signal: AbortSignal,
  fetchImpl?: typeof fetch,
): Promise<Photo[]> {
  const photos: Photo[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    // One page at a time: each starts after the last photo of the one before.
    const response = await apiFetch(photosResponseSchema, "/photos", {
      query: { limit: MAX_PHOTO_PAGE, after, ...(album === null ? {} : { album }) },
      signal,
      fetch: fetchImpl,
    }).catch((error: unknown) => {
      // By Lantern's own code, not the 404 alone: a proxy answers 404 while Lantern restarts, and a list emptied by that
      // would have the display delete every photo it keeps.
      if (album !== null && error instanceof ApiError && error.code === "not_found") return null;
      throw error;
    });
    if (response === null) return [];
    photos.push(...response.photos);
    if (response.next === null) break;
    after = response.next;
  }
  return photos;
}

/**
 * The files of the photos that left a list: a display drops its copies of them, since a photo mostly leaves by being
 * hidden or taken out of its album.
 *
 * @param before - The list as it was.
 * @param now - The list as it is.
 * @returns Every address of each photo that left: both stills, and a clip's video.
 */
export function addressesGone(before: readonly Photo[], now: readonly Photo[]): string[] {
  const left = new Set(now.map((photo) => photo.id));
  return before
    .filter((photo) => !left.has(photo.id))
    .flatMap((photo) => [photo.displayUrl, photo.thumbUrl, photo.clipUrl])
    .filter((address) => address !== null);
}

/**
 * The photos the screensaver shows (PHO-3): the chosen albums', or the whole library's, each once, ready and not
 * hidden, every page of each up to its newest 1,000. Fetched for as long as the display runs with its screensaver on,
 * so the slideshow starts at once and still has photos with the server gone (DSP-8); a `photo` or `album` notice
 * refreshes them.
 *
 * @param albumIds - The display's chosen albums; none for the whole library.
 * @param enabled - Whether the display's screensaver is on: off, it fetches nothing.
 * @returns The photos, empty until they load.
 *
 * Side effects: drops a photo that left the list from the display's storage, and stops a download of it.
 */
export function useScreensaverPhotos(
  albumIds: readonly string[],
  enabled: boolean,
): readonly Photo[] {
  const sources = albumIds.length === 0 ? [null] : albumIds;
  const { photos, complete } = useQueries({
    queries: sources.map((album) => ({
      queryKey: queryKeys.photos.screensaver(album),
      queryFn: ({ signal }: { signal: AbortSignal }) => allPhotos(album, signal),
      enabled,
    })),
    combine: (results) => {
      const seen = new Set<string>();
      const all = results
        .flatMap((result) => result.data ?? [])
        .filter((photo) => {
          if (seen.has(photo.id) || photo.status !== "ready" || photo.hidden) return false;
          seen.add(photo.id);
          return true;
        });
      return { photos: all, complete: results.every((result) => result.data !== undefined) };
    },
  });
  // Compared only once every album has answered: while a newly chosen one loads, the list is missing photos that haven't
  // left. The first list may be the one kept from before a reload, so a photo hidden while the display was off goes too.
  const beforeRef = useRef<readonly Photo[]>([]);
  useEffect(() => {
    if (!complete) return;
    const gone = addressesGone(beforeRef.current, photos);
    beforeRef.current = photos;
    if (gone.length > 0) void mediaKeeper.drop(gone);
  }, [photos, complete]);
  return photos;
}

/**
 * The screensaver's timer (PHO-3): it starts once the display has been idle for its minutes and nothing holds it off
 * (`screensaverDue`), and ends with `end`, the tap on the slideshow, which leaves the screen beneath as it was. One that
 * ends by itself, as night mode comes or its setting or photos go, fades out for {@link SCREENSAVER_LEAVE_MS} first
 * (#1643); a tap meanwhile ends it at once. A page that reloaded during it (`resume`) starts it again as soon as its
 * photos are back (#1645).
 *
 * @param inputs - The display's setting and what holds the screensaver off, as of this render, and whether to resume.
 * @returns Whether the slideshow shows, whether it's fading out, whether it came back from a reload, whether the display
 *   rests, and the call that ends it.
 *
 * Side effects: input listeners on the window and the idle check's timer while mounted; a timer while it fades out.
 */
export function useScreensaver(
  inputs: Omit<ScreensaverInputs, "idleMs" | "dialogOpen" | "keyboardOpen"> & {
    /**
     * The page reloaded during the screensaver and is still dark (#1645): it starts again as soon as its photos are
     * back, without waiting out the idle minutes, and without fading in over the screen.
     */
    readonly resume?: boolean;
  },
): {
  readonly active: boolean;
  readonly leaving: boolean;
  /** It came back from a reload's dark start: already black, it shows at once and its first photo fades in. */
  readonly fromDark: boolean;
  /** Nobody has touched the display for {@link REST_MS}. */
  readonly resting: boolean;
  readonly end: () => void;
} {
  const [started, setStarted] = useState(false);
  const [fromDark, setFromDark] = useState(false);
  const [resting, setResting] = useState(false);
  // Followed while rendering, so the frame the photos arrive in already shows it. A freshly loaded page has no dialog
  // or keyboard open, and the idle minutes were waited out before the reload.
  if (
    inputs.resume === true &&
    !started &&
    screensaverDue({
      ...inputs,
      idleMs: Number.POSITIVE_INFINITY,
      dialogOpen: false,
      keyboardOpen: false,
    })
  ) {
    setStarted(true);
    setFromDark(true);
  }
  // Night mode covers a started screensaver, and turning it off or emptying its albums hides it.
  const active = started && inputs.enabled && inputs.hasPhotos && !inputs.night;
  // Followed while rendering, so the frame it ends in already has it fading rather than gone.
  const [wasActive, setWasActive] = useState(active);
  const [fading, setFading] = useState(false);
  if (wasActive !== active) {
    setWasActive(active);
    // Still started means it ended by itself; a tap or a touch clears `started`.
    setFading(!active && started);
    // Only the start it came back with skips the fade in; the next one fades in as usual.
    if (!active) setFromDark(false);
  }
  useEffect(() => {
    if (!fading) return undefined;
    const timer = setTimeout(() => {
      setFading(false);
    }, SCREENSAVER_LEAVE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [fading]);
  const lastActivityRef = useRef(0);
  // The interval reads the latest inputs without restarting, as the PIN lock's timers do.
  const inputsRef = useRef(inputs);
  const activeRef = useRef(active);
  useEffect(() => {
    inputsRef.current = inputs;
    activeRef.current = active;
  });
  useEffect(() => {
    lastActivityRef.current = performance.now();
    const touched = () => {
      lastActivityRef.current = performance.now();
      setResting(false);
      // A started screensaver that doesn't show (night mode over it) ends with the tap that wakes the display, or the
      // display would wake to the slideshow. One that shows is ended by its own click: ended on the pointer-down, it
      // would be gone before the click, which would land on the screen beneath.
      if (!activeRef.current) setStarted(false);
    };
    for (const event of ACTIVITY) {
      window.addEventListener(event, touched, { capture: true, passive: true });
    }
    const timer = setInterval(() => {
      const idleMs = performance.now() - lastActivityRef.current;
      setResting(idleMs >= REST_MS);
      const due = screensaverDue({
        ...inputsRef.current,
        idleMs,
        dialogOpen: document.querySelector('[role="dialog"], [role="alertdialog"]') !== null,
        // The keyboard dock marks <html> while it's up (keyboard.tsx).
        keyboardOpen: document.documentElement.dataset.keyboard === "open",
      });
      if (due) setStarted(true);
    }, CHECK_MS);
    return () => {
      clearInterval(timer);
      for (const event of ACTIVITY) window.removeEventListener(event, touched, { capture: true });
    };
  }, []);
  const end = useCallback(() => {
    lastActivityRef.current = performance.now();
    setResting(false);
    setStarted(false);
  }, []);
  return { active, leaving: fading && started && !active, fromDark, resting, end };
}
