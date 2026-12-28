// steps.int.test.ts: each role's first steps against a household that starts as setup leaves it: every step undone,
// each one ticking once the household's data holds its fact, and the child's showing only while they can be done.

// The tests run in order on one household, the facts piling up as a family's would: the admin's first, then the adult
// and the child are given logins (which ticks the admin's family step) and do theirs.

import { Temporal, type OnboardingSteps } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { fromInstant, fromPlainDate } from "../db/dates";
import { ForbiddenError } from "../errors";
import type { Principal } from "../principal";
import { firstSteps } from "./steps";

const db = getDb();
const DAY = fromPlainDate(Temporal.PlainDate.from("2031-03-12"));
let admin: Principal;
let adult: Principal;
let child: Principal;
let contributor: Principal;
let ids: { admin: string; adult: string; child: string; contributor: string };

/**
 * The steps as pairs of id and done, in the order they came.
 *
 * @param principal - Whose steps.
 * @returns Each step's id and whether it's done.
 */
async function steps(principal: Principal): Promise<[string, boolean][]> {
  const answer: OnboardingSteps = await firstSteps(db, principal);
  return answer.steps.map((step) => [step.id, step.done]);
}

/**
 * Whether one step is done.
 *
 * @param principal - Whose steps.
 * @param id - The step.
 * @returns Done, not done, or undefined while the step doesn't show.
 */
async function done(principal: Principal, id: string): Promise<boolean | undefined> {
  return new Map(await steps(principal)).get(id);
}

/**
 * Gives a member a login, as an admin does: the user, the link, and the audit row.
 *
 * @param memberId - The member.
 * @param name - Their name, which makes the user's id and email.
 * @param at - When, for the audit row.
 * @returns The user's id.
 */
async function giveLogin(memberId: string, name: string, at: string): Promise<string> {
  const userId = `user-${name}`;
  await db.user.create({ data: { id: userId, name, email: `${name}@example.com` } });
  await db.member.update({ where: { id: memberId }, data: { userId } });
  await audit("member.login_set", "member", memberId, at);
  return userId;
}

/**
 * Writes an audit row at a given time, so the password rule's order doesn't hang on two writes' milliseconds.
 *
 * @param action - The action.
 * @param entity - What it's about.
 * @param entityId - Its id.
 * @param at - When, as an instant.
 */
async function audit(action: string, entity: string, entityId: string, at: string): Promise<void> {
  await db.auditLog.create({
    data: {
      actor: "user",
      action,
      entity,
      entityId,
      createdAt: fromInstant(Temporal.Instant.from(at)),
    },
  });
}

beforeAll(async () => {
  await db.household.create({ data: { name: "The Does", timezone: "UTC", locale: "en" } });
  await db.user.create({ data: { id: "user-jo", name: "Jo", email: "jo@example.com" } });
  // As setup leaves a household: the admin alone has a login.
  const jo = await db.member.create({
    data: { name: "Jo", color: "coral", role: "admin", userId: "user-jo", sortOrder: 0 },
  });
  const sam = await db.member.create({
    data: { name: "Sam", color: "mint", role: "adult", sortOrder: 1 },
  });
  const kit = await db.member.create({
    data: { name: "Kit", color: "sky", role: "child", sortOrder: 2 },
  });
  const gran = await db.member.create({
    data: { name: "Gran", color: "lavender", role: "contributor", sortOrder: 3 },
  });
  ids = { admin: jo.id, adult: sam.id, child: kit.id, contributor: gran.id };
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
  child = { kind: "user", userId: "user-kit", memberId: kit.id, role: "child" };
  contributor = { kind: "user", userId: "user-gran", memberId: gran.id, role: "contributor" };
  await db.calendar.create({ data: { kind: "local", name: "Family", color: "teal" } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("firstSteps", () => {
  it("SET-7: lists the admin's six steps in order, every one undone on a fresh household", async () => {
    expect(await steps(admin)).toEqual([
      ["event", false],
      ["calendars", false],
      ["family", false],
      ["chore", false],
      ["display", false],
      ["phone", false],
    ]);
  });

  it("SET-7: gives the contributor none, and refuses a display and a login without a member", async () => {
    expect(await steps(contributor)).toEqual([]);
    const display: Principal = {
      kind: "device",
      deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
      permissions: { editEvents: true, editLists: true },
    };
    await expect(firstSteps(db, display)).rejects.toThrow(ForbiddenError);
    const memberless: Principal = { kind: "user", userId: "user-x", memberId: null, role: null };
    await expect(firstSteps(db, memberless)).rejects.toThrow(ForbiddenError);
  });

  // Only an event someone added counts: a subscribed calendar's are imported, and a deleted one is gone.
  it("SET-7: ticks the event step for a live event in a live local calendar", async () => {
    const feed = await db.calendar.create({ data: { kind: "feed", name: "Work", color: "lime" } });
    const local = await db.calendar.findFirstOrThrow({ where: { kind: "local" } });
    const event = (calendarId: string, uid: string) => ({
      calendarId,
      uid,
      title: "Dentist",
      allDay: true,
      startDate: DAY,
      endDate: fromPlainDate(Temporal.PlainDate.from("2031-03-13")),
      spanStart: fromPlainDate(Temporal.PlainDate.from("2031-03-11")),
      spanEnd: fromPlainDate(Temporal.PlainDate.from("2031-03-14")),
    });
    await db.event.create({ data: { ...event(feed.id, "standup@work"), source: "feed" } });
    await db.event.create({ data: { ...event(local.id, "gone@lantern"), deletedAt: DAY } });
    expect(await done(admin, "event")).toBe(false);
    await db.event.create({ data: event(local.id, "dentist@lantern") });
    expect(await done(admin, "event")).toBe(true);
  });

  it("SET-7: ticks the calendars step for a subscribed or holiday calendar", async () => {
    // The feed calendar above already counts; a household with only holidays does too.
    expect(await done(admin, "calendars")).toBe(true);
    await db.calendar.updateMany({ where: { kind: "feed" }, data: { deletedAt: DAY } });
    expect(await done(admin, "calendars")).toBe(false);
    await db.calendar.create({
      data: { kind: "holiday", name: "England", color: "slate", holidayCountry: "GB" },
    });
    expect(await done(admin, "calendars")).toBe(true);
  });

  it("SET-7: ticks the chore step for a live chore", async () => {
    const chore = {
      title: "Bins",
      startsOn: DAY,
      rotationStartedOn: DAY,
      assignees: { create: [{ memberId: ids.admin, position: 0 }] },
    };
    await db.chore.create({ data: { ...chore, deletedAt: DAY } });
    expect(await done(admin, "chore")).toBe(false);
    await db.chore.create({ data: chore });
    expect(await done(admin, "chore")).toBe(true);
  });

  it("SET-7: ticks the display step for a display not revoked", async () => {
    const device = (name: string) => ({
      name,
      pairedAt: DAY,
      pairedByMemberId: ids.admin,
      tokenHash: name.padEnd(64, "0"),
    });
    await db.device.create({ data: { ...device("Old"), revokedAt: DAY } });
    expect(await done(admin, "display")).toBe(false);
    await db.device.create({ data: device("Kitchen") });
    expect(await done(admin, "display")).toBe(true);
  });

  it("SET-7: ticks the phone step for an app token of this login's not revoked", async () => {
    await db.appToken.create({
      data: { userId: "user-jo", name: "Old phone", tokenHash: "a".repeat(64), revokedAt: DAY },
    });
    expect(await done(admin, "phone")).toBe(false);
    await db.appToken.create({
      data: { userId: "user-jo", name: "Jo's phone", tokenHash: "b".repeat(64) },
    });
    expect(await done(admin, "phone")).toBe(true);
  });

  // Setup's members have no logins, so "another member exists" would tick at first sight; a login is the step.
  it("SET-7: ticks the family step once another active member has a login", async () => {
    expect(await done(admin, "family")).toBe(false);
    await giveLogin(ids.adult, "sam", "2031-03-12T09:00:00Z");
    expect(await done(admin, "family")).toBe(true);
    await db.member.update({ where: { id: ids.adult }, data: { active: false } });
    expect(await done(admin, "family")).toBe(false);
    await db.member.update({ where: { id: ids.adult }, data: { active: true } });
  });

  it("SET-7: lists the adult's three steps in order, undone until they do them", async () => {
    expect(await steps(adult)).toEqual([
      ["password", false],
      ["phone", false],
      ["feed", false],
    ]);
  });

  // Setup's first admin typed their own password in the wizard, and no admin's login_set is on record for it, so an
  // admin later made an adult has nothing left to replace. Jo has no change of password on record at this point.
  it("SET-7: counts setup's first admin's password as their own once they're an adult", async () => {
    const madeAdult: Principal = {
      kind: "user",
      userId: "user-jo",
      memberId: ids.admin,
      role: "adult",
    };
    expect(await done(madeAdult, "password")).toBe(true);
  });

  // The admin who gave the login chose its password; a reset puts one they chose back.
  it("SET-7: ticks the password step once they choose their own, and unticks it after an admin's reset", async () => {
    // A change before the login was given (an older login of theirs) doesn't count.
    await audit("user.change_password", "user", "user-sam", "2031-03-12T08:00:00Z");
    expect(await done(adult, "password")).toBe(false);
    await audit("user.change_password", "user", "user-sam", "2031-03-12T10:00:00Z");
    expect(await done(adult, "password")).toBe(true);
    // An admin's reset unticks it, and someone else's change after it says nothing about theirs.
    await audit("member.login_reset", "member", ids.adult, "2031-03-12T11:00:00Z");
    await audit("user.change_password", "user", "user-jo", "2031-03-12T12:00:00Z");
    expect(await done(adult, "password")).toBe(false);
    await audit("user.change_password", "user", "user-sam", "2031-03-12T13:00:00Z");
    expect(await done(adult, "password")).toBe(true);
  });

  it("SET-7: ticks the adult's phone step for a push subscription of their login's", async () => {
    await db.pushSubscription.create({
      data: {
        userId: "user-sam",
        endpoint: "https://push.example.com/sam",
        keys: { p256dh: "key", auth: "auth" },
      },
    });
    expect(await done(adult, "phone")).toBe(true);
  });

  it("SET-7: ticks the feed step for a calendar feed they made and haven't revoked", async () => {
    const feed = (name: string, createdByMemberId: string) => ({
      name,
      tokenHash: name.padEnd(64, "0"),
      createdByMemberId,
    });
    await db.outboundFeed.create({ data: feed("Jo's", ids.admin) });
    await db.outboundFeed.create({ data: { ...feed("Old", ids.adult), revokedAt: DAY } });
    expect(await done(adult, "feed")).toBe(false);
    await db.outboundFeed.create({ data: feed("Sam's phone", ids.adult) });
    expect(await done(adult, "feed")).toBe(true);
  });

  // A step nobody could do would sit undone for good: the admin's chore is Jo's, and there are no rewards yet.
  it("SET-7: shows a child only their buddy while they have no chore and nothing to save for", async () => {
    await giveLogin(ids.child, "kit", "2031-03-12T09:00:00Z");
    expect(await steps(child)).toEqual([["buddy", false]]);
    await db.member.update({ where: { id: ids.child }, data: { buddyId: "frog" } });
    expect(await steps(child)).toEqual([["buddy", true]]);
  });

  it("SET-7: shows the chore step for a live, active chore of theirs or anyone's, and ticks it for a completion", async () => {
    const chore = (title: string, memberIds: string[]) => ({
      title,
      startsOn: DAY,
      rotationStartedOn: DAY,
      assignees: { create: memberIds.map((memberId, position) => ({ memberId, position })) },
    });
    const paused = await db.chore.create({ data: { ...chore("Bed", [ids.child]), active: false } });
    expect(await done(child, "chore-done")).toBeUndefined();
    await db.chore.update({ where: { id: paused.id }, data: { active: true } });
    expect(await steps(child)).toEqual([
      ["buddy", true],
      ["chore-done", false],
    ]);
    await db.chore.update({ where: { id: paused.id }, data: { deletedAt: DAY } });
    expect(await done(child, "chore-done")).toBeUndefined();

    const anyone = await db.chore.create({ data: chore("Feed the cats", []) });
    expect(await done(child, "chore-done")).toBe(false);
    await db.choreCompletion.create({
      data: {
        choreId: anyone.id,
        occurrenceDate: DAY,
        memberId: ids.child,
        status: "pending_approval",
        completedAt: DAY,
      },
    });
    expect(await done(child, "chore-done")).toBe(true);
  });

  it("SET-7: shows the goal step while points are on and a live, active reward is for them, and ticks it for a goal that stands", async () => {
    await db.reward.create({
      data: { title: "Late night", cost: 30, members: { create: [{ memberId: ids.adult }] } },
    });
    await db.reward.create({ data: { title: "Old prize", cost: 5, active: false } });
    expect(await done(child, "goal")).toBeUndefined();

    const everyone = await db.reward.create({ data: { title: "Movie night", cost: 40 } });
    expect(await steps(child)).toEqual([
      ["buddy", true],
      ["chore-done", true],
      ["goal", false],
    ]);
    await db.savingsGoal.create({ data: { memberId: ids.child, rewardId: everyone.id } });
    expect(await done(child, "goal")).toBe(true);

    // A goal stands only while its reward is live and still for them, as the Chores and Rewards screens read it; the row
    // outlives both changes, and another reward for everyone keeps the step showing.
    await db.reward.create({ data: { title: "Ice cream", cost: 10 } });
    await db.reward.update({ where: { id: everyone.id }, data: { deletedAt: DAY } });
    expect(await done(child, "goal")).toBe(false);
    const pocket = await db.reward.create({
      data: { title: "Pocket money", cost: 20, members: { create: [{ memberId: ids.child }] } },
    });
    await db.savingsGoal.update({ where: { memberId: ids.child }, data: { rewardId: pocket.id } });
    expect(await done(child, "goal")).toBe(true);
    await db.reward.update({
      where: { id: pocket.id },
      data: { members: { deleteMany: {}, create: [{ memberId: ids.adult }] } },
    });
    expect(await done(child, "goal")).toBe(false);

    await db.household.updateMany({ data: { settings: { points: false } } });
    expect(await steps(child)).toEqual([
      ["buddy", true],
      ["chore-done", true],
    ]);
  });
});
