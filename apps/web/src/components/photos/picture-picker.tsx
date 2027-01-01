// picture-picker.tsx: choosing a picture from the photo library, or for an avatar uploading one: a member's photo
// avatar, a routine step's picture, or a reward's. The server makes a picture of the photo as the form is saved.
"use client";

import { ImageIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { FocusableButton } from "@/components/focusable-button";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { LoadingImage } from "@/components/loading-image";
import { Button } from "@/components/ui/button";
import { useHousehold, usePhotos } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useMediaSrc } from "@/lib/media-src";
import {
  type PictureUploadFailure,
  pictureUploadFailure,
  useUploadPicture,
} from "@/lib/picture-upload";
import { photoDay, photoDayFormat } from "./photo-day";

/** A picture as a form holds it: the photo's or the picture's id and its thumbnail, or nothing for none. */
export interface PictureValue {
  readonly id: string | null;
  readonly url: string | null;
}

/**
 * The picker: the picture chosen so far (or an empty frame), Choose or Change, Upload where asked, and Remove. Choose
 * opens the library's ready photos, newest first, as a grid of thumbnails, one tap choosing a photo and closing it; the
 * library loads only once it opens. Upload opens the device's own picker, then shrinks the photo and sends it
 * (`useUploadPicture`), online only, handing on the picture the server kept; a refusal is said in words under it.
 *
 * @param props - Its label, the value, and what a change does.
 * @param props.label - What the picture is for ("Photo"), which titles the library's dialog.
 * @param props.value - The picture so far.
 * @param props.onChange - Called with the photo chosen or uploaded, or with nothing for Remove.
 * @param props.round - Shows the picture as a circle, as an avatar is.
 * @param props.library - Offers the library (on by default); off where the plan has no photos.
 * @param props.upload - Offers uploading a photo: only an avatar takes one (PHO-1).
 * @param props.disabled - Holds every button while the caller saves.
 */
export function PicturePicker({
  label,
  value,
  onChange,
  round = false,
  library = true,
  upload = false,
  disabled = false,
}: {
  readonly label: string;
  readonly value: PictureValue;
  readonly onChange: (value: PictureValue) => void;
  readonly round?: boolean;
  readonly library?: boolean;
  readonly upload?: boolean;
  readonly disabled?: boolean;
}) {
  const media = useMediaSrc();
  const t = useTranslations("photos.picker");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // The first of the buttons, where the focus goes once Remove, which it was on, goes away.
  const firstRef = useRef<HTMLButtonElement>(null);
  const send = useUploadPicture();
  const [failure, setFailure] = useState<PictureUploadFailure | null>(null);
  const busy = disabled || send.isPending;
  const sendFile = (file: File) => {
    setFailure(null);
    send.mutate(
      { file },
      {
        onSuccess: (picture) => {
          onChange({ id: picture.id, url: picture.url });
        },
        onError: (error) => {
          setFailure(pictureUploadFailure(error));
        },
      },
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        aria-hidden
        className={cn(
          "flex size-12 shrink-0 items-center justify-center overflow-hidden bg-surface-muted text-text-muted",
          round ? "rounded-full" : "rounded-lg",
        )}
      >
        {value.url === null ? (
          <ImageIcon className="size-5" />
        ) : (
          <LoadingImage
            src={media(value.url)}
            alt=""
            width={480}
            height={360}
            className="size-full object-cover"
          />
        )}
      </span>
      {library && (
        <FocusableButton
          ref={firstRef}
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            setOpen(true);
          }}
        >
          {upload ? t("fromLibrary") : value.id === null ? t("choose") : t("change")}
        </FocusableButton>
      )}
      {upload && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared, so choosing the same file again after a failure sends it again.
              if (inputRef.current !== null) inputRef.current.value = "";
              if (file !== undefined) sendFile(file);
            }}
          />
          <FocusableButton
            ref={library ? undefined : firstRef}
            type="button"
            variant="outline"
            size="sm"
            pending={send.isPending}
            disabled={busy}
            onClick={() => {
              inputRef.current?.click();
            }}
          >
            {send.isPending ? t("uploading") : t("upload")}
          </FocusableButton>
        </>
      )}
      {value.id !== null && (
        <FocusableButton
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            onChange({ id: null, url: null });
            firstRef.current?.focus();
          }}
        >
          {t("remove")}
        </FocusableButton>
      )}
      {failure !== null && (
        <p role="alert" className="basis-full text-caption text-member-coral-ink">
          {t(`uploadFailed.${failure}`)}
        </p>
      )}
      <DialogPresence>
        {open && (
          <LibraryDialog
            title={label}
            onClose={() => {
              setOpen(false);
            }}
            onPick={(picked) => {
              onChange(picked);
              setOpen(false);
            }}
          />
        )}
      </DialogPresence>
    </div>
  );
}

/**
 * The library as a grid to pick from, page by page. Each photo is named by its caption, or by its day without one, as
 * the library's tiles are.
 *
 * @param props - Its title, and what closing and picking do.
 * @param props.title - The dialog's title.
 * @param props.onClose - Called as it closes without a pick.
 * @param props.onPick - Called with the photo picked.
 */
function LibraryDialog({
  title,
  onClose,
  onPick,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly onPick: (value: PictureValue) => void;
}) {
  const media = useMediaSrc();
  const t = useTranslations("photos.picker");
  const locale = useLocale();
  const household = useHousehold();
  const dayFormat = photoDayFormat(locale, household.data?.timezone ?? "UTC");
  const photos = usePhotos(null);
  const ready = (photos.data?.pages.flatMap((page) => page.photos) ?? []).filter(
    (photo) => photo.status === "ready" && photo.thumbUrl !== null && !photo.hidden,
  );
  return (
    <ResponsiveDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      className="sm:max-w-lg"
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">{title}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody>
        {photos.isPending ? null : ready.length === 0 ? (
          <p className="text-body text-text-muted">{t("empty")}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {ready.map((photo) => (
                <li key={photo.id}>
                  <button
                    type="button"
                    aria-label={photo.caption ?? t("dated", { day: photoDay(photo, dayFormat) })}
                    onClick={() => {
                      onPick({ id: photo.id, url: photo.thumbUrl });
                    }}
                    className="block aspect-square w-full overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <LoadingImage
                      src={media(photo.thumbUrl ?? "")}
                      alt=""
                      width={480}
                      height={360}
                      className="size-full object-cover"
                    />
                  </button>
                </li>
              ))}
            </ul>
            {photos.hasNextPage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-center"
                pending={photos.isFetchingNextPage}
                onClick={() => {
                  void photos.fetchNextPage();
                }}
              >
                {t("more")}
              </Button>
            )}
          </div>
        )}
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
