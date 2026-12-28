// ai.ts: optional AI on the wire: the provider an admin chooses (never its key), why a call to one failed, and whether
// AI is on for the screens.

import * as z from "zod";

/** The provider: none (the default, and no AI anywhere), an OpenAI-compatible server, or Anthropic's API. */
export const AI_PROVIDER_KINDS = ["none", "openai", "anthropic"] as const;

export const aiProviderKindSchema = z.enum(AI_PROVIDER_KINDS);

export type AiProviderKind = z.infer<typeof aiProviderKindSchema>;

/** Why a call to the provider failed (docs/integrations/anthropic.md and openai-compatible.md, "Errors"). */
export const AI_ERROR_CODES = [
  "ai_unreachable",
  "ai_unauthorized",
  "ai_unknown_model",
  "ai_rate_limited",
  "ai_refused",
  "ai_bad_response",
] as const;

export const aiErrorCodeSchema = z.enum(AI_ERROR_CODES);

export type AiErrorCode = z.infer<typeof aiErrorCodeSchema>;

/** A model's name, as the provider knows it. */
const modelSchema = z.string().trim().min(1).max(200);

/** A key, as the provider issued it; left out, a save keeps the stored one (#832's rule). */
const apiKeySchema = z.string().trim().min(1).max(512).optional();

/**
 * Body of PUT /settings/ai: Anthropic, or an OpenAI-compatible server at an http(s) base without a user name or
 * password in it, since the address is shown and exported. `vision` says the model reads images.
 */
export const aiProviderBodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("anthropic"),
    model: modelSchema,
    apiKey: apiKeySchema,
    vision: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal("openai"),
    endpoint: z
      .string()
      .trim()
      .max(2048)
      .pipe(
        z.url({ protocol: /^https?$/ }).refine(
          (value) => {
            const url = new URL(value);
            return url.username === "" && url.password === "";
          },
          { message: "No user name or password in the address." },
        ),
      ),
    model: modelSchema,
    apiKey: apiKeySchema,
    vision: z.boolean().default(false),
  }),
]);

export type AiProviderBody = z.infer<typeof aiProviderBodySchema>;

/** The provider as Settings shows it: never its key, only whether one is stored. */
export const aiProviderSchema = z.object({
  kind: aiProviderKindSchema.exclude(["none"]),
  /** An OpenAI-compatible server's base; null for Anthropic. */
  endpoint: z.string().nullable(),
  model: z.string(),
  vision: z.boolean(),
  hasKey: z.boolean(),
});

export type AiProviderView = z.infer<typeof aiProviderSchema>;

/** Response of GET and PUT /settings/ai: the provider, or null for None. */
export const aiProviderResponseSchema = z.object({ provider: aiProviderSchema.nullable() });

/**
 * Response of GET /ai/status, for every screen: whether AI is on, and whether its model reads images. With None, the
 * screens show no AI at all (AI-1's acceptance).
 */
export const aiStatusSchema = z.object({ enabled: z.boolean(), vision: z.boolean() });

export type AiStatus = z.infer<typeof aiStatusSchema>;
