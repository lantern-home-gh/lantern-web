// recipe-photo-field.tsx: the recipe editor's cover photo: the photo as the box shows it, Upload a photo or Replace
// photo, and Remove photo. An upload is kept by the server at once and linked only when the recipe is saved.
"use client";

import type { RecipePhoto } from "@app/shared";
import { ImageIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { FocusableButton } from "@/components/focusable-button";
import { LoadingImage } from "@/components/loading-image";
import { FieldDescription } from "@/components/ui/field";
import { useMediaSrc } from "@/lib/media-src";
import {
  pictureUploadFailure,
  useUploadRecipePhoto,
  type PictureUploadFailure,
} from "@/lib/picture-upload";

export interface RecipePhotoFieldProps {
  /** The cover photo shown now: the recipe's own, one uploaded in its place, or none. */
  readonly photo: RecipePhoto | null;
  /** Called with the photo uploaded, or with null for Remove. */
  readonly onChange: (photo: RecipePhoto | null) => void;
  /** Holds both buttons, while the recipe saves or the device is offline. */
  readonly disabled?: boolean;
}

/**
 * The cover photo's field. Upload a photo (Replace photo once there is one) opens the device's own picker, then shrinks
 * the photo and sends it (`useUploadRecipePhoto`), handing on the photo the server kept; a refusal is said in words
 * under it. Remove photo hands on null and moves the focus to the upload button, since Remove goes away.
 *
 * @param props - The photo, what a change does, and whether it's held.
 * @param props.photo - The cover photo shown now.
 * @param props.onChange - Called with the photo uploaded, or null for Remove.
 * @param props.disabled - Holds both buttons.
 * @returns The field.
 *
 * Side effects: an upload writes the photo on the server (POST /recipes/photos), which links nothing until Save.
 */
export function RecipePhotoField({ photo, onChange, disabled = false }: RecipePhotoFieldProps) {
  const t = useTranslations("app.recipes.editor");
  const failed = useTranslations("photos.picker.uploadFailed");
  const media = useMediaSrc();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLButtonElement>(null);
  const send = useUploadRecipePhoto();
  const [failure, setFailure] = useState<PictureUploadFailure | null>(null);
  const busy = disabled || send.isPending;
  const sendFile = (file: File) => {
    setFailure(null);
    send.mutate(
      { file },
      {
        onSuccess: onChange,
        onError: (error) => {
          setFailure(pictureUploadFailure(error));
        },
      },
    );
  };
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-help`}
      className="flex flex-col gap-2"
    >
      <span id={`${id}-label`} className="text-body font-semibold">
        {t("photo")}
      </span>
      <div className="flex flex-wrap items-center gap-4">
        {/* The box's own 4:3 crop of Lantern's thumbnail (#240), so the cover looks here as it will there. */}
        <span
          aria-hidden
          className="flex aspect-[4/3] w-40 shrink-0 items-center justify-center overflow-hidden rounded-card bg-surface-muted text-text-muted"
        >
          {photo === null ? (
            <ImageIcon className="size-6" />
          ) : (
            <LoadingImage
              src={media(photo.thumbUrl)}
              alt=""
              width={480}
              height={360}
              className="size-full object-cover"
            />
          )}
        </span>
        <div className="flex flex-wrap gap-2">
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
            ref={uploadRef}
            type="button"
            variant="outline"
            pending={send.isPending}
            disabled={busy}
            onClick={() => {
              inputRef.current?.click();
            }}
          >
            {send.isPending
              ? t("uploadingPhoto")
              : photo === null
                ? t("uploadPhoto")
                : t("replacePhoto")}
          </FocusableButton>
          {photo !== null && (
            <FocusableButton
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                onChange(null);
                uploadRef.current?.focus();
              }}
            >
              {t("removePhoto")}
            </FocusableButton>
          )}
        </div>
      </div>
      <FieldDescription id={`${id}-help`}>{t("photoHelp")}</FieldDescription>
      {failure !== null && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {failed(failure)}
        </p>
      )}
    </div>
  );
}
