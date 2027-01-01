// loading-image.tsx: an image that pulses as a skeleton in its own box until it has loaded, then fades in, or shows a
// placeholder if it can't load, so a slow connection never shows a blank box or a broken picture (#1956).

// Every image Lantern draws goes through it but the slideshow's, which waits for each photo itself
// (loading-image.test.ts keeps it that way). A household photo that fails is reported, with the server's reason, while
// the household sends reports (#2049), and asks again once it may load (image-retry.ts).
"use client";

import { ImageOffIcon } from "lucide-react";
import Image from "next/image";
import { useState, type CSSProperties } from "react";
import { reportImageFailure } from "@/lib/image-reports";
import { useImageRetry } from "@/lib/image-retry";
import { cn } from "@/lib/utils";

/** Where an image is in loading. */
type ImageLoad = "loading" | "loaded" | "failed";

export interface LoadingImageProps {
  /** Where it loads from: a media address already through `useMediaSrc`, or a blob's. */
  readonly src: string;
  /** Its text alternative; empty for one beside its own words. */
  readonly alt: string;
  /** Its size in pixels, or its rendition's: they give its box a shape before it loads, as an `<img>`'s do. */
  readonly width: number;
  readonly height: number;
  /** What the box says when the image fails, for one whose failure has a reason to give; `alt` otherwise. */
  readonly failedLabel?: string;
  /** Its box's size, shape, fit, and place, the same whether loading, loaded, or failed. */
  readonly className?: string;
  /** Called once it has loaded, with the element, for its natural size. */
  readonly onLoad?: (image: HTMLImageElement) => void;
}

/**
 * The image, unoptimised (Lantern makes its own renditions). While it loads, its own box is a skeleton, so nothing
 * moves when it arrives; it then fades in. One that fails is a box of the same classes with an image-off icon, sized by
 * the image's own width and shape unless its classes say otherwise, named by `failedLabel` or `alt` when there is one.
 *
 * A new `src` starts over as loading.
 *
 * Side effects: a household photo that fails is reported (`reportImageFailure`), and starts over as loading when failed
 * images ask again (`useImageRetry`).
 */
export function LoadingImage({
  src,
  alt,
  width,
  height,
  failedLabel = alt,
  className,
  onLoad,
}: LoadingImageProps) {
  const [load, setLoad] = useState<{ readonly src: string; readonly state: ImageLoad }>({
    src,
    state: "loading",
  });
  const state = load.src === src ? load.state : "loading";
  useImageRetry(state === "failed" ? src : null, () => {
    setLoad({ src, state: "loading" });
  });
  if (state === "failed") {
    // NOTE: an <img> whose load failed draws the browser's broken picture, which no class takes away, so a box stands
    // in for it. Its width and shape come from the image's own, as an <img>'s attributes would give them, unless the
    // caller's classes set them.
    const size = {
      "--image-width": `${String(width)}px`,
      "--image-ratio": `${String(width)} / ${String(height)}`,
    } as CSSProperties;
    return (
      <span
        data-slot="loading-image"
        data-state="failed"
        role={failedLabel === "" ? undefined : "img"}
        aria-label={failedLabel === "" ? undefined : failedLabel}
        aria-hidden={failedLabel === "" ? true : undefined}
        style={size}
        className={cn(
          "flex w-(--image-width) max-w-full aspect-(--image-ratio) items-center justify-center overflow-hidden bg-surface-muted text-text-muted",
          className,
        )}
      >
        <ImageOffIcon className="size-6 max-h-1/2 max-w-1/2" />
      </span>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      unoptimized
      data-slot="loading-image"
      data-state={state}
      onLoad={(event) => {
        const image = event.currentTarget;
        // next/image also calls this for an image that was complete when it mounted, a failed one included, which has
        // no size.
        if (image.naturalWidth === 0) {
          setLoad({ src, state: "failed" });
          void reportImageFailure(src);
          return;
        }
        setLoad({ src, state: "loaded" });
        onLoad?.(image);
      }}
      onError={() => {
        setLoad({ src, state: "failed" });
        void reportImageFailure(src);
      }}
      className={cn(className, state === "loading" ? "loading-pulse" : "loading-arrive")}
    />
  );
}
