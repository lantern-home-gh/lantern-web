// photo-slideshow.tsx: photos as a slideshow, crossfading and slowly panning, for the display's screensaver and Home's
// photo card; a photo far from its frame's shape can show whole, and on the screensaver a clip plays.
"use client";

import type { Photo } from "@app/shared";
import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  aheadOf,
  isDrawnFrom,
  KEEP_AHEAD,
  playsAsClip,
  slideTimeOf,
  slidesOf,
  startSlideshow,
  stepSlideshow,
  type SlideOrder,
  type Slideshow,
  type SlideshowContext,
  type SlideshowEvent,
} from "@/app/display/slideshow";
import { cn } from "@/lib/utils";
import { reportImageFailure } from "@/lib/image-reports";
import { mediaKeeper, useKeepAhead, type KeepSource } from "@/lib/media-keeper";
import { useMediaSrc } from "@/lib/media-src";
import type { PhotoFit, Size } from "./photo-fit";

/** The slow pans and zooms, one per photo in turn: at 105% or more, a drift of 2% never shows an edge. */
const PANS: readonly { readonly from: string; readonly to: string }[] = [
  { from: "scale(1.05) translate(0%, 0%)", to: "scale(1.15) translate(-2%, -1%)" },
  { from: "scale(1.15) translate(2%, 1%)", to: "scale(1.05) translate(0%, 0%)" },
  { from: "scale(1.05) translate(1.5%, -1%)", to: "scale(1.15) translate(-1.5%, 1%)" },
  { from: "scale(1.15) translate(-2%, 1%)", to: "scale(1.05) translate(1%, -1%)" },
];

/** A photo shown whole only breathes, zooming 4% in or out about its centre, so it never loses more than a sliver. */
const WHOLE_PANS: readonly { readonly from: string; readonly to: string }[] = [
  { from: "scale(1)", to: "scale(1.04)" },
  { from: "scale(1.04)", to: "scale(1)" },
];

export interface PhotoSlideshowProps {
  /** The photos, at least one; a refetch's photos join the next pass. */
  readonly photos: readonly Photo[];
  /** Each pass's order: shuffled, or by date. */
  readonly order: SlideOrder;
  /** How long each photo shows before the next fades in, in ms. */
  readonly slideMs: number;
  /** How long the crossfade takes, in ms. */
  readonly fadeMs: number;
  /** Pans and zooms each photo slowly while it shows; still under reduced motion. */
  readonly panZoom: boolean;
  /**
   * How each photo goes into the box, measured as its image loads: whole, over a blurred copy of itself, where this
   * says `contain` (`photoFit` for the screensaver; always on Home's card); none, every photo fills the box.
   */
  readonly fitOf?: (photo: Size, frame: Size) => PhotoFit;
  /**
   * Plays a short video's clip (PHO-7) muted over its poster, for its own length; off, a clip shows as its poster, as
   * Home's card always does.
   */
  readonly playClips?: boolean;
  /** A slideshow drawn up earlier, to begin with if the photos are still the same; otherwise a new one is drawn. */
  readonly start?: Slideshow | null;
  /**
   * On a display, who this slideshow is to the keeper, which then has the next five photos and the next clip in the
   * display's own storage (DSP-8). Absent in the app.
   */
  readonly keepAs?: KeepSource;
  /** What goes over the photos, given the one on screen: the screensaver's corner, the card's caption. */
  readonly children?: (current: Photo | undefined) => ReactNode;
}

/**
 * The slideshow (PHO-3, DASH-1): the photos' display renditions as layers filling the positioned box around them, the
 * next two loading unseen beneath the one on screen, each fading in over the last once its image has loaded. The
 * playlist and its steps are `slideshow.ts`'s; a fresh one starts with each mount.
 *
 * @param props - The photos, their order and timing, the pan, and what goes over them.
 * @param props.photos - The photos, at least one.
 * @param props.order - Each pass's order.
 * @param props.slideMs - How long each photo shows.
 * @param props.fadeMs - How long the crossfade takes.
 * @param props.panZoom - Whether each photo pans and zooms slowly.
 * @param props.fitOf - How each photo goes into the box; none fills it with every photo.
 * @param props.playClips - Whether a clip plays, rather than showing as its poster.
 * @param props.start - A slideshow drawn up earlier, to begin with.
 * @param props.keepAs - Who this is to the display's keeper; absent, nothing is fetched into storage.
 * @param props.children - What goes over the photos, given the one on screen.
 * @returns The layers, then the children.
 *
 * Side effects: a timer per photo, and one per crossfade; a clip's video loads only once it is on screen; a photo or a
 * clip that fails to load is reported (`reportImageFailure`); on a display, the keeper fetches the next ones, and drops
 * a stored copy that doesn't draw.
 */
export function PhotoSlideshow({
  photos,
  order,
  slideMs,
  fadeMs,
  panZoom,
  fitOf,
  playClips = false,
  start = null,
  keepAs,
  children,
}: PhotoSlideshowProps) {
  const media = useMediaSrc();
  const context: SlideshowContext = { photos, order, random: Math.random };
  const [show, setShow] = useState(() =>
    start !== null && isDrawnFrom(start, photos) ? start : startSlideshow(context),
  );
  // Each photo's fit, measured when its image loads: before it takes over, so it never changes on screen.
  const [fits, setFits] = useState<ReadonlyMap<string, PhotoFit>>(() => new Map());
  // Clips that wouldn't play, as offline when they aren't kept (#2159): their posters show for the usual time.
  const [clipFailed, setClipFailed] = useState<ReadonlySet<string>>(() => new Set());
  // The timers read the latest photos without restarting, so a refetch doesn't cut a photo's time short.
  const contextRef = useRef(context);
  useEffect(() => {
    contextRef.current = context;
  });
  const step = useCallback((event: SlideshowEvent) => {
    const latest = contextRef.current;
    setShow((state) => stepSlideshow(state, event, latest));
  }, []);
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const current = show.current === null ? undefined : byId.get(show.current);
  const slides = slidesOf(show);
  // A clip that failed has another go when its turn comes round again, since it may have been kept by then. Only once its
  // layer is gone, so a poster never turns into a video on screen.
  const stillFailed = [...clipFailed].filter((id) => slides.some((slide) => slide.id === id));
  if (stillFailed.length < clipFailed.size) setClipFailed(new Set(stillFailed));
  // The layers' own images are left to them: the keeper would only download the same picture beside them.
  const drawn = slides.flatMap(({ id }) => byId.get(id)?.displayUrl ?? []);
  const ahead = keepAs === undefined ? [] : aheadOf(show.queue, byId, KEEP_AHEAD, playClips);
  useKeepAhead(
    keepAs,
    ahead.filter((address) => !drawn.includes(address)),
    drawn,
  );
  const dropKept = (address: string) => {
    if (keepAs !== undefined) void mediaKeeper.dropBroken(address);
  };
  const slideTime = slideTimeOf(
    current,
    slideMs,
    playClips,
    show.current !== null && clipFailed.has(show.current),
  );
  // A photo's time starts when it takes over, and keeps ticking while the next is still loading. A clip's is its own
  // length; one that fails meanwhile goes back to the usual time, counted again from then.
  useEffect(() => {
    const timer = setInterval(() => {
      step({ type: "tick" });
    }, slideTime);
    return () => {
      clearInterval(timer);
    };
  }, [show.shown, step, slideTime]);
  useEffect(() => {
    if (show.leaving === null) return undefined;
    const timer = setTimeout(() => {
      step({ type: "faded" });
    }, fadeMs);
    return () => {
      clearTimeout(timer);
    };
  }, [show.leaving, step, fadeMs]);

  return (
    <>
      {slides.map(({ id, role }) => {
        const photo = byId.get(id);
        if (photo?.displayUrl == null) return null;
        const display = media(photo.displayUrl);
        const loaded = show.loaded.has(id);
        const fit = fits.get(id) ?? "cover";
        // The photo on screen fades in over the one leaving, which stays opaque beneath it until the fade ends, so the
        // picture never dims between them; the ones ahead load unseen.
        const pans = fit === "contain" ? WHOLE_PANS : PANS;
        const pan = pans[(role === "leaving" ? show.shown - 1 : show.shown) % pans.length];
        // A clip plays from when it takes over, and keeps its last frame as it fades out; ahead, only its poster loads.
        const clip =
          playsAsClip(photo, playClips) && !clipFailed.has(id) && photo.clipUrl !== null
            ? media(photo.clipUrl)
            : null;
        return (
          <div
            key={id}
            data-slide={role}
            data-photo={id}
            data-loaded={loaded}
            data-fit={fit}
            className={cn(
              "absolute inset-0 overflow-hidden transition-opacity ease-in-out",
              fit === "contain" && "bg-black",
              role === "current" ? "z-20" : "z-10",
              role !== "ahead" && loaded ? "opacity-100" : "opacity-0",
            )}
            style={{ transitionDuration: `${String(fadeMs)}ms` }}
          >
            {/* A photo shown whole sits on a blurred, darkened copy of itself filling the box, as photo frames do, rather
                than on bars of black; the same image, so nothing more is fetched. Scaled up so most of the blur's soft
                rim falls outside the box. What's left of the rim is translucent, so it shows the layer's black: the
                photo beneath, which leaves in one frame as the crossfade ends, would show through it and jump (#1201). */}
            {fit === "contain" && (
              <Image
                src={display}
                alt=""
                fill
                unoptimized
                loading="eager"
                className="scale-110 object-cover blur-2xl brightness-50"
              />
            )}
            {/* Lantern's own display rendition, already sized for a screen: nothing for Next's optimiser to do. */}
            <Image
              src={display}
              alt=""
              fill
              unoptimized
              loading="eager"
              className={cn(
                fit === "contain" ? "object-contain" : "object-cover",
                // A clip's own motion is enough: its poster stays still beneath it, and when the clip fails too, since a
                // pan that began then would jump.
                panZoom && role !== "ahead" && !playsAsClip(photo, playClips) && "animate-pan",
              )}
              style={
                {
                  "--pan-from": pan?.from,
                  "--pan-to": pan?.to,
                  "--pan-duration": `${String(slideMs + fadeMs)}ms`,
                } as CSSProperties
              }
              onLoad={(event) => {
                if (fitOf !== undefined) {
                  const image = event.currentTarget;
                  // The layer, not the image, which may already be mid-pan.
                  const frame = (image.parentElement ?? image).getBoundingClientRect();
                  const size = { width: image.naturalWidth, height: image.naturalHeight };
                  setFits((known) => new Map(known).set(id, fitOf(size, frame)));
                }
                step({ type: "loaded", id });
              }}
              onError={() => {
                void reportImageFailure(display);
                dropKept(display);
                step({ type: "failed", id });
              }}
            />
            {clip !== null && role !== "ahead" && (
              // Muted, so it may start by itself, and out of the screensaver's one button's way.
              <video
                src={clip}
                poster={display}
                aria-hidden
                tabIndex={-1}
                muted
                playsInline
                autoPlay
                disablePictureInPicture
                className={cn(
                  "absolute inset-0 size-full",
                  fit === "contain" ? "object-contain" : "object-cover",
                )}
                onEnded={() => {
                  if (role === "current") step({ type: "tick" });
                }}
                onError={() => {
                  void reportImageFailure(clip);
                  dropKept(clip);
                  setClipFailed((known) => new Set(known).add(id));
                }}
              />
            )}
          </div>
        );
      })}
      {children?.(current)}
    </>
  );
}
