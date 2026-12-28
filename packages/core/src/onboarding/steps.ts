// steps.ts: the first steps the Getting started card lists for each role, each ticked from the household's own data
// rather than marked by hand, so a step done on another device, or by someone else, ticks too.

// A step is never something the role can't do (can() in permissions.ts): nothing about the family, displays, or
// calendars for an adult, nothing that adds events or chores for a child, and nothing at all for the contributor, whose
// app is Photos alone. Each fact is a small query or two (docs/decisions/1317-onboarding.md).

import type { FirstStepId, MemberRole, OnboardingSteps } from "@app/shared";
import type { Db } from "../db";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { ownMember } from "./onboarding";

/** Each role's steps, in the order the card lists them. */
const ROLE_STEPS: Readonly<Record<MemberRole, readonly FirstStepId[]>> = {
  admin: ["event", "calendars", "family", "chore", "display", "phone"],
  adult: ["password", "phone", "feed"],
  child: ["buddy", "chore-done", "goal"],
  contributor: [],
};

/** Whose steps are being worked out. */
interface Asker {
  readonly db: Db;
  readonly userId: string;
  readonly memberId: string;
}

/** One fact about the household, for one person. */
type Fact = (asker: Asker) => Promise<boolean>;

/**
 * Whether a query found a row.
 *
 * @param row - A `findFirst` or `findUnique` that selects as little as it can.
 * @returns True when it found one.
 */
async function found(row: Promise<object | null>): Promise<boolean> {
  return (await row) !== null;
}

/**
 * Whether the person has chosen their own password since whoever gave them their login picked one.
 *
 * An admin who gives a login (`member.login_set`) or resets one (`member.login_reset`) chooses its password and knows
 * it, so after either the step is done only by a `user.change_password` row newer than the latest of them; an admin's
 * reset unticks it, as it should. A login with neither row was made by setup, whose first admin typed their own
 * password in the wizard, so it counts as theirs from the start. The rows are those `setMemberLogin`
 * (members/members.ts) and `changeOwnPassword` (auth/password.ts) write, matched by their action, entity, and entity
 * id, which those functions' tests pin. The audit log is the record because it is append-only and never purged; the
 * account's `updated_at` would tick on an admin's reset too. The CLI's reset (`user.reset_password`) needs no rule: its
 * session can do nothing but choose a new password, so the change that ends it is always the newest row.
 *
 * @param asker - The person.
 * @returns True once they've chosen their own.
 */
async function choseOwnPassword(asker: Asker): Promise<boolean> {
  const { db, userId, memberId } = asker;
  const given = await db.auditLog.findFirst({
    where: {
      entity: "member",
      entityId: memberId,
      action: { in: ["member.login_set", "member.login_reset"] },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  // No admin ever chose this login's password: setup's first admin chose their own.
  if (given === null) return true;
  return found(
    db.auditLog.findFirst({
      where: {
        entity: "user",
        entityId: userId,
        action: "user.change_password",
        createdAt: { gt: given.createdAt },
      },
      select: { id: true },
    }),
  );
}

/** When each step is done. */
const DONE: Readonly<Record<FirstStepId, Fact>> = {
  // A live event in a live local calendar: a subscribed calendar's events are imported, not added.
  event: ({ db }) =>
    found(
      db.event.findFirst({
        where: { deletedAt: null, calendar: { kind: "local", deletedAt: null } },
        select: { id: true },
      }),
    ),
  calendars: ({ db }) =>
    found(
      db.calendar.findFirst({
        where: { deletedAt: null, kind: { in: ["feed", "holiday"] } },
        select: { id: true },
      }),
    ),
  // Another active member with a login, not merely another member: setup adds the family without logins, so that
  // would tick at first sight.
  family: ({ db, memberId }) =>
    found(
      db.member.findFirst({
        where: { id: { not: memberId }, active: true, userId: { not: null } },
        select: { id: true },
      }),
    ),
  chore: ({ db }) =>
    found(db.chore.findFirst({ where: { deletedAt: null }, select: { id: true } })),
  display: ({ db }) =>
    found(db.device.findFirst({ where: { revokedAt: null }, select: { id: true } })),
  // The phone app signs in with a token, and a phone's browser turns notifications on with a subscription: either one
  // ticks it, with no guess at screen sizes and no "I've done this" button.
  phone: async ({ db, userId }) =>
    (await found(
      db.appToken.findFirst({ where: { userId, revokedAt: null }, select: { id: true } }),
    )) || found(db.pushSubscription.findFirst({ where: { userId }, select: { id: true } })),
  password: choseOwnPassword,
  feed: ({ db, memberId }) =>
    found(
      db.outboundFeed.findFirst({
        where: { createdByMemberId: memberId, revokedAt: null },
        select: { id: true },
      }),
    ),
  buddy: ({ db, memberId }) =>
    found(
      db.member.findFirst({
        where: { id: memberId, OR: [{ buddyId: { not: null } }, { avatarPhotoId: { not: null } }] },
        select: { id: true },
      }),
    ),
  // Waiting for an adult's approval counts: they ticked it off. A skip is nobody's tick.
  "chore-done": ({ db, memberId }) =>
    found(
      db.choreCompletion.findFirst({
        where: { memberId, status: { not: "skipped" } },
        select: { id: true },
      }),
    ),
  // A goal that still stands, as `savingsGoalsOf` (rewards/goals.ts) reads one: its reward live and still for them. The
  // row outlives a reward deleted or changed to be for others, and the Chores and Rewards screens show no goal then.
  goal: ({ db, memberId }) =>
    found(
      db.savingsGoal.findFirst({
        where: {
          memberId,
          reward: {
            deletedAt: null,
            OR: [{ members: { none: {} } }, { members: { some: { memberId } } }],
          },
        },
        select: { memberId: true },
      }),
    ),
};

/**
 * When a step shows; a step not listed always does. A step nobody could do would sit undone for good, so the child's
 * chore step waits until they have a chore to tick off (a live, active one of theirs, or anyone's), and their goal step
 * until there is something to save for (points on, and a live, active reward that is for them: one listing them, or
 * one listing nobody, which is everyone's).
 */
const SHOWN: Readonly<Partial<Record<FirstStepId, Fact>>> = {
  "chore-done": ({ db, memberId }) =>
    found(
      db.chore.findFirst({
        where: {
          deletedAt: null,
          active: true,
          OR: [{ assignees: { some: { memberId } } }, { assignees: { none: {} } }],
        },
        select: { id: true },
      }),
    ),
  goal: async ({ db, memberId }) =>
    (await getHouseholdSettings(db)).points &&
    found(
      db.reward.findFirst({
        where: {
          deletedAt: null,
          active: true,
          OR: [{ members: { none: {} } }, { members: { some: { memberId } } }],
        },
        select: { id: true },
      }),
    ),
};

/**
 * The signed-in member's first steps (SET-7): their role's steps that show now, in order, each with whether it's
 * done. An admin's are the household's (an event, the calendars they already use, the family's logins, a chore, a
 * display, their phone), an adult's their own (their password, their phone, a calendar feed), and a child's their own
 * (a buddy, a chore ticked off, a goal); the contributor has none. Read only.
 *
 * @param db - The database.
 * @param principal - The signed-in member; every role may ask (`household.read`).
 * @returns The steps.
 * @throws ForbiddenError for a display or a login without a member.
 */
export async function firstSteps(db: Db, principal: Principal): Promise<OnboardingSteps> {
  authorize(principal, "household.read");
  const { userId, memberId, role } = ownMember(principal);
  const asker: Asker = { db, userId, memberId };
  const steps = await Promise.all(
    ROLE_STEPS[role].map(async (id) => {
      const shown = SHOWN[id];
      if (shown !== undefined && !(await shown(asker))) return [];
      return [{ id, done: await DONE[id](asker) }];
    }),
  );
  return { steps: steps.flat() };
}
