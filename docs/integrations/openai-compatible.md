# OpenAI-compatible servers

Any server with an OpenAI-compatible chat completions endpoint can be the provider for optional AI import (AI-1). That covers local servers such as Ollama, LM Studio, and vLLM, which keep everything on the household's own machines. The admin enters the server's base address, the model, and a key if the server wants one.

Verified on 2026-10-24 against Ollama's "OpenAI compatibility", LM Studio's "Structured Output", and vLLM's "Structured Outputs" documentation.

## The request

`POST <endpoint>/chat/completions` (`packages/core/src/integrations/llm/client.ts`), with `fetch`:
- **The endpoint** is the base the server documents, including `/v1`:
  - Ollama: `http://localhost:11434/v1`;
  - LM Studio: `http://localhost:1234/v1`;
  - vLLM: `http://<host>:8000/v1`.
  A trailing slash is ignored.
- **The key**, if any, goes as `Authorization: Bearer <key>`. Ollama ignores one, and local servers usually need none.
- **The body:**
  - `model`;
  - `max_tokens`: 16,000;
  - `messages`: a `system` message with the instructions, then a `user` message whose content is the text and any images, as `image_url` parts with base64 `data:` URLs. Ollama takes base64 images but not image addresses; Lantern only ever sends base64.
- **Structured output:** `response_format: { type: "json_schema", json_schema: { name, strict: true, schema } }`, with the schema from `z.toJSONSchema`.
  - LM Studio and vLLM document this shape.
  - Ollama documents `response_format` without saying which types it holds to.
- **Limits:**
  - the request times out after 120 seconds;
  - the answer is read up to 1 MB;
  - redirects are refused.
  The admin's own server is trusted, so there's no SSRF guard (SPEC Section 10).

## The answer

Lantern reads `choices[0].message.content` and parses it as JSON:
- **Code fences:** some local models wrap their JSON in a code fence even when asked for JSON alone, so a fence is taken off first.
- **Validation:** the value is validated with the same Zod schema, whatever the server promised. An answer that isn't JSON in the schema is `ai_bad_response`, which #833 retries once.

## Errors

|Code|From|
|---|---|
|`ai_unreachable`|The connection failed or timed out|
|`ai_unauthorized`|401 or 403|
|`ai_unknown_model`|404, which these servers answer for a model they don't have|
|`ai_rate_limited`|429|
|`ai_bad_response`|Any other error status, an unreadable body, or an answer outside the schema|
