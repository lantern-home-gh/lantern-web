// admin.ts: what the operator's lantern-admin CLI does: reset a login's password, clear or set a member's PIN. It runs
// in the worker container with database access, so it is trusted like the server; each action is audited as the system.

import { randomBytes, randomInt } from "node:crypto";
import { nowInstant, pinSchema, type MemberRole, type Temporal } from "@app/shared";
import { revokeAppTokens } from "../app-tokens/app-tokens";
import { dropPushSubscriptions } from "../push/subscriptions";
import { recordAudit } from "../audit";
import { getAuth, type Auth } from "../auth/auth";
import { TEMPORARY_PASSWORD_HOURS } from "../auth/temporary-password";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { NotFoundError, ValidationFailedError } from "../errors";
import { hashPin } from "../members/pin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Gives a login a new random password and signs it out everywhere. The password works for
 * {@link TEMPORARY_PASSWORD_HOURS} hours and only to choose a new one: a session it opens can do nothing else until then
 * (ASVS 6.4.1; auth/temporary-password.ts).
 *
 * @param db - The database.
 * @param email - The login's email.
 * @param auth - Better Auth; the process's own by default.
 * @param now - The current time; the real one by default.
 * @returns The new password, to print once, and when it stops working.
 * @throws NotFoundError when no login has that email.
 * Side effects: replaces the password hash, deletes the login's sessions, revokes its apps' tokens, drops its browsers'
 * push subscriptions, writes its `temporary_password` row, and records `user.reset_password`.
 */
export async function resetPassword(
  db: Db,
  email: string,
  auth: Auth = getAuth(),
  now: Temporal.Instant = nowInstant(),
): Promise<{ email: string; password: string; expiresAt: Temporal.Instant }> {
  const context = await auth.$context;
  const found = await context.internalAdapter.findUserByEmail(email.trim().toLowerCase());
  if (found === null) throw new NotFoundError(`No login has the email ${email}.`);
  // 18 random bytes as base64url: 24 characters, within PASSWORD_LENGTH, typed once to choose a new one.
  const password = randomBytes(18).toString("base64url");
  await context.internalAdapter.updatePassword(
    found.user.id,
    await context.password.hash(password),
  );
  await context.internalAdapter.deleteUserSessions(found.user.id);
  const expiresAt = now.add({ hours: TEMPORARY_PASSWORD_HOURS });
  await db.$transaction(async (tx) => {
    // The login's apps sign out with its browsers: whoever had the old password keeps nothing.
    await revokeAppTokens(tx, found.user.id);
    await dropPushSubscriptions(tx, found.user.id);
    await tx.temporaryPassword.upsert({
      where: { userId: found.user.id },
      create: { userId: found.user.id, expiresAt: fromInstant(expiresAt) },
      update: { expiresAt: fromInstant(expiresAt) },
    });
    await recordAudit(tx, {
      principal: "system",
      action: "user.reset_password",
      entity: "user",
      entityId: found.user.id,
    });
  });
  return { email: found.user.email, password, expiresAt };
}

/**
 * Lets a member enter their PIN again at once, after too many wrong tries (DSP-4).
 *
 * @param db - The database.
 * @param member - The member's id, or their name (any case).
 * @returns The member's name.
 * @throws NotFoundError for an unknown member or one without a PIN; ValidationFailedError when a name fits several.
 * Side effects: resets the PIN's failure count and lockout, and records `member.clear_pin_lockout`.
 */
export async function clearPinLockout(db: Db, member: string): Promise<{ name: string }> {
  const found = await findMember(db, member);
  await db.$transaction(async (tx) => {
    const updated = await tx.memberPin.updateMany({
      where: { memberId: found.id },
      data: { failedAttempts: 0, lockedUntil: null },
    });
    if (updated.count === 0) throw new NotFoundError(`${found.name} has no PIN.`);
    await recordAudit(tx, {
      principal: "system",
      action: "member.clear_pin_lockout",
      entity: "member",
      entityId: found.id,
    });
  });
  return { name: found.name };
}

/**
 * Sets an adult's or admin's PIN, given or random, and clears any lockout. Only they have one, as the Family screen
 * allows (`setMemberPin`): a PIN lends a display its holder's role.
 *
 * @param db - The database.
 * @param member - The member's id, or their name (any case).
 * @param pin - The PIN, 4 to 6 digits; a random 4-digit one when absent.
 * @returns The member's name and the PIN, to print once.
 * @throws NotFoundError for an unknown member; ValidationFailedError for a PIN that isn't 4 to 6 digits, a name that
 *   fits several members, or a member who isn't an adult or admin (`pin_not_allowed`).
 * Side effects: replaces the PIN's hash, resets its failures, records `member.set_pin` (without the PIN), and publishes
 * a `member` notice, so displays offer the member in their PIN dialog at once.
 */
export async function setPin(
  db: Db,
  member: string,
  pin?: string,
): Promise<{ name: string; pin: string }> {
  const chosen = pin ?? String(randomInt(0, 10_000)).padStart(4, "0");
  if (!pinSchema.safeParse(chosen).success) {
    throw new ValidationFailedError("A PIN is 4 to 6 digits.", "invalid_pin");
  }
  const found = await findMember(db, member);
  if (found.role !== "admin" && found.role !== "adult") {
    throw new ValidationFailedError(
      `Only adults and admins have a PIN, and ${found.name} isn't one.`,
      "pin_not_allowed",
    );
  }
  const pinHash = await hashPin(chosen);
  await db.$transaction(async (tx) => {
    await tx.memberPin.upsert({
      where: { memberId: found.id },
      create: { memberId: found.id, pinHash },
      update: { pinHash, failedAttempts: 0, lockedUntil: null },
    });
    await recordAudit(tx, {
      principal: "system",
      action: "member.set_pin",
      entity: "member",
      entityId: found.id,
    });
    // Members carry `hasPin`, which a display's PIN dialog reads to offer them.
    await publishChange(tx, ["member"], [found.id]);
  });
  return { name: found.name, pin: chosen };
}

/** What the operator's commands need of a member. */
interface FoundMember {
  readonly id: string;
  readonly name: string;
  readonly role: MemberRole;
}

/**
 * An active member by id or name.
 *
 * @param db - The database.
 * @param ref - The id, or the name in any case.
 * @returns The member's id, name, and role.
 * @throws NotFoundError; ValidationFailedError when a name fits several (then the id is needed).
 */
async function findMember(db: Db, ref: string): Promise<FoundMember> {
  const select = { id: true, name: true, role: true } as const;
  if (UUID.test(ref)) {
    const row = await db.member.findFirst({ where: { id: ref, active: true }, select });
    if (row === null) throw new NotFoundError(`No active member has the id ${ref}.`);
    return row;
  }
  const rows = await db.member.findMany({
    where: { active: true, name: { equals: ref.trim(), mode: "insensitive" } },
    select,
  });
  if (rows.length === 0) throw new NotFoundError(`No active member is called ${ref}.`);
  if (rows.length > 1) {
    throw new ValidationFailedError(
      `Several members are called ${ref}; use an id: ${rows.map((row) => row.id).join(", ")}.`,
      "ambiguous_member",
    );
  }
  return rows[0] as FoundMember;
}
