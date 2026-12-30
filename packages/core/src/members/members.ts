// members.ts: the household's members: listing, creating, editing, deactivating, PINs, and logins. Authorization
// happens here as well as in the routes (SPEC Section 4.6), so every caller gets the same answer.

import {
  type Buddy,
  buddySchema,
  mediaUrl,
  type Member,
  type MemberLoginRequest,
  type MemberUpdate,
  type MembersQuery,
  type NewMember,
  nowInstant,
} from "@app/shared";
import { revokeAppTokens } from "../app-tokens/app-tokens";
import { dropPushSubscriptions } from "../push/subscriptions";
import { leaveChores } from "../chores/chores";
import { householdDate } from "../chores/schedule";
import { getHouseholdIntl } from "../household/household";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { createAccount } from "../auth/account";
import type { Auth } from "../auth/auth";
import { assertPasswordAllowed } from "../auth/password-policy";
import type { Db, Tx } from "../db";
import { serializable } from "../db/transaction";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import type { InputJsonObject } from "../generated/prisma/internal/prismaNamespace";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { pictureFor } from "../photos/pictures";
import { hashPin } from "./pin";

/** What a client is told when a concurrent change made its own fail. */
const RETRY = "Someone else changed the members just now; try again.";

/** What a member row is read with: the login's email and whether a PIN exists, never the hashes. */
export const memberInclude = {
  user: { select: { email: true } },
  pin: { select: { memberId: true } },
  avatarPhoto: { select: { thumbKey: true } },
} as const satisfies Prisma.MemberInclude;

/** A member row with its login and PIN presence. */
type MemberRow = Prisma.MemberGetPayload<{ include: typeof memberInclude }>;

/**
 * The members, in display order.
 *
 * @param db - The database client.
 * @param principal - Who is asking; every member and display may.
 * @param query - `active` narrows to active or deactivated members; without it, all.
 * @returns The members, by sort order then creation.
 * @throws ForbiddenError for a login without an active member.
 */
export async function listMembers(
  db: Db,
  principal: Principal,
  query: MembersQuery = {},
): Promise<Member[]> {
  authorize(principal, "household.read");
  const rows = await db.member.findMany({
    where: query.active === undefined ? {} : { active: query.active },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: memberInclude,
  });
  return rows.map(toMember);
}

/**
 * One member.
 *
 * @param db - The database client.
 * @param principal - Who is asking; every member and display may.
 * @param id - The member's id.
 * @returns The member.
 * @throws ForbiddenError for a login without an active member; NotFoundError for an unknown id.
 */
export async function getMember(db: Db, principal: Principal, id: string): Promise<Member> {
  authorize(principal, "household.read");
  return toMember(await findMember(db, id));
}

/**
 * The member a login belongs to, active or not.
 *
 * @param db - The database client.
 * @param userId - The Better Auth user id.
 * @returns The member, or `null` for a login without one.
 */
export async function findMemberByUserId(db: Db, userId: string): Promise<Member | null> {
  const row = await db.member.findUnique({ where: { userId }, include: memberInclude });
  return row === null ? null : toMember(row);
}

/**
 * Adds a member, after the others in display order, without a login or PIN.
 *
 * @param db - The database client.
 * @param principal - Who is asking; admins only.
 * @param input - The validated member.
 * @returns The new member.
 * @throws ForbiddenError (`admin_only`) for anyone else.
 * Side effects: writes `member` and `audit_log` (`member.create`).
 */
export async function createMember(
  db: Db,
  principal: Principal,
  input: NewMember,
): Promise<Member> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    const last = await tx.member.aggregate({ _max: { sortOrder: true } });
    const row = await tx.member.create({
      data: {
        name: input.name,
        color: input.color,
        avatarEmoji: input.avatarEmoji ?? null,
        role: input.role,
        birthday: input.birthday === undefined ? null : fromPlainDate(input.birthday),
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
      include: memberInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "member.create",
      entity: "member",
      entityId: row.id,
      diff: { name: row.name, role: row.role, color: row.color },
    });
    await publishChange(tx, ["member"], [row.id]);
    return toMember(row);
  });
}

/**
 * Sets the signed-in member's own buddy avatar (THM-3), which every member may choose for themselves; admins set
 * anyone's through {@link updateMember}. Not audited, as a member's own appearance isn't an admin action.
 *
 * @param db - The database client.
 * @param principal - The signed-in member.
 * @param buddyId - A buddy from the set, or null for none.
 * @returns The member afterwards.
 * @throws ForbiddenError for a display or a login without a member; NotFoundError if the member is gone.
 * Side effects: writes `member` and publishes a `member` notice.
 */
export async function setOwnBuddy(
  db: Db,
  principal: Principal,
  buddyId: Buddy | null,
): Promise<Member> {
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("Only a signed-in member chooses their own buddy.");
  }
  const { memberId } = principal;
  return db.$transaction(async (tx) => {
    const found = await tx.member.findUnique({ where: { id: memberId }, select: { id: true } });
    if (found === null) throw new NotFoundError("That member no longer exists.");
    const row = await tx.member.update({
      where: { id: memberId },
      data: { buddyId },
      include: memberInclude,
    });
    await publishChange(tx, ["member"], [row.id]);
    return toMember(row);
  });
}

/**
 * Sets the signed-in member's own photo avatar (PHO-1): a picture they uploaded (`uploadPicture`), or a library photo,
 * which is copied first as Lantern's own (`pictureFor`); null takes it off, so their buddy or initial shows again. Every
 * member may choose their own, as with a buddy, and admins set anyone's through {@link updateMember}. Not audited, as a
 * member's own appearance isn't an admin action.
 *
 * @param db - The database client.
 * @param principal - The signed-in member.
 * @param photoId - A picture or a ready library photo, or null for none.
 * @returns The member afterwards.
 * @throws ForbiddenError for a display or a login without a member; NotFoundError if the member is gone;
 *   ValidationFailedError (`unknown_photo`) for anything else, as `pictureFor` refuses it.
 * Side effects: may copy a library photo's files and row; writes `member` and publishes a `member` notice.
 */
export async function setOwnAvatar(
  db: Db,
  principal: Principal,
  photoId: string | null,
): Promise<Member> {
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("Only a signed-in member chooses their own picture.");
  }
  const { memberId } = principal;
  // Copied before the write, as updateMember does: files can't roll back, and an unused copy is purged.
  const avatarPhotoId = photoId === null ? null : await pictureFor(db, photoId);
  return db.$transaction(async (tx) => {
    const found = await tx.member.findUnique({ where: { id: memberId }, select: { id: true } });
    if (found === null) throw new NotFoundError("That member no longer exists.");
    const row = await tx.member.update({
      where: { id: memberId },
      data: { avatarPhotoId },
      include: memberInclude,
    });
    await publishChange(tx, ["member"], [row.id]);
    return toMember(row);
  });
}

/**
 * Changes a member's fields. A role change away from adult or admin removes their PIN (only those roles have one,
 * DSP-4); deactivating signs their login out everywhere; reactivating is `active: true`. A photo avatar chosen from the
 * library is copied first as Lantern's own picture (`pictureFor`, PHO-1).
 *
 * @param db - The database client.
 * @param principal - Who is asking; admins only.
 * @param id - The member's id.
 * @param input - The validated fields to change; fields left out, or equal to the current value, are ignored.
 * @returns The member afterwards.
 * @throws ForbiddenError (`admin_only`) for anyone else, and (`session_required`) for a display changing a role or
 *   reactivating someone, even with an admin's PIN; NotFoundError for an unknown id; ConflictError
 *   (`last_admin`) when the change would leave no active admin with a login, or (`retry`) when a concurrent change
 *   got in first; ValidationFailedError (`unknown_photo`) for an avatar that isn't a ready library photo or a picture.
 * Side effects: may copy a picture's files and row; writes `member`, may delete `member_pin` and `session` rows, takes
 * a deactivated member off every chore (`leaveChores`, a `chore` notice), and writes `audit_log` (`member.update`,
 * `member.deactivate`, or `member.reactivate`, with the changed fields).
 */
export async function updateMember(
  db: Db,
  principal: Principal,
  id: string,
  input: MemberUpdate,
): Promise<Member> {
  authorize(principal, "settings.manage");
  // A photo avatar is Lantern's own copy, made before the write: files can't roll back, and an unused copy is purged.
  const avatarPhotoId =
    input.avatarPhotoId === undefined || input.avatarPhotoId === null
      ? input.avatarPhotoId
      : await pictureFor(db, input.avatarPhotoId);
  const today =
    input.active === false
      ? householdDate(nowInstant(), (await getHouseholdIntl(db)).timeZone)
      : null;
  return serializable(db, RETRY, async (tx) => {
    const current = await findMember(tx, id);
    const data = changedFields(current, { ...input, avatarPhotoId });
    if (Object.keys(data).length === 0) return toMember(current);
    // SECURITY: a role, or a login let back in, stays after the PIN that lent a display its admin's role runs out, so
    // someone who watched the PIN could make their own login an admin for good (#2122).
    if (data.role !== undefined || data.active === true) requireSession(principal);
    if (isSignedInAdmin(current) && (data.active === false || (data.role ?? "admin") !== "admin")) {
      await assertAnotherAdmin(tx, current.id);
    }
    if (data.role !== undefined && data.role !== "admin" && data.role !== "adult") {
      await tx.memberPin.deleteMany({ where: { memberId: id } });
    }
    if (data.active === false && current.userId !== null) {
      await tx.session.deleteMany({ where: { userId: current.userId } });
      await revokeAppTokens(tx, current.userId);
    }
    if (data.active === false && today !== null) await leaveChores(tx, id, today);
    const row = await tx.member.update({ where: { id }, data, include: memberInclude });
    await recordAudit(tx, {
      principal,
      action:
        data.active === false
          ? "member.deactivate"
          : data.active === true
            ? "member.reactivate"
            : "member.update",
      entity: "member",
      entityId: id,
      diff: auditDiff(data),
    });
    await publishChange(tx, ["member"], [row.id]);
    return toMember(row);
  });
}

/**
 * Deactivates a member: they leave the pickers and columns and are signed out, but keep their history, login, and
 * PIN for a reactivation. Members are never deleted (docs/decisions/42-setup-api.md).
 *
 * @param db - The database client.
 * @param principal - Who is asking; admins only.
 * @param id - The member's id.
 * @throws As {@link updateMember}.
 * Side effects: as {@link updateMember} with `active: false`.
 */
export async function deactivateMember(db: Db, principal: Principal, id: string): Promise<void> {
  await updateMember(db, principal, id, { active: false });
}

/**
 * Sets or replaces a member's PIN and clears any lockout.
 *
 * @param db - The database client.
 * @param principal - Who is asking: an admin, for any adult or admin, or an adult for themselves.
 * @param id - The member's id.
 * @param pin - The validated digits.
 * @throws ForbiddenError for anyone else, and (`session_required`) for a display, even with a PIN; NotFoundError for an
 *   unknown id; ConflictError (`member_inactive`) for a deactivated member; ValidationFailedError (`pin_not_allowed`) for a child or contributor.
 * Side effects: writes `member_pin` and `audit_log` (`member.pin_set`, without the PIN or its hash).
 */
export async function setMemberPin(
  db: Db,
  principal: Principal,
  id: string,
  pin: string,
): Promise<void> {
  authorize(principal, "members.pin", { memberId: id });
  // SECURITY: a PIN set at the wall would go on working after the one watched there was changed (#2122).
  requireSession(principal);
  const member = await findMember(db, id);
  assertActive(member);
  if (member.role !== "admin" && member.role !== "adult") {
    throw new ValidationFailedError("Only adults and admins have a PIN.", "pin_not_allowed");
  }
  const pinHash = await hashPin(pin);
  await db.$transaction(async (tx) => {
    await tx.memberPin.upsert({
      where: { memberId: id },
      create: { memberId: id, pinHash },
      update: { pinHash, failedAttempts: 0, lockedUntil: null },
    });
    await recordAudit(tx, { principal, action: "member.pin_set", entity: "member", entityId: id });
    await publishChange(tx, ["member"], [id]);
  });
}

/**
 * Refuses anything but a signed-in person's own session. An admin's PIN lends a display the admin's role (decision 60),
 * but a PIN is short and can be watched at the wall, so it must not become a lasting takeover: of a login's email and
 * password (#1353), or through a role, a reactivation, or a new PIN (#2122). The other credential actions already need
 * a session.
 *
 * @param principal - Who is asking.
 * @throws ForbiddenError (`session_required`) for a display, elevated or not.
 */
function requireSession(principal: Principal): void {
  if (principal.kind !== "user") {
    throw new ForbiddenError(
      "Sign in to change logins, roles, and PINs, or to reactivate someone; a display can't, even with a PIN.",
      "session_required",
    );
  }
}

/**
 * Gives a member a login, or resets the one they have: the email and the password are both set to what the admin
 * entered, and a reset signs the member out everywhere. The member's login is created through Better Auth
 * (`createAccount`), which can't join a transaction; if linking it to the member then fails, the login is deleted
 * again. A reset writes Better Auth's tables directly, inside one transaction with the audit row, using Better Auth's
 * own password hashing so sign-in keeps working.
 *
 * @param db - The database client.
 * @param auth - The Better Auth instance.
 * @param principal - Who is asking; admins only.
 * @param id - The member's id.
 * @param input - The validated email and password.
 * @returns The member afterwards.
 * @throws ForbiddenError (`admin_only`) for anyone else, and (`session_required`) for a display, even with an admin's
 *   PIN; NotFoundError for an unknown id; ConflictError (`member_inactive`) for a deactivated member, or (`email_taken`)
 *   when another login has the email;
 *   ValidationFailedError (`common_password`) for a password on the list of common ones.
 * Side effects: writes `user` and `account`, `member.user_id`, deletes the member's `session` rows, app tokens, and push
 *   subscriptions on a reset, and
 * writes `audit_log` (`member.login_set` or `member.login_reset`, with the email).
 */
export async function setMemberLogin(
  db: Db,
  auth: Auth,
  principal: Principal,
  id: string,
  input: MemberLoginRequest,
): Promise<Member> {
  authorize(principal, "settings.manage");
  requireSession(principal);
  const member = await findMember(db, id);
  assertActive(member);
  const email = input.email.trim().toLowerCase();

  if (member.userId === null) {
    const user = await createAccount({ email, name: member.name, password: input.password }, auth);
    try {
      return await db.$transaction(async (tx) => {
        // `userId: null` in the filter: a login linked meanwhile makes this a no-match, not an overwrite.
        const { count } = await tx.member.updateMany({
          where: { id, userId: null },
          data: { userId: user.id },
        });
        if (count === 0) {
          throw new ConflictError("This member was given a login meanwhile.", "login_exists");
        }
        await recordAudit(tx, {
          principal,
          action: "member.login_set",
          entity: "member",
          entityId: id,
          diff: { email },
        });
        await publishChange(tx, ["member"], [id]);
        return toMember(await findMember(tx, id));
      });
    } catch (error) {
      await db.user.delete({ where: { id: user.id } }).catch(() => undefined);
      throw error;
    }
  }

  const { userId } = member;
  assertPasswordAllowed(input.password);
  const context = await auth.$context;
  const hash = await context.password.hash(input.password);
  try {
    return await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { email } });
      // "credential" is Better Auth's provider id for a password (auth/account.ts).
      await tx.account.updateMany({
        where: { userId, providerId: "credential" },
        data: { password: hash },
      });
      await tx.session.deleteMany({ where: { userId } });
      await revokeAppTokens(tx, userId);
      await dropPushSubscriptions(tx, userId);
      // The admin chose this password, so one the CLI generated before no longer needs changing.
      await tx.temporaryPassword.deleteMany({ where: { userId } });
      await recordAudit(tx, {
        principal,
        action: "member.login_reset",
        entity: "member",
        entityId: id,
        diff: { email },
      });
      await publishChange(tx, ["member"], [id]);
      return toMember(await findMember(tx, id));
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("An account with this email already exists.", "email_taken");
    }
    throw error;
  }
}

/**
 * Removes a member's login. The member stays, with their history and PIN. Deleting the user cascades to their
 * sessions and credential, and clears `member.user_id`.
 *
 * @param db - The database client.
 * @param principal - Who is asking; admins only.
 * @param id - The member's id.
 * @returns The member afterwards.
 * @throws ForbiddenError (`admin_only`) for anyone else, and (`session_required`) for a display, even with an admin's
 *   PIN; NotFoundError for an unknown id; ConflictError (`no_login`) when there is none, (`last_admin`) when they are the last active admin with a login, or (`retry`) when a
 *   concurrent change got in first.
 * Side effects: deletes `user`, `account`, and `session` rows; writes `audit_log` (`member.login_removed`).
 */
export async function removeMemberLogin(db: Db, principal: Principal, id: string): Promise<Member> {
  authorize(principal, "settings.manage");
  requireSession(principal);
  return serializable(db, RETRY, async (tx) => {
    const current = await findMember(tx, id);
    if (current.userId === null || current.user === null) {
      throw new ConflictError("This member has no login.", "no_login");
    }
    if (isSignedInAdmin(current)) await assertAnotherAdmin(tx, id);
    await tx.user.delete({ where: { id: current.userId } });
    await recordAudit(tx, {
      principal,
      action: "member.login_removed",
      entity: "member",
      entityId: id,
      diff: { email: current.user.email },
    });
    await publishChange(tx, ["member"], [id]);
    return toMember(await findMember(tx, id));
  });
}

/**
 * A member as the API returns them.
 *
 * @param row - The database row, read with {@link memberInclude}.
 * @returns The member, with the birthday as a calendar date.
 */
export function toMember(row: MemberRow): Member {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    avatarEmoji: row.avatarEmoji,
    role: row.role,
    birthday: row.birthday === null ? null : toPlainDate(row.birthday),
    sortOrder: row.sortOrder,
    active: row.active,
    email: row.user?.email ?? null,
    hasPin: row.pin !== null,
    avatarPhotoId: row.avatarPhotoId,
    // A buddy this version doesn't draw any more reads as none.
    buddyId: buddySchema.nullable().catch(null).parse(row.buddyId),
    avatarUrl: row.avatarPhoto === null ? null : mediaUrl(row.avatarPhoto.thumbKey),
  };
}

/**
 * Reads a member row.
 *
 * @param tx - The transaction or client.
 * @param id - The member's id.
 * @returns The row.
 * @throws NotFoundError for an unknown id.
 */
async function findMember(tx: Tx, id: string): Promise<MemberRow> {
  const row = await tx.member.findUnique({ where: { id }, include: memberInclude });
  if (row === null) throw new NotFoundError("There is no member with this id.");
  return row;
}

/**
 * Refuses changes to a deactivated member.
 *
 * @param member - The row.
 * @throws ConflictError (`member_inactive`).
 */
function assertActive(member: MemberRow): void {
  if (!member.active) {
    throw new ConflictError(
      "This member is deactivated; reactivate them first.",
      "member_inactive",
    );
  }
}

/**
 * Whether a member is an active admin with a login: someone who can administer the household.
 *
 * @param member - The row.
 * @returns True for such an admin.
 */
function isSignedInAdmin(member: MemberRow): boolean {
  return member.role === "admin" && member.active && member.userId !== null;
}

/**
 * The last-admin guard: a change that takes administration away from one admin needs another to remain, or the
 * household could lock itself out. Read inside the serializable transaction of the change, so two changes racing to
 * remove the last two admins can't both pass (one gets `retry`).
 *
 * @param tx - The transaction.
 * @param exceptId - The admin being changed.
 * @throws ConflictError (`last_admin`) when no other active admin with a login exists.
 */
async function assertAnotherAdmin(tx: Tx, exceptId: string): Promise<void> {
  const others = await tx.member.count({
    where: { role: "admin", active: true, userId: { not: null }, id: { not: exceptId } },
  });
  if (others === 0) {
    throw new ConflictError("Lantern needs at least one admin who can sign in.", "last_admin");
  }
}
/**
 * The fields of an update that differ from the row.
 *
 * @param current - The row.
 * @param input - The update.
 * @returns Prisma data with only the changed fields.
 */
function changedFields(current: MemberRow, input: MemberUpdate): Prisma.MemberUpdateInput {
  const data: Prisma.MemberUpdateInput = {};
  if (input.name !== undefined && input.name !== current.name) data.name = input.name;
  if (input.color !== undefined && input.color !== current.color) data.color = input.color;
  if (input.avatarEmoji !== undefined && input.avatarEmoji !== current.avatarEmoji) {
    data.avatarEmoji = input.avatarEmoji;
  }
  if (input.buddyId !== undefined && input.buddyId !== current.buddyId) {
    data.buddyId = input.buddyId;
  }
  if (input.role !== undefined && input.role !== current.role) data.role = input.role;
  if (input.sortOrder !== undefined && input.sortOrder !== current.sortOrder) {
    data.sortOrder = input.sortOrder;
  }
  if (input.active !== undefined && input.active !== current.active) data.active = input.active;
  if (input.avatarPhotoId !== undefined && input.avatarPhotoId !== current.avatarPhotoId) {
    data.avatarPhoto =
      input.avatarPhotoId === null
        ? { disconnect: true }
        : { connect: { id: input.avatarPhotoId } };
  }
  if (input.birthday !== undefined) {
    const before = current.birthday === null ? null : toPlainDate(current.birthday).toString();
    const after = input.birthday === null ? null : input.birthday.toString();
    if (before !== after) {
      data.birthday = input.birthday === null ? null : fromPlainDate(input.birthday);
    }
  }
  return data;
}

/**
 * The changed fields as JSON for the audit row.
 *
 * @param data - What was written.
 * @returns The same fields, with the birthday as an ISO date.
 */
function auditDiff(data: Prisma.MemberUpdateInput): InputJsonObject {
  const diff: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "avatarPhoto") {
      // The relation as the picture's id, or null for none.
      const link = value as { connect?: { id: string } };
      diff.avatarPhotoId = link.connect?.id ?? null;
      continue;
    }
    diff[key] =
      value instanceof Date
        ? toPlainDate(value).toString()
        : (value as string | number | boolean | null);
  }
  return diff;
}
