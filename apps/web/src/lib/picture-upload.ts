// picture-upload.ts: a photo chosen for an avatar or a recipe's cover, shrunk in the browser and uploaded as Lantern's
// own.

import {
  ApiError,
  apiFetch,
  recipePhotoSchema,
  uploadedPictureSchema,
  type RecipePhoto,
  type UploadedPicture,
} from "@app/shared";
import { useApiMutation } from "./api-mutation";

/**
 * The longest edge a photo is sent at: twice the largest an avatar is drawn, with room for a crop, and the edge a
 * recipe's photo is kept at.
 */
export const UPLOAD_EDGE = 1600;

/** The largest file the server takes (15 MB), checked first for a file the browser couldn't shrink. */
export const PICTURE_LIMIT = 15 * 1024 * 1024;

/** The refusals an upload is worded by; anything else is `failed`. */
export const PICTURE_UPLOAD_FAILURES = [
  "file_too_large",
  "unsupported_file",
  "unreadable_file",
  "too_many_uploads",
  "storage_full",
  "failed",
] as const;

export type PictureUploadFailure = (typeof PICTURE_UPLOAD_FAILURES)[number];

/**
 * The size a picture is drawn at to fit within a square, keeping its shape and never enlarging it.
 *
 * @param width - Its width, in pixels.
 * @param height - Its height, in pixels.
 * @param max - The square's side.
 * @returns The size to draw it at, at least a pixel each way.
 */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { readonly width: number; readonly height: number } {
  if (width <= max && height <= max) return { width, height };
  const scale = max / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * A photo made ready to send: drawn upright at most {@link UPLOAD_EDGE} pixels on its longest edge, as a JPEG over white
 * (a transparent picture would otherwise turn black), so a phone's photo of several megabytes arrives as a few hundred
 * kilobytes without its EXIF, and Safari's HEIC photos, which it decodes itself, arrive as JPEGs the server reads. A
 * file the browser can't decode is sent as it is, for the server to judge.
 *
 * @param file - The file chosen.
 * @returns The JPEG to send, or the file itself.
 */
export async function shrinkForUpload(file: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height, UPLOAD_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (context === null) return file;
    context.fillStyle = "white";
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.9);
    });
    return blob ?? file;
  } finally {
    bitmap.close();
  }
}

/**
 * Which refusal an upload's error was, for its words.
 *
 * @param error - What the upload threw.
 * @returns The server's code where it's one of {@link PICTURE_UPLOAD_FAILURES}, otherwise `failed`.
 */
export function pictureUploadFailure(error: unknown): PictureUploadFailure {
  const code = error instanceof ApiError ? error.problem.code : undefined;
  return PICTURE_UPLOAD_FAILURES.find((known) => known === code) ?? "failed";
}

/**
 * A photo shrunk ({@link shrinkForUpload}) and ready to send, refused here when it's still past the server's limit.
 *
 * @param file - The file chosen.
 * @returns What to send.
 * @throws ApiError `file_too_large` for a file the browser couldn't shrink under 15 MB, so it isn't sent at all.
 */
async function readyToSend(file: Blob): Promise<Blob> {
  const shrunk = await shrinkForUpload(file);
  if (shrunk.size > PICTURE_LIMIT) {
    throw new ApiError({
      type: "about:blank",
      title: "Too large",
      status: 422,
      code: "file_too_large",
    });
  }
  return shrunk;
}

/**
 * Uploads a photo as a picture (`POST /pictures`), shrunk first, online only. Nothing is set yet: the caller saves the
 * picture's id as an avatar.
 *
 * @returns The mutation; its input is the file chosen, its result the picture's id and thumbnail.
 */
export function useUploadPicture() {
  return useApiMutation(
    async ({ file }: { file: Blob }, headers): Promise<UploadedPicture> =>
      apiFetch(uploadedPictureSchema, "/pictures", {
        method: "POST",
        file: await readyToSend(file),
        headers,
      }),
    [],
  );
}

/**
 * Uploads a recipe's cover photo (`POST /recipes/photos`), shrunk first, online only. Nothing is linked yet: the
 * recipe's save sends the photo's id.
 *
 * @returns The mutation; its input is the file chosen, its result the photo as a recipe carries it.
 */
export function useUploadRecipePhoto() {
  return useApiMutation(
    async ({ file }: { file: Blob }, headers): Promise<RecipePhoto> =>
      apiFetch(recipePhotoSchema, "/recipes/photos", {
        method: "POST",
        file: await readyToSend(file),
        headers,
      }),
    [],
  );
}
