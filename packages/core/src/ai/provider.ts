// provider.ts: the household's AI provider: tested and saved with its key encrypted, read back without the key, and
// removed; whether AI is on, for the screens; and the client every AI feature goes through, which None never has.

// AI's acceptance: with the provider at None, no AI request is made. Every AI feature gets its client from
// storedLlmClient or requireLlmClient, which make none without a provider, so None reaches no network at all.

import type { AiProviderBody, AiProviderView, AiStatus } from "@app/shared";
import * as z from "zod";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey, encryptSecret } from "../crypto";
import type { Db, Tx } from "../db";
import { ConflictError, UnavailableError, ValidationFailedError } from "../errors";
import {
  createLlmClient,
  type LlmClient,
  type LlmConfig,
  type LlmDependencies,
} from "../integrations/llm/client";
import { authorize } from "../permissions";
import { assertPlanAllows, planAllows } from "../plan";
import type { Principal } from "../principal";

/** The key purpose for the provider's API key (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
const KEY_PURPOSE = "ai-api-key";

/** What the provider functions depend on; tests replace both. */
export interface AiDependencies extends LlmDependencies {
  /** APP_SECRET_KEY, which the key's encryption comes from; the environment's by default. */
  readonly secret?: string;
}

/** The test a save makes: the smallest answer in a schema. */
const PING = {
  system: 'You check a connection. Answer with the JSON object {"ok": true} and nothing else.',
  text: "Connection test.",
  schema: z.object({ ok: z.literal(true) }),
  name: "connection_test",
} as const;

/** A provider row as read. */
interface Row {
  readonly kind: "openai" | "anthropic";
  readonly endpoint: string | null;
  readonly model: string;
  readonly apiKeyEncrypted: string | null;
  readonly vision: boolean;
}

/**
 * A provider as Settings shows it.
 *
 * @param row - The row.
 * @returns The provider, without its key.
 */
function toView(row: Row): AiProviderView {
  return {
    kind: row.kind,
    endpoint: row.endpoint,
    model: row.model,
    vision: row.vision,
    hasKey: row.apiKeyEncrypted !== null,
  };
}

/**
 * The encryption key for the provider's API key.
 *
 * @param deps - The secret.
 * @returns The key.
 */
function keyOf(deps: AiDependencies): Buffer {
  return deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
}

/**
 * The provider, without its key.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The provider, or null for None.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function getAiProvider(db: Db, principal: Principal): Promise<AiProviderView | null> {
  authorize(principal, "settings.manage");
  const row = await db.aiProvider.findUnique({ where: { singleton: true } });
  return row === null ? null : toView(row);
}

/**
 * Whether AI is on, for every screen: with None, they show no AI at all.
 *
 * @param db - The database client.
 * @param principal - Anyone who reads the household's records (`records.read`).
 * @returns Whether a provider is set, and whether its model reads images.
 * @throws ForbiddenError for the contributor, whose app has no AI.
 */
export async function getAiStatus(db: Db, principal: Principal): Promise<AiStatus> {
  authorize(principal, "records.read");
  // On a plan without AI (HOST-1) it reads as off, so every screen leaves AI out as it does with None.
  if (!planAllows("ai")) return { enabled: false, vision: false };
  const row = await db.aiProvider.findUnique({
    where: { singleton: true },
    select: { vision: true },
  });
  return { enabled: row !== null, vision: row?.vision ?? false };
}

/**
 * The stored key, decrypted, for a save of `input` that left the key out.
 *
 * The key goes only where it was entered for: Anthropic's key only to Anthropic, and a server's only to the same
 * origin, so a request from an admin's session alone can't send it to a server of its choosing.
 *
 * @param db - The database client.
 * @param key - The encryption key.
 * @param input - The provider being saved.
 * @returns The key, or null for none stored, another provider, or a key encrypted under another APP_SECRET_KEY.
 */
async function storedKey(db: Db, key: Buffer, input: AiProviderBody): Promise<string | null> {
  const row = await db.aiProvider.findUnique({ where: { singleton: true } });
  if (row?.kind !== input.kind || row.apiKeyEncrypted === null) return null;
  if (
    input.kind === "openai" &&
    new URL(row.endpoint ?? "").origin !== new URL(input.endpoint).origin
  ) {
    return null;
  }
  try {
    return decryptSecret(key, row.apiKeyEncrypted);
  } catch {
    return null;
  }
}

/**
 * Tests a provider with one small request, then saves it over any there was (AI-1).
 *
 * Network calls: one completion to the provider. Side effects: upserts the `ai_provider` row with the key encrypted;
 * audits `ai.connect` with the kind, endpoint, and model, never the key; publishes an `ai` notice, which shows or hides
 * AI on every screen.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param input - The provider; without a key, the stored one is tested and kept, for the same provider (and the same
 *   origin, for a server) only. Anthropic needs a key; a server may need none.
 * @param deps - The fetch and the secret.
 * @returns The provider, without its key.
 * @throws ForbiddenError for anyone but an admin; ValidationFailedError `api_key_required` for Anthropic without a key
 *   to use, or with an `AI_ERROR_CODES` code when the test fails.
 */
export async function saveAiProvider(
  db: Db,
  principal: Principal,
  input: AiProviderBody,
  deps: AiDependencies = {},
): Promise<AiProviderView> {
  authorize(principal, "settings.manage");
  const key = keyOf(deps);
  const apiKey = input.apiKey ?? (await storedKey(db, key, input));
  let config: LlmConfig;
  if (input.kind === "anthropic") {
    if (apiKey === null) {
      throw new ValidationFailedError("Enter an API key from Anthropic.", "api_key_required");
    }
    config = { kind: "anthropic", model: input.model, apiKey };
  } else {
    config = { kind: "openai", endpoint: input.endpoint, model: input.model, apiKey };
  }
  try {
    await createLlmClient(config, deps).complete(PING);
  } catch (error) {
    // The provider or key the admin entered is at fault, so it is a 422 with the code rather than a 502.
    if (error instanceof UnavailableError) {
      throw new ValidationFailedError(error.message, error.code);
    }
    throw error;
  }
  const data = {
    kind: input.kind,
    endpoint: input.kind === "openai" ? input.endpoint.replace(/\/+$/, "") : null,
    model: input.model,
    apiKeyEncrypted: apiKey === null ? null : encryptSecret(key, apiKey),
    vision: input.vision,
  };
  return db.$transaction(async (tx) => {
    const row = await tx.aiProvider.upsert({
      where: { singleton: true },
      create: { ...data, singleton: true },
      update: data,
    });
    await recordAudit(tx, {
      principal,
      action: "ai.connect",
      entity: "ai_provider",
      entityId: row.id,
      diff: {
        kind: data.kind,
        endpoint: data.endpoint,
        model: data.model,
        newKey: input.apiKey !== undefined,
      },
    });
    await publishChange(tx, ["ai"], [row.id]);
    return toView(row);
  });
}

/**
 * Sets the provider to None, repeatably: the row and its key are deleted, and AI leaves every screen.
 *
 * Side effects: deletes the `ai_provider` row, audits `ai.disconnect`, and publishes an `ai` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @throws ForbiddenError for anyone but an admin.
 */
export async function removeAiProvider(db: Db, principal: Principal): Promise<void> {
  authorize(principal, "settings.manage");
  await db.$transaction(async (tx) => {
    const row = await tx.aiProvider.findUnique({
      where: { singleton: true },
      select: { id: true },
    });
    if (row === null) return;
    await tx.aiProvider.delete({ where: { id: row.id } });
    await recordAudit(tx, {
      principal,
      action: "ai.disconnect",
      entity: "ai_provider",
      entityId: row.id,
    });
    await publishChange(tx, ["ai"], [row.id]);
  });
}

/**
 * The client for the stored provider, which every AI feature uses: with None there is no client, and so no request.
 *
 * @param db - The database client, or a transaction.
 * @param deps - The fetch and the secret.
 * @returns The client, or null for None, on a plan without AI (HOST-1), or for a key encrypted under another
 *   APP_SECRET_KEY, which the admin then enters again.
 */
export async function storedLlmClient(
  db: Db | Tx,
  deps: AiDependencies = {},
): Promise<LlmClient | null> {
  // A plan without AI makes no client, as None does, so no job or rule check reaches a provider (HOST-1).
  if (!planAllows("ai")) return null;
  const row = await db.aiProvider.findUnique({ where: { singleton: true } });
  if (row === null) return null;
  let apiKey: string | null = null;
  if (row.apiKeyEncrypted !== null) {
    try {
      apiKey = decryptSecret(keyOf(deps), row.apiKeyEncrypted);
    } catch {
      return null;
    }
  }
  if (row.kind === "anthropic") {
    return apiKey === null
      ? null
      : createLlmClient({ kind: "anthropic", model: row.model, apiKey }, deps);
  }
  return createLlmClient(
    { kind: "openai", endpoint: row.endpoint ?? "", model: row.model, apiKey },
    deps,
  );
}

/**
 * The client for the stored provider, for a request that needs AI.
 *
 * @param db - The database client, or a transaction.
 * @param deps - The fetch and the secret.
 * @returns The client.
 * @throws ForbiddenError `not_in_plan` on a plan without AI (403, HOST-1); ConflictError `ai_off` with the provider
 *   at None (409).
 */
export async function requireLlmClient(db: Db | Tx, deps: AiDependencies = {}): Promise<LlmClient> {
  assertPlanAllows("ai");
  const client = await storedLlmClient(db, deps);
  if (client === null) {
    throw new ConflictError("AI is off. An admin can turn it on in Settings → AI.", "ai_off");
  }
  return client;
}
