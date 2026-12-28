// photo-tile.tsx: one photo in the library's grid: its square thumbnail, which opens the photo, or why it couldn't be
// rendered; a dot marks a new one, and a play badge with its length a clip.
"use client";

import type { PhotoErrorCode } from "@app/shared";
import { PlayIcon, TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { LoadingImage } from "@/components/loading-image";
import { cn } from "@/lib/utils";
import { useMediaSrc } from "@/lib/media-src";
import { clipLength, clipSeconds } from "./clip-length";

export interface PhotoTileProps {
  /** The thumbnail, a Lantern media address; null for a photo that failed to render. */
  readonly thumbUrl: string | null;
  /** The caption, which names the tile; none for a photo without one. */
  readonly caption: string | null;
  /** The day it was taken, or else added, in words (`photoDay`): names a tile without a caption. */
  readonly day: string;
  readonly status: "ready" | "failed";
  /** Why a failed photo couldn't be rendered. */
  readonly error?: PhotoErrorCode | null;
  /** Added since this device last looked. */
  readonly isNew?: boolean;
  /** A clip's length in milliseconds (PHO-7); null or absent for a still. */
  readonly durationMs?: number | null;
  /** Opens the photo; a tile without it, or a failed one, isn't a button. */
  readonly onOpen?: () => void;
}

/**
 * A tile: the 480×360 thumbnail cropped square, or the reason the photo couldn't be rendered. A ready photo's tile is
 * a button named by its caption, or by its day without one ("Photo from 4 July 2031"), so a grid of uncaptioned photos
 * isn't a row of the same name; "new" and a clip's length are in its name too, so the marks aren't colour alone. A
 * clip's thumbnail is its poster's.
 */
export function PhotoTile({
  thumbUrl,
  caption,
  day,
  status,
  error = null,
  isNew = false,
  durationMs = null,
  onOpen,
}: PhotoTileProps) {
  const media = useMediaSrc();
  const t = useTranslations("photos.tile");
  const name = [
    caption ?? t("dated", { day }),
    durationMs === null ? null : t("video", { seconds: clipSeconds(durationMs) }),
    isNew ? t("new") : null,
  ]
    .filter((part) => part !== null)
    .join(", ");
  const frame = "relative flex aspect-square w-full overflow-hidden rounded-xl bg-surface-muted";
  if (status !== "ready" || thumbUrl === null) {
    const reason = t(`errors.${error ?? "corrupt"}`);
    return (
      <div
        role="img"
        aria-label={t("failed", { reason })}
        className={cn(
          frame,
          "flex-col items-center justify-center gap-2 p-3 text-center text-caption text-member-coral-ink",
        )}
      >
        <TriangleAlertIcon aria-hidden className="size-6" />
        <span aria-hidden>{reason}</span>
      </div>
    );
  }
  const picture = (
    <>
      <LoadingImage
        src={media(thumbUrl)}
        alt=""
        width={480}
        height={360}
        className="size-full object-cover"
      />
      {isNew && (
        <span
          aria-hidden
          className="absolute top-2 right-2 size-3 rounded-full bg-brand ring-2 ring-surface"
        />
      )}
      {durationMs !== null && (
        <span
          aria-hidden
          className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-text/70 py-0.5 pr-2 pl-1.5 text-caption text-bg tabular-nums"
        >
          <PlayIcon className="size-3.5 fill-current" />
          {clipLength(durationMs)}
        </span>
      )}
    </>
  );
  if (onOpen === undefined) {
    return (
      <div role="img" aria-label={name} className={frame}>
        {picture}
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-label={name}
      onClick={onOpen}
      className={cn(
        frame,
        "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      )}
    >
      {picture}
    </button>
  );
}
