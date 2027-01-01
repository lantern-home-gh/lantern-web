// screensaver-overlay.tsx: the screensaver over the whole display: the photos crossfading and slowly panning, with the
// time, weather, and caption in a bottom corner and dashboard cards in the other, until a tap returns to the screen.
"use client";

import type { Photo, ScreensaverSettings } from "@app/shared";
import { useLocale, useTimeZone } from "next-intl";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { Crossfade } from "@/components/crossfade";
import { photoFit } from "@/components/photos/photo-fit";
import { PhotoSlideshow } from "@/components/photos/photo-slideshow";
import { WeatherIcon } from "@/components/weather-icon";
import { useCurrentWeather, useHousehold } from "@/lib/queries";
import { RELOAD_FADE_MS } from "@/lib/reload-dark";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { degrees, weatherKind } from "@/lib/weather";
import { ScreensaverCards } from "./screensaver-cards";
import type { Slideshow } from "./slideshow";
import { SCREENSAVER_LEAVE_MS } from "./use-screensaver";

/** How long each photo shows before the next fades in. */
const SLIDE_MS = 12_000;
/**
 * How long the crossfade takes: the photos', the corner's lines', which change with them, and the screensaver's own
 * as it starts.
 */
const FADE_MS = 1_500;

export interface ScreensaverOverlayProps {
  /** The photos, at least one. */
  readonly photos: readonly Photo[];
  /** The slideshow drawn up while the display was idle, its first photos already kept (`useSaverStart`). */
  readonly start?: Slideshow | null;
  /** The display's screensaver settings: the order, pan and zoom, and the corner's lines. */
  readonly settings: ScreensaverSettings;
  /** The members the display shows (DSP-2), whose cards the other corner shows; null for everyone. */
  readonly memberIds: readonly string[] | null;
  /** Fading out, as it does when it ends by itself (night mode coming, its setting turned off); a tap still ends it. */
  readonly leaving?: boolean;
  /** Fading to black for a new build's reload (#1645): the page that loads starts black and brings it back. */
  readonly darkening?: boolean;
  /**
   * It came back from a reload's dark start: shown at once on black rather than fading in over the screen, its first
   * photo fading in from black.
   */
  readonly fromDark?: boolean;
  /** The accessible name of the tap that ends it. */
  readonly label: string;
  readonly onEnd: () => void;
}

/**
 * The slideshow, shown while the screensaver is active (PHO-3): `PhotoSlideshow` edge to edge, with the corner over it;
 * a photo framed the other way from the screen, such as a landscape one on a portrait display, shows whole (#809), and
 * a short video plays muted while Play videos is on and reduced motion isn't asked for (PHO-7). A fresh one starts each
 * time the screensaver does, fading in over the screen, and one ending by itself fades out (#1643). Before a new
 * build's reload it fades to black, and on the reloaded page it comes back on black (#1645).
 *
 * @param props - The photos, the settings, and the end.
 * @param props.photos - The photos, at least one.
 * @param props.start - The slideshow drawn up ahead, if there is one.
 * @param props.settings - The order, pan and zoom, and the corner's lines.
 * @param props.memberIds - The members the display shows, for the cards; null for everyone.
 * @param props.leaving - Whether it's fading out.
 * @param props.darkening - Whether it's fading to black for a reload.
 * @param props.fromDark - Whether it came back from a reload's dark start.
 * @param props.label - The tap's accessible name.
 * @param props.onEnd - Called by the tap.
 * @returns The overlay.
 */
export function ScreensaverOverlay({
  photos,
  start = null,
  settings,
  memberIds,
  leaving = false,
  darkening = false,
  fromDark = false,
  label,
  onEnd,
}: ScreensaverOverlayProps) {
  const reducedMotion = useReducedMotion();
  return (
    <button
      type="button"
      aria-label={label}
      data-testid="screensaver"
      className={cn(
        "fixed inset-0 z-50 cursor-default overflow-hidden bg-black transition-opacity ease-in-out",
        !fromDark && "starting:opacity-0",
        leaving ? "opacity-0" : "opacity-100",
      )}
      style={{ transitionDuration: `${String(leaving ? SCREENSAVER_LEAVE_MS : FADE_MS)}ms` }}
      // A click, not a pointer-down, as night mode's: gone before the pointer lifts, the overlay would pass the click to
      // the screen beneath.
      onClick={onEnd}
    >
      <PhotoSlideshow
        photos={photos}
        start={start}
        keepAs="screensaver"
        order={settings.order}
        slideMs={SLIDE_MS}
        fadeMs={FADE_MS}
        panZoom={settings.panZoom}
        fitOf={photoFit}
        playClips={settings.videos && !reducedMotion}
      >
        {(current) => (
          <ScreensaverCorner photo={current} settings={settings} memberIds={memberIds} />
        )}
      </PhotoSlideshow>
      {darkening && (
        // Over the photos and the corner, fading in from clear as it mounts.
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-40 bg-black transition-opacity ease-in-out starting:opacity-0"
          style={{ transitionDuration: `${String(RELOAD_FADE_MS)}ms` }}
        />
      )}
    </button>
  );
}

/** What the corners show: the photo on screen, for its caption line, the settings, and the display's members. */
interface ScreensaverCornerProps {
  readonly photo: Photo | undefined;
  readonly settings: ScreensaverSettings;
  readonly memberIds: readonly string[] | null;
}

/**
 * Keeps one element as tall as another as that one's content changes, written on the element rather than through
 * React so the first frame has it. The first height is set outright; a later one eases in by the element's transition.
 *
 * @param source - The element whose height to follow.
 * @param target - The element given that height.
 * @param on - Whether both are rendered: the observer starts again when they are.
 *
 * Side effects: a `ResizeObserver` on the source while mounted; the target's inline height.
 */
function useFollowHeight(
  source: RefObject<HTMLElement | null>,
  target: RefObject<HTMLElement | null>,
  on: boolean,
): void {
  useLayoutEffect(() => {
    const from = source.current;
    const to = target.current;
    if (!on || from === null || to === null) return undefined;
    const observer = new ResizeObserver(() => {
      to.style.height = `${String(from.offsetHeight)}px`;
    });
    observer.observe(from);
    return () => {
      observer.disconnect();
    };
  }, [source, target, on]);
}

// The bottom corners on their soft dark gradient (SPEC Section 8.9): the time and date, the weather while the
// household's is on, and the photo's caption and the day it was taken, each as the display's settings choose; and in
// the other corner the display's dashboard cards, one at a time for two photos each. Nothing with all off.
//
// Nothing here changes in one frame (#1643): each line crossfades to its new text, the caption line with the photo,
// and keeps its place while the photo has no caption, so the clock never moves; the gradient eases to the corner's
// height as a taller or shorter card turns in.
//
// The clock and the date keep their width whatever the cards say (#1647): they never wrap or move as a card turns or
// a caption changes. The cards have the rest, up to their own width, and cut a long line short; the caption has the
// room the lines above and the cards leave, and is cut short too.
function ScreensaverCorner({ photo, settings, memberIds }: ScreensaverCornerProps) {
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const household = useHousehold();
  const weather = useCurrentWeather();
  const now = useNow(timeZone);
  const cornerRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const cards = settings.cards && settings.cardKinds.length > 0;
  const on = settings.clock || settings.weather || settings.caption || cards;
  useFollowHeight(cornerRef, shadeRef, on);
  if (!on) return null;
  const conditions =
    settings.weather && weather.data?.status === "ok" ? weather.data.current : null;
  const taken = photo?.takenAt
    ?.toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toLocaleString(locale, { day: "numeric", month: "long", year: "numeric" });
  const line = settings.caption ? [photo?.caption, taken].filter(Boolean).join(" · ") : "";
  const hourCycle = household.data?.timeFormat === "h24" ? "h23" : "h12";
  const time = now.toLocaleString(locale, { hour: "numeric", minute: "2-digit", hourCycle });
  const date = settings.clock
    ? now.toPlainDate().toLocaleString(locale, { weekday: "long", month: "long", day: "numeric" })
    : "";
  const kind = conditions === null ? null : weatherKind(conditions.code);
  const temperature = conditions === null ? "" : degrees(conditions.temperature, locale);
  // The date and the weather share a line, and change together, so neither jumps along it as the other's width does.
  const dateLine = [date, kind ?? "", String(conditions?.isDay ?? ""), temperature].join("\n");
  return (
    <>
      <div
        ref={shadeRef}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 z-30 bg-linear-to-t from-black/70 via-black/30 to-transparent transition-[height] ease-in-out"
        style={{ transitionDuration: `${String(FADE_MS)}ms` }}
      />
      <div
        ref={cornerRef}
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-30 grid items-end gap-12 px-12 pt-32 pb-10 text-white",
          // The lines' column is never narrower than its clock and date, and takes what the cards' column, up to a
          // card's width, leaves.
          cards
            ? "grid-cols-[minmax(max-content,1fr)_minmax(0,28rem)]"
            : "grid-cols-[minmax(max-content,1fr)]",
        )}
      >
        <div className="flex min-w-0 flex-col items-start gap-1 text-left">
          {settings.clock && (
            <Crossfade id={time} ms={FADE_MS}>
              <p className="text-wordmark font-extrabold whitespace-nowrap tabular-nums">{time}</p>
            </Crossfade>
          )}
          {(settings.clock || settings.weather) && (
            <Crossfade id={dateLine} ms={FADE_MS}>
              <p className="flex items-center gap-3 text-title font-semibold whitespace-nowrap">
                {date}
                {conditions !== null && kind !== null && (
                  <span className="flex items-center gap-2 tabular-nums">
                    <WeatherIcon kind={kind} isDay={conditions.isDay} className="size-6" />
                    {temperature}
                  </span>
                )}
              </p>
            </Crossfade>
          )}
          {settings.caption && (
            // As wide as its column, adding nothing to its width, so a long caption never pushes on the cards.
            <Crossfade id={line} ms={FADE_MS} className="w-0 min-w-full">
              {/* A photo without either keeps the line's height, so the lines above stay put. */}
              <p
                className="max-w-3xl truncate text-body text-white/80"
                data-testid={line === "" ? undefined : "screensaver-caption"}
              >
                {line === "" ? "\u00A0" : line}
              </p>
            </Crossfade>
          )}
        </div>
        {cards && (
          <ScreensaverCards
            kinds={settings.cardKinds}
            memberIds={memberIds}
            turnMs={SLIDE_MS * 2}
          />
        )}
      </div>
    </>
  );
}
