# Anthropic

Anthropic's API is one of the providers an admin can choose for optional AI import and meal ideas (AI-1). It's a cloud service: with it chosen, what Lantern sends for an import leaves the server, and Settings → AI says so (#837).

Verified on 2026-10-24 against Anthropic's API documentation (through the Claude API reference) and `@anthropic-ai/sdk` 0.135.0's type declarations.

## The client

Lantern calls the Messages API (`POST https://api.anthropic.com/v1/messages`) through Anthropic's official TypeScript SDK, `@anthropic-ai/sdk` (`packages/core/src/integrations/llm/client.ts`):
- **Version:** 0.135.0, the newest published over a week ago (`bunfig.toml`). Its zod helper supports zod 4 (`zod/v4`).
- **Authentication:** the admin's API key, which the SDK sends as `x-api-key` with its `anthropic-version` header. The key is stored encrypted (#832).
- **Timeout:** 120 seconds, with the SDK's own retries off (`maxRetries: 0`), since the import's job decides about retrying.
- **Tests:** the client's `fetch` option takes a fake, so no test reaches the network.

## Structured output

`client.messages.create` with `output_config: { format: zodOutputFormat(schema) }`:
- the API constrains the answer to the schema's JSON Schema;
- once the stop reason isn't a refusal, the format's own `parse`, the same Zod schema, reads the answer's text;
- an answer that isn't JSON, or not in the schema, throws the SDK's `AnthropicError`, which Lantern treats as `ai_bad_response`. #833 retries it once.

Lantern doesn't use `messages.parse`, which parses the answer before the caller can see the stop reason: a refusal's empty text then fails as JSON instead of being reported as a refusal.

The request also carries:
- **the system prompt** (`system`): the extraction's instructions;
- **one user turn:** any images as base64 `image` blocks first, then the text;
- **`max_tokens`:** 16,000, within the SDK's limit for a request that isn't streamed.

## The model

The admin chooses the model in Settings → AI; Lantern suggests `claude-opus-5-5`, Anthropic's current default model.
- **Thinking and effort** are left at the model's defaults: Claude Opus 5.5 always thinks adaptively, at effort `medium`.
- **Temperature and other sampling parameters** aren't sent; current models refuse them.
- **No assistant prefill:** current models refuse that too, so the answer's shape comes from structured output alone.

## Refusals

A model may decline a request: HTTP 200 with `stop_reason: "refusal"`. Lantern checks for it before reading the answer, and reports `ai_refused`.

Anthropic's server-side fallbacks (`fallbacks: "default"`, a beta) aren't sent. The model is the admin's choice, and a refusal is shown to the reviewer as one rather than answered by another model.

## Errors

The SDK throws a class per failure, which Lantern maps to `AI_ERROR_CODES` (`@app/shared`), most specific first:

|Code|From|
|---|---|
|`ai_unauthorized`|`AuthenticationError` (401), `PermissionDeniedError` (403)|
|`ai_unknown_model`|`NotFoundError` (404)|
|`ai_rate_limited`|`RateLimitError` (429)|
|`ai_unreachable`|`APIConnectionError`, including its timeout|
|`ai_refused`|`stop_reason: "refusal"`|
|`ai_bad_response`|Any other `APIError`, and an answer outside the schema|
