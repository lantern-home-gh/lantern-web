// route.ts: GET, PUT, and DELETE /api/v1/settings/ai: the household's AI provider read without its key, tested and
// saved, and set back to None.

import { getAiProvider, getDb, removeAiProvider, saveAiProvider } from "@app/core";
import { aiProviderBodySchema, type AiProviderBody, type AiProviderView } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/** The provider, never its key, or null for None. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  plan: "ai",
  auth: "required",
  handler: async ({ principal }): Promise<{ provider: AiProviderView | null }> => ({
    provider: await getAiProvider(getDb(), principal),
  }),
});

/**
 * Tests the provider with one small request and saves it; without a key, the stored one is tested, for the same
 * provider (and server origin) only. Admins only (403 otherwise); 422 `api_key_required` for Anthropic without a key
 * to use, or with an AI code (`ai_unauthorized`, `ai_unreachable`, ...) when the test fails. Network calls and side
 * effects: as saveAiProvider.
 */
export const PUT = defineRoute<AiProviderBody>({
  method: "PUT",
  plan: "ai",
  auth: "required",
  body: aiProviderBodySchema,
  handler: async ({ principal, body }): Promise<{ provider: AiProviderView }> => ({
    provider: await saveAiProvider(getDb(), principal, body),
  }),
});

/** Sets the provider to None, repeatably (204): its key is deleted. Admins only (403 otherwise). */
export const DELETE = defineRoute({
  method: "DELETE",
  plan: "ai",
  auth: "required",
  handler: async ({ principal }) => {
    await removeAiProvider(getDb(), principal);
    return noContent();
  },
});
