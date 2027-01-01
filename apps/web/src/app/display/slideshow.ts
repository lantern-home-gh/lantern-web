// slideshow.ts: the screensaver's slideshow as pure steps: the playlist in passes, shuffled or by date, what's loaded
// and fetched ahead of the photo on screen, when the next one takes over, and how long a clip keeps the screen.

import { Temporal, type Photo } from "@app/shared";

/**
 * How many photos after the one on screen are drawn ahead, unseen. Two and no more: each is a whole screen's picture in
 * memory, which a small display hasn't much of. The rest of {@link KEEP_AHEAD} wait on the disk.
 */
export const LOAD_AHEAD = 2;

/** How many photos after the one on screen a display fetches into its own storage ahead of time (DSP-8). */
export const KEEP_AHEAD = 5;

/** A pass's order: the display's screensaver settings' choice; Home's card always shuffles (#760). */
export type SlideOrder = "shuffle" | "date";

/**
 * How long past its length a clip may keep the screen: a clip starts once it has loaded enough, so its end comes a
 * little after its length from when it took over. Its `ended` moves the slideshow on first; this is for one that
 * stalls.
 */
export const CLIP_GRACE_MS = 3_000;

/** A number in [0, 1), as `Math.random` gives; tests pass their own. */
export type Random = () => number;

/** The slideshow at a moment, its photos named by id. */
export interface Slideshow {
  /** The photo on screen; null with nothing to show yet. */
  readonly current: string | null;
  /** The photo fading out beneath it, until the crossfade ends. */
  readonly leaving: string | null;
  /** What follows: the rest of this pass, then the next pass once this one is nearly over. */
  readonly queue: readonly string[];
  /** The photos on screen or ahead whose images have loaded. */
  readonly loaded: ReadonlySet<string>;
  /** Images that failed to load, as offline: out of the layers until the tick drops them, but for the one on screen. */
  readonly failed: ReadonlySet<string>;
  /** The current photo has had its time, but the next hasn't loaded: it takes over the moment it does. */
  readonly waiting: boolean;
  /** How many photos have taken over since the start, for each one's pan. */
  readonly shown: number;
}

/** What moves the slideshow on: the current photo's time is up, an image loaded or failed, or a crossfade ended. */
export type SlideshowEvent =
  | { readonly type: "tick" }
  | { readonly type: "faded" }
  | { readonly type: "loaded"; readonly id: string }
  | { readonly type: "failed"; readonly id: string };

/** What a step reads beside its event: the photos to show now, the order, and the randomness of a shuffle. */
export interface SlideshowContext {
  readonly photos: readonly Photo[];
  readonly order: SlideOrder;
  readonly random: Random;
}

/** A layer of the slideshow: the photo fading out, the one on screen, or one loading ahead unseen. */
export interface Slide {
  readonly id: string;
  readonly role: "leaving" | "current" | "ahead";
}

/**
 * One pass: every photo once. By date, oldest first (by when taken, or else added), so the slideshow tells the story
 * in order; or shuffled with Fisher-Yates, never starting with the photo before it, so none shows twice in a row.
 *
 * @param photos - The photos.
 * @param order - Shuffled, or by date.
 * @param random - The randomness of a shuffle.
 * @param after - The photo just before the pass.
 * @returns The photos' ids in the pass's order.
 */
export function passOf(
  photos: readonly Photo[],
  order: SlideOrder,
  random: Random,
  after: string | null = null,
): readonly string[] {
  if (order === "date") {
    const date = (photo: Photo) => photo.takenAt ?? photo.createdAt;
    return [...photos]
      .sort((a, b) => Temporal.Instant.compare(date(a), date(b)) || a.id.localeCompare(b.id))
      .map((photo) => photo.id);
  }
  const ids = photos.map((photo) => photo.id);
  const swap = (a: number, b: number) => {
    const [first, second] = [ids[a], ids[b]];
    if (first === undefined || second === undefined) return;
    ids[a] = second;
    ids[b] = first;
  };
  for (let index = ids.length - 1; index > 0; index -= 1) {
    swap(index, Math.floor(random() * (index + 1)));
  }
  if (ids.length > 1 && ids[0] === after) swap(0, 1 + Math.floor(random() * (ids.length - 1)));
  return ids;
}

// Keeps `LOAD_AHEAD` photos queued by adding the next pass, drawn up from the photos of the moment: those added since
// join it, while the current pass finishes as it was. A lone photo just stays on screen.
function topUp(queue: readonly string[], current: string | null, context: SlideshowContext) {
  const { photos, order, random } = context;
  // A shuffled pass rules out only the photo just before it, so it may start with the one two before. With the photo
  // between failed or deleted, that one would follow itself or the one on screen: each repeat goes.
  const kept = queue.filter((id, index) => id !== (index === 0 ? current : queue[index - 1]));
  if (photos.length < 2) {
    return kept.length > 0
      ? kept
      : photos.filter((photo) => photo.id !== current).map((photo) => photo.id);
  }
  let topped = kept;
  while (topped.length < LOAD_AHEAD) {
    topped = [...topped, ...passOf(photos, order, random, topped.at(-1) ?? current)];
  }
  return topped;
}

/**
 * Whether a photo plays as a clip (PHO-7): a ready short video, while clips play at all.
 *
 * @param photo - The photo.
 * @param playClips - Whether this slideshow plays clips: the screensaver's Play videos, held back by reduced motion.
 * @returns True to play it rather than show its poster.
 */
export function playsAsClip(photo: Photo | undefined, playClips: boolean): boolean {
  return (
    playClips && photo?.kind === "video" && photo.clipUrl !== null && photo.durationMs !== null
  );
}

/**
 * What a display fetches ahead: the next photos, then the next clip, however far off it is, since one can take minutes
 * to arrive. The clip's poster goes with it, because without its poster a clip is skipped.
 *
 * @param ids - The photos to come, the soonest first. Near a pass's end that may be only a few.
 * @param byId - The photos.
 * @param count - How many photos.
 * @param playClips - Whether clips play; otherwise only their posters show.
 * @returns The addresses, each once, the soonest needed first.
 */
export function aheadOf(
  ids: readonly string[],
  byId: ReadonlyMap<string, Photo>,
  count: number,
  playClips: boolean,
): readonly string[] {
  const clipId = ids.find((id) => playsAsClip(byId.get(id), playClips));
  const clip = clipId === undefined ? undefined : byId.get(clipId);
  const addresses = [
    ...ids.slice(0, count).map((id) => byId.get(id)?.displayUrl),
    clip?.displayUrl,
    clip?.clipUrl,
  ];
  return [...new Set(addresses.filter((address) => address != null))];
}

/**
 * Whether a slideshow that hasn't started yet still holds every photo there is now, and no other: one hidden since
 * would start it on a blank screen, and one added since would wait a whole pass.
 *
 * @param show - The slideshow, as {@link startSlideshow} gave it.
 * @param photos - The photos to show now.
 * @returns True when it can be used.
 */
export function isDrawnFrom(show: Slideshow, photos: readonly Photo[]): boolean {
  const ids = new Set([show.current, ...show.queue]);
  return ids.size === photos.length && photos.every((photo) => ids.has(photo.id));
}

/**
 * How long the photo on screen keeps it: the slideshow's usual time, or a clip's own length and {@link CLIP_GRACE_MS},
 * so a 20-second clip isn't cut off at 12. A clip moves the slideshow on itself when it ends, so a short one isn't held
 * to the usual time; one that won't play has the usual time.
 *
 * @param photo - The photo on screen.
 * @param slideMs - The usual time.
 * @param playClips - Whether clips play.
 * @param clipFailed - Whether this photo's clip has failed to play.
 * @returns The time in ms.
 */
export function slideTimeOf(
  photo: Photo | undefined,
  slideMs: number,
  playClips: boolean,
  clipFailed = false,
): number {
  if (clipFailed || !playsAsClip(photo, playClips)) return slideMs;
  return (photo?.durationMs ?? slideMs) + CLIP_GRACE_MS;
}

/**
 * The layers: the photo fading out, the one on screen, and the next `LOAD_AHEAD`, each once and none that failed. In
 * that order, a photo keeps its place among the others as it goes from ahead to on screen to leaving, so React never
 * moves its element, which would restart its pan. A failed photo keeps its place among the next until the tick, so a
 * display without its images asks for at most two new ones each time.
 *
 * @param show - The slideshow.
 * @returns Its slides.
 */
export function slidesOf(show: Slideshow): readonly Slide[] {
  const slides: Slide[] = [];
  const add = (id: string | null, role: Slide["role"]) => {
    if (id === null || show.failed.has(id) || slides.some((slide) => slide.id === id)) return;
    slides.push({ id, role });
  };
  add(show.leaving, "leaving");
  add(show.current, "current");
  for (const id of show.queue.slice(0, LOAD_AHEAD)) add(id, "ahead");
  return slides;
}

// Forgets the loads of photos no longer in the layers: one back in a later pass is a new image, to load again.
function settle(show: Slideshow): Slideshow {
  const ids = new Set(slidesOf(show).map((slide) => slide.id));
  return { ...show, loaded: new Set([...show.loaded].filter((id) => ids.has(id))) };
}

// The next photo, the first of the next ones that didn't fail and isn't on screen already, takes over once its image
// has loaded: it fades in over the one on screen, which fades out beneath it. With none, the one on screen stays, its
// pan undisturbed.
function takeOver(show: Slideshow, context: SlideshowContext): Slideshow {
  const index = show.queue
    .slice(0, LOAD_AHEAD)
    .findIndex((id) => !show.failed.has(id) && id !== show.current);
  const next = show.queue[index];
  if (next === undefined || !show.loaded.has(next)) return settle(show);
  // A photo that never loaded, as offline, has nothing on screen to fade out.
  const leaving = show.current !== null && show.loaded.has(show.current) ? show.current : null;
  return settle({
    ...show,
    current: next,
    leaving,
    queue: topUp(show.queue.slice(index + 1), next, context),
    waiting: false,
    shown: show.shown + 1,
  });
}

/**
 * The slideshow as it starts: the first pass's first photo, and the next ones queued to load.
 *
 * @param context - The photos, the order, and the randomness.
 * @returns The slideshow.
 */
export function startSlideshow(context: SlideshowContext): Slideshow {
  const [first = null, ...rest] = passOf(context.photos, context.order, context.random);
  const show = { current: first, leaving: null, queue: topUp(rest, first, context), shown: 0 };
  return { ...show, loaded: new Set(), failed: new Set(), waiting: false };
}

/**
 * One step. A photo takes over only once its image has loaded, so the crossfade never shows a blank; one that fails
 * (offline, an image the display never cached) is skipped until a later pass, so offline it shows what it has cached.
 *
 * @param show - The slideshow.
 * @param event - What happened.
 * @param context - The photos to show now, the order, and the randomness; photos gone since leave the queue.
 * @returns The slideshow after it.
 */
export function stepSlideshow(
  show: Slideshow,
  event: SlideshowEvent,
  context: SlideshowContext,
): Slideshow {
  if (event.type === "faded") return settle({ ...show, leaving: null });
  if (event.type === "tick") {
    // Photos deleted or hidden since leave the queue, and so do the ones that failed, until a later pass. One on screen
    // that failed stays failed, out of the layers, or it would be asked for again each time.
    const live = new Set(context.photos.map((photo) => photo.id));
    const kept = show.queue.filter((id) => live.has(id) && !show.failed.has(id));
    const queue = topUp(kept, show.current, context);
    const failed = new Set([...show.failed].filter((id) => id === show.current));
    return takeOver({ ...show, queue, failed, waiting: queue.length > 0 }, context);
  }
  if (!slidesOf(show).some((slide) => slide.id === event.id)) return show;
  const next =
    event.type === "loaded"
      ? { ...show, loaded: new Set([...show.loaded, event.id]) }
      : // A photo on screen that can't load gives way to the next as soon as it has loaded.
        {
          ...show,
          failed: new Set([...show.failed, event.id]),
          waiting: show.waiting || event.id === show.current,
        };
  return next.waiting ? takeOver(next, context) : next;
}
