// ai-writes.ts: the writes Settings → AI makes: testing and saving the provider, and setting it back to None. Online
// only; each refreshes the provider and AI's status through the `ai` prefix, which shows or hides AI everywhere.
"use client";

import { aiProviderResponseSchema, apiFetch, type AiProviderBody } from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Tests the provider with one small request and saves it (`PUT /settings/ai`). Without a key, the stored one is kept,
 * for the same provider and server.
 *
 * @returns The mutation; its input is the body.
 */
export function useSaveAiProvider() {
  return useApiMutation(
    (body: AiProviderBody, headers) =>
      apiFetch(aiProviderResponseSchema, "/settings/ai", { method: "PUT", body, headers }),
    ["ai"],
  );
}

/**
 * Sets the provider to None (`DELETE /settings/ai`): its key is deleted, and AI leaves every screen.
 *
 * @returns The mutation; its input is empty.
 */
export function useRemoveAiProvider() {
  return useApiMutation(
    (_input: object, headers) =>
      apiFetch(z.undefined(), "/settings/ai", { method: "DELETE", headers }),
    ["ai"],
  );
}
