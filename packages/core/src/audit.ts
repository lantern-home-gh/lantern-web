// audit.ts: writing the audit log (SPEC Section 10). Called inside the transaction of the action it records, so an
// action and its audit row land together or not at all.

import type { Tx } from "./db";
import type { AuditActor } from "./generated/prisma/enums";
import type { InputJsonObject } from "./generated/prisma/internal/prismaNamespace";
import type { Principal } from "./principal";

/** One audited action. */
export interface AuditEntry {
  /** Who did it; `system` for a job or a startup task, `ai` for the AI provider's own writes (AI-7). */
  readonly principal: Principal | "system" | "ai";
  /** The member acting, when the principal doesn't carry one yet (a user whose member was created in this action). */
  readonly memberId?: string | null;
  /** `<entity>.<verb>`, such as `household.setup`. */
  readonly action: string;
  readonly entity: string;
  readonly entityId?: string | null;
  /** The changed fields. Never a secret: no hashes, tokens, or passwords. */
  readonly diff?: InputJsonObject;
}

/**
 * Appends one row to the audit log.
 *
 * @param tx - The transaction (or client) the action runs in.
 * @param entry - What happened.
 * Side effect: inserts into `audit_log`.
 */
export async function recordAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  const { actor, actorId, memberId } = describeActor(entry.principal);
  await tx.auditLog.create({
    data: {
      actor,
      actorId,
      memberId: entry.memberId ?? memberId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      diff: entry.diff ?? {},
    },
  });
}

/**
 * The audit columns for a principal.
 *
 * @param principal - Who acted. An anonymous principal is recorded as the system: the only anonymous action that is
 *   audited is setup, whose actor is the admin it creates.
 * @returns The actor kind, its id, and the member it carries.
 */
function describeActor(principal: Principal | "system" | "ai"): {
  actor: AuditActor;
  actorId: string | null;
  memberId: string | null;
} {
  if (principal === "ai") return { actor: "ai", actorId: null, memberId: null };
  if (principal === "system" || principal.kind === "anonymous") {
    return { actor: "system", actorId: null, memberId: null };
  }
  switch (principal.kind) {
    case "user":
      return { actor: "user", actorId: principal.userId, memberId: principal.memberId };
    case "device":
      return { actor: "device", actorId: principal.deviceId, memberId: null };
    case "device-elevated":
      return { actor: "device", actorId: principal.deviceId, memberId: principal.memberId };
  }
}
