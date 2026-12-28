// photo-grid.tsx: the library's photos as a grid of square tiles, in columns of about 9rem that fill the width, asking
// for the next page as its end scrolls into view.
"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { scrollingAncestor } from "@/lib/scrolling-ancestor";
import { focusRowProps } from "@/lib/use-focus-handoff";

export interface PhotoGridProps<Photo> {
  readonly photos: readonly Photo[];
  /** A photo's tile, usually a `PhotoTile`. */
  readonly tile: (photo: Photo) => ReactNode;
  readonly keyOf: (photo: Photo) => string;
  /** Names the grid's list. */
  readonly label: string;
  /** Whether more photos follow this page. */
  readonly hasMore?: boolean;
  /** Asks for the next page; called when the grid's end comes within a screen of view. */
  readonly onEnd?: () => void;
  /**
   * The box the grid scrolls in: the look-ahead measures its screen from it, since a look-ahead measured from the
   * viewport can't see past a nested scroll box's edge. Without it, the grid's nearest scrolling ancestor, such as the
   * app's frame (`scrollingAncestor`).
   */
  readonly scrollRef?: RefObject<HTMLElement | null>;
}

/**
 * The grid. Columns are about 9rem, so a display, whose type is larger, shows bigger tiles, and a phone two or three
 * across. The next page is asked for once the grid's end comes within a screen of the box it scrolls in (`scrollRef`,
 * or else its nearest scrolling ancestor, or the viewport), so scrolling seldom waits.
 *
 * Side effects: an IntersectionObserver on the grid's end while more photos follow.
 */
export function PhotoGrid<Photo>({
  photos,
  tile,
  keyOf,
  label,
  hasMore = false,
  onEnd,
  scrollRef,
}: PhotoGridProps<Photo>) {
  const endRef = useRef<HTMLDivElement>(null);
  const count = photos.length;
  useEffect(() => {
    const end = endRef.current;
    if (!hasMore || onEnd === undefined || end === null) return undefined;
    // NOTE: with no root, the margin only widens the viewport, and a nested scroll box still clips the grid's end at its
    // own edge, so the next page waited until the end was on screen (#1375). The scroll box as the root widens that box.
    // A new observer reports at once, so one made again after each page asks again while the end is still in reach.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onEnd();
      },
      {
        root: scrollRef?.current ?? scrollingAncestor(end),
        rootMargin: "100% 0px",
      },
    );
    observer.observe(end);
    return () => {
      observer.disconnect();
    };
  }, [hasMore, onEnd, scrollRef, count]);
  return (
    <div className="flex flex-col">
      <ul aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
        {photos.map((photo) => (
          // Each tile is a row a screen can hand the focus to (`focusTargetAfter`), by the photo's key.
          <li key={keyOf(photo)} {...focusRowProps(keyOf(photo))}>
            {tile(photo)}
          </li>
        ))}
      </ul>
      {hasMore && <div ref={endRef} aria-hidden className="h-px" />}
    </div>
  );
}
