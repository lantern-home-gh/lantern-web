// list-comments.ts: an item's comments on the wire: a thread the household keeps on a list item or a to-do.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** The longest comment. */
export const MAX_COMMENT_TEXT = 2000;

/**
 * One of a comment's links and what its page said of itself. `waiting` until the server has fetched the page, which it
 * does only while the household's `linkPreviews` is on; `failed` when the page couldn't be fetched or said nothing.
 */
export const linkPreviewSchema = z.object({
  /** The address, as `commentLinks` reads it from the text. */
  url: z.string(),
  status: z.enum(["waiting", "ready", "failed"]),
  title: z.string().nullable(),
  description: z.string().nullable(),
  /** The site's own name ("Schoolhouse"); null when the page doesn't give one. */
  siteName: z.string().nullable(),
  /** Lantern's own copy of the page's picture (GET /media/:key), with its size. */
  image: z
    .object({
      url: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .nullable(),
});

export type LinkPreview = z.infer<typeof linkPreviewSchema>;

/** A comment as the board carries it with its item (LST-13). */
export const listCommentSchema = z.object({
  id: z.uuid(),
  /** Who wrote it; null once their member row is gone, which deactivating someone doesn't do. */
  memberId: z.uuid().nullable(),
  text: z.string(),
  createdAt: instantSchema,
  /** Its first links, in the text's order (`commentLinks`). Missing from answers stored before previews. */
  links: z.array(linkPreviewSchema).optional(),
});

export type ListComment = z.infer<typeof listCommentSchema>;

/** Body of POST /lists/:id/items/:itemId/comments, with an id minted in the browser so a replay adds nothing twice. */
export const newListCommentSchema = z.object({
  id: z.uuid().optional(),
  text: z.string().trim().min(1).max(MAX_COMMENT_TEXT),
});

export type NewListComment = z.infer<typeof newListCommentSchema>;

/** Path parameters of /lists/:id/items/:itemId/comments/:commentId. */
export const listCommentParamsSchema = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  commentId: z.uuid(),
});
