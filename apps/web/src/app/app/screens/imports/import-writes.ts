// import-writes.ts: the writes the Imports screen makes: starting an AI import of pasted text or a file, and applying
// what its review chose. Online only; the worker reads an import, and its `ai_import` notices refresh the screen.
"use client";

import {
  aiApplyResponseSchema,
  aiImportSchema,
  apiFetch,
  type AiApplyBody,
  type AiImportBody,
} from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";
import { reportEvent } from "@/lib/reports";

/**
 * Starts an import (`POST /ai/imports`): queued for the worker, which reads it into proposals.
 *
 * @returns The mutation; its input is the text, and it answers the import, queued.
 */
export function useStartImport() {
  return useApiMutation(
    (body: AiImportBody, headers) =>
      apiFetch(aiImportSchema, "/ai/imports", { method: "POST", body, headers }).then((made) => {
        reportEvent({ name: "ai.import_started", fields: { kind: "text" } });
        return made;
      }),
    ["ai_import"],
  );
}

/**
 * Starts an import of a PDF or a photo (`POST /ai/imports/file`), the file as the body; the server judges it by its
 * first bytes, whatever its name or type say.
 *
 * @returns The mutation; its input is the file, and it answers the import, queued.
 */
export function useStartFileImport() {
  return useApiMutation(
    ({ file }: { file: File }, headers) =>
      apiFetch(aiImportSchema, "/ai/imports/file", { method: "POST", file, headers }).then(
        (made) => {
          const kind = file.type === "application/pdf" ? "pdf" : "photo";
          reportEvent({ name: "ai.import_started", fields: { kind } });
          return made;
        },
      ),
    ["ai_import"],
  );
}

/**
 * Applies the proposals the reviewer chose (`POST /ai/imports/:id/apply`), refreshing the import and what it wrote.
 *
 * @returns The mutation; its input is the import's id and the chosen proposals, and it answers the counts written.
 */
export function useApplyImport() {
  return useApiMutation(
    ({ id, body }: { id: string; body: AiApplyBody }, headers) =>
      apiFetch(aiApplyResponseSchema, `/ai/imports/${id}/apply`, { method: "POST", body, headers }),
    ["ai_import", "event", "list", "meal_entry"],
  );
}
