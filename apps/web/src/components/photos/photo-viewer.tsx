// photo-viewer.tsx: one photo at a time, full screen: the display rendition fitted to the screen, or a clip playing
// muted, its caption and date, previous and next by button, arrow key, or swipe, and the screen's own actions.
"use client";

import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, type KeyboardEvent, type ReactNode } from "react";
import { IconButton } from "@/components/icon-button";
import { LoadingImage } from "@/components/loading-image";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { useSwipe } from "@/lib/use-swipe";
import { useMediaSrc } from "@/lib/media-src";
import { fullScreenDialogClass } from "@/lib/safe-area";
import { cn } from "@/lib/utils";
import { steppedPhotoId, viewerIndex } from "./viewer-photo";

/** A photo as the viewer shows it. */
export interface ViewerPhoto {
  readonly id: string;
  /** Its display rendition, a Lantern media address; a clip's poster. */
  readonly displayUrl: string;
  /** A short video's clip (PHO-7); null or absent for a still. */
  readonly clipUrl?: string | null;
  readonly width: number;
  readonly height: number;
  readonly caption: string | null;
  /** The line under the caption, in words: when it was taken ("4 July 2031"). */
  readonly credit: string;
}

export interface PhotoViewerProps {
  readonly photos: readonly ViewerPhoto[];
  /** The id of the photo on screen; null while the viewer is closed. */
  readonly photoId: string | null;
  /** Shows another photo, or closes the viewer with null, as it also does once the photo on screen leaves `photos`. */
  readonly onPhotoChange: (id: string | null) => void;
  /** The screen's actions for the photo on screen, such as Hide, beside the close button. */
  readonly actions?: (photo: ViewerPhoto) => ReactNode;
  /**
   * Where the focus goes as the viewer closes: `true` for the tile that opened it, as by default, or another element
   * once that tile has left with its photo (hidden), so the focus isn't dropped on the page.
   */
  readonly finalFocus?: () => HTMLElement | true;
}

/**
 * The viewer, a dialog over the whole screen. The photo is fitted inside the space above its caption, never cropped.
 * Arrow keys and a swipe move to the previous and next photo, as the buttons do, and stop at either end, where the
 * buttons stay focusable, so the focus stays in the dialog and its arrow keys keep working. A clip plays muted with
 * the browser's controls, from its poster; under reduced motion it waits for Play. The photo is kept by its id, so a
 * refetch that adds or drops photos around it leaves it on screen.
 *
 * Side effects: calls `onPhotoChange(null)` once the photo on screen has left `photos`.
 */
export function PhotoViewer({
  photos,
  photoId,
  onPhotoChange,
  actions,
  finalFocus,
}: PhotoViewerProps) {
  const media = useMediaSrc();
  const t = useTranslations("photos.viewer");
  const reducedMotion = useReducedMotion();
  const index = viewerIndex(photos, photoId);
  const photo = index === null ? undefined : photos[index];
  // Another adult hid it, or a refetch left it past the pages loaded: the viewer closes and its owner forgets the id, so
  // it doesn't open again by itself should the photo come back into the list.
  const gone = photoId !== null && index === null;
  useEffect(() => {
    if (gone) onPhotoChange(null);
  }, [gone, onPhotoChange]);
  const go = (step: -1 | 1) => {
    const next = steppedPhotoId(photos, photoId, step);
    if (next !== null) onPhotoChange(next);
  };
  const swipe = useSwipe((direction) => {
    go(direction === "left" ? 1 : -1);
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") go(-1);
    if (event.key === "ArrowRight") go(1);
  };
  return (
    <Dialog
      open={photo !== undefined}
      onOpenChange={(open) => {
        if (!open) onPhotoChange(null);
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={finalFocus}
        onKeyDown={onKeyDown}
        // Clear of the phone's status bar, notch, and home indicator, which the app draws under (#1790).
        className={cn(fullScreenDialogClass(4), "gap-3")}
      >
        {photo !== undefined && index !== null && (
          <>
            <div className="flex items-center justify-end gap-2">
              {actions?.(photo)}
              <IconButton
                label={t("close")}
                variant="outline"
                onClick={() => {
                  onPhotoChange(null);
                }}
              >
                <XIcon />
              </IconButton>
            </div>
            <div
              className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center"
              {...swipe}
            >
              {photo.clipUrl == null ? (
                // Lantern's own display rendition, already sized for the screen; keyed by the photo, so the next one starts
                // as a skeleton rather than pulsing the last one's picture until it loads.
                <LoadingImage
                  key={photo.id}
                  src={media(photo.displayUrl)}
                  alt={photo.caption ?? ""}
                  width={photo.width}
                  height={photo.height}
                  className="max-h-full w-auto max-w-full rounded-lg object-contain"
                />
              ) : (
                // Keyed by the photo, so moving to the next clip starts it rather than keeping the last one's place.
                <video
                  key={photo.id}
                  src={media(photo.clipUrl)}
                  poster={media(photo.displayUrl)}
                  aria-label={photo.caption ?? t("untitled")}
                  controls
                  muted
                  playsInline
                  autoPlay={!reducedMotion}
                  preload="metadata"
                  className="max-h-full w-auto max-w-full rounded-lg object-contain"
                />
              )}
            </div>
            <div className="flex items-center gap-3">
              <IconButton
                label={t("previous")}
                variant="outline"
                focusableWhenDisabled
                disabled={index === 0}
                onClick={() => {
                  go(-1);
                }}
              >
                <ChevronLeftIcon />
              </IconButton>
              <div className="flex min-w-0 flex-1 flex-col items-center text-center">
                <DialogTitle className="truncate text-title">
                  {photo.caption ?? t("untitled")}
                </DialogTitle>
                <DialogDescription className="truncate text-body text-text-muted">
                  {photo.credit}
                </DialogDescription>
              </div>
              <IconButton
                label={t("next")}
                variant="outline"
                focusableWhenDisabled
                disabled={index === photos.length - 1}
                onClick={() => {
                  go(1);
                }}
              >
                <ChevronRightIcon />
              </IconButton>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
