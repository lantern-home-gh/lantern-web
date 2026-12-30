// uploads.ts: the wire contract of upload links: the links adults make for relatives without a login, and
// what the public upload page reads and sends.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** An upload link, as adults see it; its token is shown only when made. */
export const uploadLinkSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  expiresAt: instantSchema.nullable(),
  lastUsedAt: instantSchema.nullable(),
  createdAt: instantSchema,
  /** Its uploads waiting for an adult. */
  waiting: z.int().nonnegative(),
  /**
   * Whether its photos are approved as they arrive (PHO-8). Optional, since a list a browser cached before it, and a
   * server from before it, lack it; missing reads as off.
   */
  autoApprove: z.boolean().optional(),
});

export type UploadLink = z.infer<typeof uploadLinkSchema>;

/** `GET /upload-links`: the live links, newest first. */
export const uploadLinksResponseSchema = z.array(uploadLinkSchema);

/**
 * `POST /upload-links`: who it's for, how many days it lasts, or null for until revoked, and whether its photos are
 * approved as they arrive; left out, as an older app does, they wait for an adult.
 */
export const createUploadLinkRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  expiresInDays: z.int().min(1).max(365).nullable(),
  autoApprove: z.boolean().optional(),
});

export type CreateUploadLinkRequest = z.infer<typeof createUploadLinkRequestSchema>;

/** `PATCH /upload-links/:id`: whether the link's photos are approved as they arrive, from now on. */
export const uploadLinkPatchSchema = z.object({ autoApprove: z.boolean() });

export type UploadLinkPatch = z.infer<typeof uploadLinkPatchSchema>;

/** What making a link answers: the link, and its token, shown this once (the page is `/upload/<token>`). */
export const createdUploadLinkSchema = z.object({
  link: uploadLinkSchema,
  token: z.string().min(32),
});

export type CreatedUploadLink = z.infer<typeof createdUploadLinkSchema>;

/**
 * `GET /upload/:token`: what an upload link's page shows: the household's name, and whether photos sent wait for an
 * adult or are approved as they arrive, so the page can say which; nothing more.
 */
export const uploadPageSchema = z.object({ household: z.string(), autoApprove: z.boolean() });

export type UploadPage = z.infer<typeof uploadPageSchema>;

/** `POST /upload/:token`: the photo kept, waiting for an adult or, through a link that approves them, being added. */
export const uploadReceivedSchema = z.object({ id: z.uuid() });

/** The header carrying a relative's note with a photo, URI-encoded, since a header holds ASCII only. */
export const UPLOAD_NOTE_HEADER = "x-upload-note";

/** A relative's upload waiting for an adult, as the approval queue shows it. */
export const waitingUploadSchema = z.object({
  id: z.uuid(),
  /** The link it came through, named for who it's for. */
  linkName: z.string(),
  note: z.string().nullable(),
  mimeType: z.string(),
  bytes: z.int().nonnegative(),
  createdAt: instantSchema,
  /** Approved, and the worker is carrying it out. */
  approving: z.boolean(),
  /** Why the last approval failed, so it's waiting again. */
  errorCode: z.string().nullable(),
});

export type WaitingUpload = z.infer<typeof waitingUploadSchema>;

/** `GET /uploads`: the uploads waiting, the newest first. */
export const waitingUploadsResponseSchema = z.array(waitingUploadSchema);
