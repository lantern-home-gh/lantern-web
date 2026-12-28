// client.ts: the LLM client for optional AI import: one completion whose answer is JSON in a Zod schema, from
// Anthropic's API through its SDK, or from an OpenAI-compatible server (Ollama, LM Studio, vLLM) through fetch.

// The provider is the one an admin chose, so its address is trusted, as Immich's is (SPEC Section 10): it often lives on
// the LAN, so there's no SSRF guard, but limits of its own. Nothing here runs unless a provider is configured: with
// None, no client exists (#832). Answers are validated, never trusted; extraction retries once (#833).

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { AiErrorCode } from "@app/shared";
import * as z from "zod";
import { UnavailableError } from "../../errors";
import { serviceFetch } from "../../net/guarded-fetch";
import { readCappedBytes } from "../../net/read-body";

/** How long one completion may take: local models on modest hardware are slow. */
export const LLM_TIMEOUT_MS = 120_000;

/** The largest answer read from an OpenAI-compatible server. */
const MAX_ANSWER_BYTES = 1024 * 1024;

/** The longest answer asked for, in tokens: proposals for a busy term's newsletter fit well within it. */
const MAX_TOKENS = 16_000;

/** A provider as the client needs it. */
export type LlmConfig =
  | {
      readonly kind: "anthropic";
      readonly model: string;
      readonly apiKey: string;
    }
  | {
      readonly kind: "openai";
      /** The server's OpenAI-compatible base, such as `http://ollama:11434/v1`; `/chat/completions` is added. */
      readonly endpoint: string;
      readonly model: string;
      /** A key, for a server that wants one; local servers usually don't. */
      readonly apiKey: string | null;
    };

/** An image sent with the text, for a model that reads them (#838). */
export interface LlmImage {
  readonly mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  /** The image, base64 without line breaks. */
  readonly data: string;
}

/** One completion. */
export interface LlmRequest<T> {
  /** What the model is and does: the instructions. */
  readonly system: string;
  /** The material to work on. */
  readonly text: string;
  readonly images?: readonly LlmImage[];
  /** The answer's shape; also sent to the provider so it answers in it. */
  readonly schema: z.ZodType<T>;
  /** The schema's name, for providers that ask for one. */
  readonly name: string;
}

/** A provider's client: one completion, answered as the schema's value. */
export interface LlmClient {
  /**
   * Asks for one answer in the request's schema.
   *
   * @param request - The instructions, the material, and the schema.
   * @returns The answer, validated.
   * @throws UnavailableError with an `AI_ERROR_CODES` code: unreachable, unauthorized, unknown model, rate limited,
   *   refused, or an answer that isn't valid JSON in the schema (`ai_bad_response`).
   */
  complete<T>(request: LlmRequest<T>): Promise<T>;
}

/** What the clients depend on; tests pass a fake fetch. */
export interface LlmDependencies {
  readonly fetch?: typeof fetch;
}

/**
 * Fails with a code, as an integration that couldn't answer.
 *
 * @param code - Why.
 * @param message - For the admin, safe to show.
 * @returns The error, to throw.
 */
function failure(code: AiErrorCode, message: string): UnavailableError {
  return new UnavailableError(message, code);
}

/**
 * Lantern's code for an Anthropic SDK failure, most specific first: the SDK's classes say what went wrong, and a
 * failed parse of the answer is its base class.
 *
 * @param error - What the SDK threw.
 * @returns The error to throw.
 */
function anthropicFailure(error: unknown): unknown {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return failure("ai_unauthorized", "Anthropic refused the API key.");
  }
  if (error instanceof Anthropic.NotFoundError) {
    return failure("ai_unknown_model", "Anthropic doesn't know that model.");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return failure("ai_rate_limited", "Anthropic asked Lantern to slow down.");
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return failure("ai_unreachable", "Lantern couldn't reach Anthropic.");
  }
  if (error instanceof Anthropic.APIError) {
    return failure(
      "ai_bad_response",
      `Anthropic answered with an error (${String(error.status)}).`,
    );
  }
  if (error instanceof Anthropic.AnthropicError) {
    return failure("ai_bad_response", "Anthropic's answer wasn't in the shape Lantern asked for.");
  }
  return error;
}

/**
 * The client for Anthropic's API (docs/integrations/anthropic.md): structured output, so the answer is constrained
 * to the schema, then parsed with the format's own Zod parser. Thinking and effort are left at the model's defaults.
 *
 * @param config - The model and key.
 * @param deps - The fetch.
 * @returns The client.
 */
function anthropicClient(
  config: Extract<LlmConfig, { kind: "anthropic" }>,
  deps: LlmDependencies,
): LlmClient {
  const client = new Anthropic({
    apiKey: config.apiKey,
    timeout: LLM_TIMEOUT_MS,
    // No retries: an import records its failure for the reviewer and isn't run again, and a provider that stalled
    // would only stall again, holding the worker's one import at a time.
    maxRetries: 0,
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
  });
  return {
    async complete<T>(request: LlmRequest<T>): Promise<T> {
      // NOTE: messages.create, not messages.parse: parse reads the answer before Lantern can see a refusal, whose empty
      // text then fails as JSON. The format is the same, so the API still holds the answer to the schema, and its own
      // Zod parser reads it once the stop reason allows.
      const format = zodOutputFormat(request.schema);
      let message: Anthropic.Message;
      try {
        message = await client.messages.create({
          model: config.model,
          max_tokens: MAX_TOKENS,
          system: request.system,
          messages: [
            {
              role: "user",
              content: [
                ...(request.images ?? []).map((image) => ({
                  type: "image" as const,
                  source: {
                    type: "base64" as const,
                    media_type: image.mediaType,
                    data: image.data,
                  },
                })),
                { type: "text" as const, text: request.text },
              ],
            },
          ],
          output_config: { format },
        });
      } catch (error) {
        throw anthropicFailure(error);
      }
      if (message.stop_reason === "refusal") {
        throw failure("ai_refused", "Anthropic's model declined this request.");
      }
      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
      try {
        return format.parse(text);
      } catch (error) {
        throw anthropicFailure(error);
      }
    },
  };
}

/** An OpenAI-compatible answer, as far as Lantern reads it. */
const chatAnswerSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

/**
 * The client for an OpenAI-compatible server (docs/integrations/openai-compatible.md): `POST <endpoint>/chat/completions`
 * asking for `response_format: json_schema`. Not every server holds to the schema (Ollama's documentation doesn't
 * promise it), so the answer is parsed and validated here.
 *
 * @param config - The endpoint, the model, and any key.
 * @param deps - The fetch.
 * @returns The client.
 */
function openAiClient(
  config: Extract<LlmConfig, { kind: "openai" }>,
  deps: LlmDependencies,
): LlmClient {
  const send = deps.fetch ?? serviceFetch();
  const url = `${config.endpoint.replace(/\/+$/, "")}/chat/completions`;
  return {
    async complete<T>(request: LlmRequest<T>): Promise<T> {
      let response: Response;
      try {
        response = await send(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(config.apiKey === null ? {} : { authorization: `Bearer ${config.apiKey}` }),
          },
          body: JSON.stringify({
            model: config.model,
            max_tokens: MAX_TOKENS,
            messages: [
              { role: "system", content: request.system },
              {
                role: "user",
                content: [
                  { type: "text", text: request.text },
                  ...(request.images ?? []).map((image) => ({
                    type: "image_url",
                    image_url: { url: `data:${image.mediaType};base64,${image.data}` },
                  })),
                ],
              },
            ],
            response_format: {
              type: "json_schema",
              json_schema: {
                name: request.name,
                strict: true,
                schema: z.toJSONSchema(request.schema),
              },
            },
          }),
          signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
          redirect: "error",
        });
      } catch {
        throw failure("ai_unreachable", "Lantern couldn't reach the AI server.");
      }
      if (response.status === 401 || response.status === 403) {
        throw failure("ai_unauthorized", "The AI server refused the key.");
      }
      if (response.status === 404) {
        throw failure("ai_unknown_model", "The AI server doesn't know that model.");
      }
      if (response.status === 429) {
        throw failure("ai_rate_limited", "The AI server asked Lantern to slow down.");
      }
      if (!response.ok) {
        throw failure(
          "ai_bad_response",
          `The AI server answered with an error (${String(response.status)}).`,
        );
      }
      let content: string | null;
      try {
        const body: unknown = JSON.parse(
          new TextDecoder().decode(await readCappedBytes(response, MAX_ANSWER_BYTES)),
        );
        content = chatAnswerSchema.parse(body).choices[0]?.message.content ?? null;
      } catch {
        throw failure("ai_bad_response", "The AI server's answer couldn't be read.");
      }
      const parsed = request.schema.safeParse(content === null ? null : parseJson(content));
      if (!parsed.success) {
        throw failure(
          "ai_bad_response",
          "The AI server's answer wasn't in the shape Lantern asked for.",
        );
      }
      return parsed.data;
    },
  };
}

/**
 * JSON, or undefined for text that isn't; a model may wrap its JSON in a code fence, which is taken off first.
 *
 * @param text - The model's answer.
 * @returns The value, or undefined.
 */
function parseJson(text: string): unknown {
  const fenced = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  try {
    return JSON.parse(fenced?.[1] ?? text);
  } catch {
    return undefined;
  }
}

/**
 * A client for a configured provider.
 *
 * Network calls: each `complete` is one request to the provider.
 *
 * @param config - The provider: Anthropic, or an OpenAI-compatible server.
 * @param deps - The fetch; tests pass a fake.
 * @returns The client.
 */
export function createLlmClient(config: LlmConfig, deps: LlmDependencies = {}): LlmClient {
  return config.kind === "anthropic" ? anthropicClient(config, deps) : openAiClient(config, deps);
}
