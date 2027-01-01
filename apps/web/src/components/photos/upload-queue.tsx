// upload-queue.tsx: Sent by family, the relatives' photos waiting for an adult above the Photos grid: each one's preview,
// who it's from, its note, and Approve or Decline; the Photos screen shows it, and the gallery draws it.
"use client";

import type { WaitingUpload } from "@app/shared";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { LoadingImage } from "@/components/loading-image";
import { LIST_CARD } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { usePressed } from "@/lib/use-pressed";

/** The failures the queue words; any other reads as the general one. */
const KNOWN_ERRORS = new Set([
  "no_uploads_album",
  "immich_unreachable",
  "immich_unauthorized",
  "immich_trashed",
  "immich_not_found",
  "immich_bad_response",
  "corrupt",
  "too_large",
  "unsupported",
  "file_missing",
]);

export interface UploadQueueProps {
  readonly uploads: readonly WaitingUpload[];
  /** A waiting upload's photo, for its preview. */
  readonly previewUrl: (upload: WaitingUpload) => string;
  readonly onApprove: (upload: WaitingUpload) => void;
  readonly onDecline: (upload: WaitingUpload) => void;
  /** While a decision is being sent, the buttons wait. */
  readonly busy?: boolean;
}

/**
 * One upload's preview: the photo as sent, which Lantern has made no rendition of yet, or a placeholder where the
 * browser can't show it (a HEIC outside Safari).
 *
 * @param props - The photo's address and its description.
 * @param props.src - Its address.
 * @param props.alt - What it is.
 * @returns The preview.
 */
function Preview({ src, alt }: { readonly src: string; readonly alt: string }) {
  const t = useTranslations("app.photos.uploads");
  return (
    <LoadingImage
      src={src}
      alt={alt}
      width={80}
      height={80}
      failedLabel={t("noPreview")}
      className="size-20 shrink-0 rounded-lg object-cover"
    />
  );
}

/**
 * The queue, as a card list: each upload's preview, who it's from and when (in the household's zone), its note, and
 * Approve and Decline; one being added says so, and one whose approval failed says why.
 *
 * @param props - The uploads, their previews, and what the buttons do.
 * @returns The section, or nothing while none waits.
 */
export function UploadQueue(props: UploadQueueProps) {
  const { uploads, previewUrl, onApprove, onDecline, busy = false } = props;
  const t = useTranslations("app.photos.uploads");
  const press = usePressed(busy);
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  if (uploads.length === 0) return null;
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  return (
    <section aria-labelledby="upload-queue" className="flex flex-col gap-2">
      <h2
        id="upload-queue"
        className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
      >
        {t("title")}
      </h2>
      <p className="text-body text-text-muted">{t("description")}</p>
      <ul className={LIST_CARD}>
        {uploads.map((upload) => (
          <li key={upload.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Preview src={previewUrl(upload)} alt={t("preview", { name: upload.linkName })} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-semibold">{t("from", { name: upload.linkName })}</span>
              <span className="text-caption text-text-muted">
                {when.format(upload.createdAt.epochMilliseconds)}
              </span>
              {upload.note !== null && <span className="text-body">{upload.note}</span>}
              {upload.errorCode !== null && (
                <span role="alert" className="text-body text-member-coral-ink">
                  {KNOWN_ERRORS.has(upload.errorCode)
                    ? t(`errors.${upload.errorCode}` as "errors.other")
                    : t("errors.other")}
                </span>
              )}
            </div>
            {upload.approving ? (
              <span role="status" className="text-body text-text-muted">
                {t("approving")}
              </span>
            ) : (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  {...press(`approve/${upload.id}`, () => {
                    onApprove(upload);
                  })}
                >
                  {t("approve")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  {...press(`decline/${upload.id}`, () => {
                    onDecline(upload);
                  })}
                >
                  {t("decline")}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
