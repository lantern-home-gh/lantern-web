// photo-writes.ts: the writes the Photos screen makes: hiding a photo, and deciding a relative's upload. Online only: a
// hidden photo leaves every screen and its files are deleted, and an upload's decision is the server's to carry out.
"use client";

import {
  apiFetch,
  createdUploadLinkSchema,
  photoSchema,
  type CreateUploadLinkRequest,
  type PhotoPatch,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Hides a photo for good (`PATCH /photos/:id`), which deletes its files on the server.
 *
 * @returns The mutation; its input is the photo and the change.
 */
export function useUpdatePhoto() {
  return useApiMutation(
    (input: { id: string; body: PhotoPatch }, headers) =>
      apiFetch(photoSchema, `/photos/${input.id}`, { method: "PATCH", body: input.body, headers }),
    ["photo", "album"],
  );
}

/**
 * Approves a relative's upload (`POST /uploads/:id/approve`, which the worker carries out) or declines it
 * (`POST /uploads/:id/decline`, which deletes it).
 *
 * @returns The mutation; its input is the upload and the decision.
 */
export function useDecideUpload() {
  return useApiMutation(
    (input: { id: string; decision: "approve" | "decline" }, headers) =>
      input.decision === "approve"
        ? apiFetch(z.object({ queued: z.literal(true) }), `/uploads/${input.id}/approve`, {
            method: "POST",
            headers,
          })
        : apiFetch(z.undefined(), `/uploads/${input.id}/decline`, { method: "POST", headers }),
    ["upload"],
  );
}

/**
 * Makes an upload link for a relative (`POST /upload-links`); its answer carries the token, shown this once.
 *
 * @returns The mutation; its input is who it's for and how long it lasts.
 */
export function useCreateUploadLink() {
  return useApiMutation(
    (input: CreateUploadLinkRequest, headers) =>
      apiFetch(createdUploadLinkSchema, "/upload-links", { method: "POST", body: input, headers }),
    ["upload"],
  );
}

/**
 * Revokes an upload link (`DELETE /upload-links/:id`); its page stops working at once.
 *
 * @returns The mutation; its input is the link.
 */
export function useRevokeUploadLink() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/upload-links/${input.id}`, { method: "DELETE", headers }),
    ["upload"],
  );
}
