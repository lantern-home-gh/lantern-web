// use-saver-start.ts: the next screensaver's playlist, drawn up while the display is idle, so its first photos and its
// first clip are in the display's storage before it starts.
"use client";

import type { Photo } from "@app/shared";
import { useState } from "react";
import { useKeepAhead } from "@/lib/media-keeper";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
  aheadOf,
  isDrawnFrom,
  KEEP_AHEAD,
  startSlideshow,
  type SlideOrder,
  type Slideshow,
} from "./slideshow";

/** A playlist drawn up ahead, with what it was drawn from and what to fetch for it. */
interface Prepared {
  readonly show: Slideshow;
  readonly order: SlideOrder;
  readonly playClips: boolean;
  readonly ahead: readonly string[];
}

/**
 * Draws up the slideshow the screensaver will start with (PHO-3) and has its first photos and first clip kept. A
 * shuffled playlist is random, so without this nobody could know which photos those are. It's drawn again when the
 * photos or the order change, and after each screensaver, so the next one doesn't start the same.
 *
 * @param inputs - What it's drawn from, and when.
 * @param inputs.photos - The screensaver's photos.
 * @param inputs.order - Its order.
 * @param inputs.videos - Whether it plays short videos, which reduced motion holds back.
 * @param inputs.resting - Nobody has touched the display for a while and the screensaver may come. Otherwise nothing is
 *   fetched, and a touch stops a download under way, so it never slows down what someone is doing.
 * @param inputs.showing - Whether the screensaver shows; the slideshow then fetches ahead itself.
 * @returns The slideshow to start with, or null before there is one.
 *
 * Side effects: fetches pictures ahead through the page's keeper.
 */
export function useSaverStart({
  photos,
  order,
  videos,
  resting,
  showing,
}: {
  readonly photos: readonly Photo[];
  readonly order: SlideOrder;
  readonly videos: boolean;
  readonly resting: boolean;
  readonly showing: boolean;
}): Slideshow | null {
  const reducedMotion = useReducedMotion();
  const playClips = videos && !reducedMotion;
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [wasShowing, setWasShowing] = useState(showing);
  if (wasShowing !== showing) {
    setWasShowing(showing);
    if (!showing) setPrepared(null);
  }
  const prepares = resting && !showing && photos.length > 0;
  const current =
    prepared?.order === order &&
    prepared.playClips === playClips &&
    isDrawnFrom(prepared.show, photos);
  if (prepares && !current) {
    const show = startSlideshow({ photos, order, random: Math.random });
    const ids = show.current === null ? show.queue : [show.current, ...show.queue];
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    // One more than while it plays: the photo it starts on isn't on screen yet.
    setPrepared({ show, order, playClips, ahead: aheadOf(ids, byId, KEEP_AHEAD + 1, playClips) });
  }
  useKeepAhead("next-screensaver", prepares ? (prepared?.ahead ?? []) : []);
  // Not one from before a change: nothing is drawn up while the night's dark covers the display, and the screensaver may
  // be there as it lifts.
  return current ? prepared.show : null;
}
