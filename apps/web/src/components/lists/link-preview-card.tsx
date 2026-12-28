// link-preview-card.tsx: a link in a comment as a card, the way a messaging app shows one: the page's picture, its
// title, a line about it, and the site.
"use client";

import type { LinkPreview } from "@app/shared";
import { LinkIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { LoadingImage } from "@/components/loading-image";
import { QrCode } from "@/components/qr-code";
import { useMediaSrc } from "@/lib/media-src";
import type { Surface } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { cardWords, pictureShape } from "./comment-view";

/** The longest address a display draws as a code; past it the squares are too small for a phone's camera. */
const MAX_SCANNED = 600;

export interface LinkPreviewCardProps {
  readonly link: LinkPreview;
  /** Where it shows: a link that opens in the app, a code to scan on a display, which never leaves Lantern (DSP-5). */
  readonly surface: Surface;
  /** Whether its page is being fetched now, which pulses where the picture will be. */
  readonly loading?: boolean;
}

/**
 * The card. A page that couldn't be fetched, or that nobody fetched, still gets one: a link icon, what its address says
 * it is, and its site. In the app the whole card opens the page in a new tab.
 */
export function LinkPreviewCard({ link, surface, loading = false }: LinkPreviewCardProps) {
  const t = useTranslations("app.lists.comments");
  const media = useMediaSrc();
  const words = cardWords(link);
  const { image } = link;
  const shape = image === null ? null : pictureShape(image);
  const picture = image !== null && (
    <LoadingImage
      src={media(image.url)}
      // The title beside it names the page, and pages rarely describe their picture.
      alt=""
      width={image.width}
      height={image.height}
      className={cn(
        shape === "small" && "size-14 shrink-0 rounded-md bg-surface-muted object-contain",
        shape === "wide" && "h-auto max-h-64 w-full object-cover",
        // Light behind a tall picture, whatever the theme, since a shop's cut-outs are drawn for a white page.
        shape === "tall" && "h-auto max-h-72 w-full bg-white object-contain",
      )}
    />
  );
  const body = (
    <>
      {shape !== "small" && picture}
      {loading && <span aria-hidden className="loading-pulse block h-32 w-full" />}
      <span className="flex items-center gap-3 px-3 py-2.5">
        {shape === "small" && picture}
        {image === null && !loading && (
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-text-muted"
          >
            <LinkIcon className="size-4" />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-2 text-sm font-semibold wrap-anywhere">{words.title}</span>
          {words.description !== null && (
            <span className="line-clamp-2 text-xs text-text-muted wrap-anywhere">
              {words.description}
            </span>
          )}
          {words.site !== null && (
            <span className="truncate text-xs text-text-muted">{words.site}</span>
          )}
        </span>
        {surface === "display" && link.url.length <= MAX_SCANNED && (
          <QrCode value={link.url} label={t("scan", { title: words.title })} size={144} />
        )}
      </span>
    </>
  );
  const shell =
    "block w-full max-w-sm overflow-hidden rounded-card border border-border bg-surface";
  if (surface === "display") return <div className={shell}>{body}</div>;
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        shell,
        "transition-colors outline-none hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {body}
    </a>
  );
}
