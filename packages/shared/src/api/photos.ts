// photos.ts: the photo library's wire contract: a photo as screens see it, and the pages of the library.

import * as z from "zod";
import { instantSchema } from "../temporal";
import { albumRefSchema } from "./albums";

/** Whether a photo is ready to show, or failed to render, which nobody sees. */
export const PHOTO_STATUSES = ["ready", "failed"] as const;

/** Why a photo couldn't be rendered: a format Lantern doesn't read, too large, or unreadable. */
export const PHOTO_ERROR_CODES = ["unsupported", "too_large", "corrupt"] as const;

/**
 * Where a library photo came from: Immich (PHO-1), a relative's approved upload kept in Lantern (PHO-8), or a linked
 * household's shared album (LNK-2). Recipe photos are never in the library.
 */
export const PHOTO_SOURCES = ["immich", "upload", "linked"] as const;

/**
 * The largest image Lantern reads, in bytes: a phone's full-resolution HEIC or JPEG fits. An Immich original past it
 * comes as Immich's preview (PHO-2).
 */
export const MAX_PHOTO_BYTES = 30 * 1024 * 1024;

/** A still, or a short video from Immich, kept as a clip with a poster (PHO-7). */
export const PHOTO_KINDS = ["image", "video"] as const;

export type PhotoStatus = (typeof PHOTO_STATUSES)[number];
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export type PhotoErrorCode = (typeof PHOTO_ERROR_CODES)[number];

/** A library photo. Its size and addresses are null for one that failed to render. */
export const photoSchema = z.object({
  id: z.uuid(),
  status: z.enum(PHOTO_STATUSES),
  /** Why rendering failed, when it did. */
  error: z.enum(PHOTO_ERROR_CODES).nullable(),
  source: z.enum(PHOTO_SOURCES),
  caption: z.string().nullable(),
  /** When it was taken, from its EXIF; null when it doesn't say. */
  takenAt: instantSchema.nullable(),
  createdAt: instantSchema,
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** A video's renditions are its poster's, and it plays from `clipUrl`. */
  displayUrl: z.string().nullable(),
  thumbUrl: z.string().nullable(),
  kind: z.enum(PHOTO_KINDS),
  /** A ready video's clip, which the media route serves in ranges; null for a still. */
  clipUrl: z.string().nullable(),
  /** A video's length in milliseconds; null for a still. */
  durationMs: z.int().nullable(),
  /**
   * Hidden (PHO-4): never true in the library, which leaves a hidden photo out, its files deleted (#1209); still sent,
   * so a bundle from before still reads the photo.
   */
  hidden: z.boolean(),
});

export type Photo = z.infer<typeof photoSchema>;

/** The largest page of GET /photos. */
export const MAX_PHOTO_PAGE = 100;

/**
 * How GET /photos orders a page: by when each photo was taken (`taken`, the library's order), or by when it was added
 * (`added`), so a photo taken long ago but added today leads, as Home's photos card wants of Recently added.
 */
export const PHOTO_ORDERS = ["taken", "added"] as const;

export type PhotoOrder = (typeof PHOTO_ORDERS)[number];

/** The query of GET /photos: a page, after the photo a previous page ended on. */
export const photosQuerySchema = z.object({
  /** The last photo of the previous page; none for the first. */
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PHOTO_PAGE).default(60),
  /** Only the photos of this album, or of Recently added. */
  album: albumRefSchema.optional(),
  order: z.enum(PHOTO_ORDERS).default("taken"),
});

/** A page of the library, newest first, and where the next one starts. */
export const photosResponseSchema = z.object({
  photos: z.array(photoSchema),
  /** The `after` of the next page; null on the last. */
  next: z.uuid().nullable(),
});

/** The path of PATCH /photos/:id. */
export const photoParamsSchema = z.object({ id: z.uuid() });

/**
 * Body of PATCH /photos/:id: hidden, for good, since its files are deleted (#1209). A caption is the photo's description
 * in Immich, never Lantern's.
 */
export const photoPatchSchema = z.object({ hidden: z.literal(true) });

/**
 * Response of POST /pictures: an avatar a member uploaded, kept as Lantern's own picture for PUT /me/avatar or an
 * admin's PATCH /members/:id to set (PHO-1). `url` is its thumbnail, as a member's `avatarUrl` is.
 */
export const uploadedPictureSchema = z.object({ id: z.uuid(), url: z.string() });

export type UploadedPicture = z.infer<typeof uploadedPictureSchema>;
export type PhotosQuery = z.infer<typeof photosQuerySchema>;
export type PhotosResponse = z.infer<typeof photosResponseSchema>;
export type PhotoPatch = z.infer<typeof photoPatchSchema>;
