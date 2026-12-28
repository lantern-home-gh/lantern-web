// member-rules.ts: the household's keyword rules, stored: listing, adding, changing, and removing them, in priority
// order without gaps. Matching is rules.ts; the events API applies the rules when it expands occurrences.

import type { MemberRule, MemberRuleUpdate, NewMemberRule } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { serializable } from "../db/transaction";
import { NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { checkMembers } from "../members/check";
import { compileRule, loadRules, type RuleRecord } from "./rules";

const RETRY = "Someone else changed the rules just now; try again.";

const ruleInclude = { members: { select: { memberId: true } } } as const;

/**
 * Every rule, for Settings and for anyone wondering why an event shows under someone.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household.
 * @returns The rules in priority order.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listMemberRules(db: Db, principal: Principal): Promise<MemberRule[]> {
  authorize(principal, "records.read");
  return (await loadRules(db)).map(toMemberRule);
}

/**
 * Adds a rule, last unless `priority` places it.
 *
 * @param db - The database client.
 * @param principal - Who adds it; admins only.
 * @param input - The pattern, how it matches, and the members.
 * @returns The rule.
 * @throws ForbiddenError; ValidationFailedError `invalid_pattern` or `unknown_member`.
 *
 * Side effects: writes `member_rule`, `member_rule_member`, and `audit_log`; publishes `member_rule` and `event`
 * notices, since every occurrence may now be for someone else.
 */
export async function createMemberRule(
  db: Db,
  principal: Principal,
  input: NewMemberRule,
): Promise<MemberRule> {
  authorize(principal, "settings.manage");
  compileRule(input);
  return serializable(db, RETRY, async (tx) => {
    const memberIds = await checkMembers(tx, input.memberIds);
    const count = await tx.memberRule.count();
    const row = await tx.memberRule.create({
      data: {
        pattern: input.pattern,
        matchType: input.matchType,
        priority: count,
        members: { create: memberIds.map((memberId) => ({ memberId })) },
      },
    });
    if (input.priority !== undefined) await moveRule(tx, row.id, input.priority);
    await recordAudit(tx, {
      principal,
      action: "member_rule.create",
      entity: "member_rule",
      entityId: row.id,
      diff: { pattern: input.pattern, matchType: input.matchType, memberIds },
    });
    await publishChange(tx, ["member_rule", "event"], [row.id]);
    return findRule(tx, row.id);
  });
}

/**
 * Changes a rule. `priority` is the position wanted; the rules are renumbered from 0 around it.
 *
 * @param db - The database client.
 * @param principal - Who changes it; admins only.
 * @param id - The rule.
 * @param patch - The fields to change.
 * @returns The rule afterwards.
 * @throws ForbiddenError; NotFoundError; ValidationFailedError `invalid_pattern` or `unknown_member`.
 *
 * Side effects: writes `member_rule`, `member_rule_member`, and `audit_log`; publishes `member_rule` and `event`
 * notices.
 */
export async function updateMemberRule(
  db: Db,
  principal: Principal,
  id: string,
  patch: MemberRuleUpdate,
): Promise<MemberRule> {
  authorize(principal, "settings.manage");
  return serializable(db, RETRY, async (tx) => {
    const before = await findRule(tx, id);
    compileRule({
      pattern: patch.pattern ?? before.pattern,
      matchType: patch.matchType ?? before.matchType,
    });
    const memberIds =
      patch.memberIds === undefined ? undefined : await checkMembers(tx, patch.memberIds);
    await tx.memberRule.update({
      where: { id },
      data: {
        ...(patch.pattern === undefined ? {} : { pattern: patch.pattern }),
        ...(patch.matchType === undefined ? {} : { matchType: patch.matchType }),
        ...(memberIds === undefined
          ? {}
          : {
              members: {
                deleteMany: {},
                create: memberIds.map((memberId) => ({ memberId })),
              },
            }),
      },
    });
    if (patch.priority !== undefined) await moveRule(tx, id, patch.priority);
    await recordAudit(tx, {
      principal,
      action: "member_rule.update",
      entity: "member_rule",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    await publishChange(tx, ["member_rule", "event"], [id]);
    return findRule(tx, id);
  });
}

/**
 * Removes a rule; the events it assigned fall back to the next matching rule or their calendar's members.
 *
 * @param db - The database client.
 * @param principal - Who removes it; admins only.
 * @param id - The rule.
 * @throws ForbiddenError; NotFoundError.
 *
 * Side effects: deletes from `member_rule` and `member_rule_member`; writes `audit_log`; publishes `member_rule` and
 * `event` notices.
 */
export async function deleteMemberRule(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "settings.manage");
  await serializable(db, RETRY, async (tx) => {
    const before = await findRule(tx, id);
    await tx.memberRule.delete({ where: { id } });
    await renumber(tx, null);
    await recordAudit(tx, {
      principal,
      action: "member_rule.delete",
      entity: "member_rule",
      entityId: id,
      diff: { pattern: before.pattern },
    });
    await publishChange(tx, ["member_rule", "event"], [id]);
  });
}

async function findRule(tx: Tx, id: string): Promise<MemberRule> {
  const row = await tx.memberRule.findUnique({ where: { id }, include: ruleInclude });
  if (row === null) throw new NotFoundError("There is no such rule.");
  return toMemberRule({
    id: row.id,
    pattern: row.pattern,
    matchType: row.matchType,
    priority: row.priority,
    memberIds: row.members.map((member) => member.memberId),
  });
}

/**
 * Puts a rule at a position and renumbers the rest around it from 0, so the order has no gaps or ties whatever the
 * client sends (as calendars' `sortOrder` does).
 *
 * @param tx - The transaction.
 * @param id - The rule that moves.
 * @param position - Where it goes; past the end means last.
 */
async function moveRule(tx: Tx, id: string, position: number): Promise<void> {
  await renumber(tx, { id, position });
}

async function renumber(tx: Tx, moving: { id: string; position: number } | null): Promise<void> {
  const rows = await tx.memberRule.findMany({
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    select: { id: true, priority: true },
  });
  const others = rows.map((row) => row.id).filter((other) => other !== moving?.id);
  const ordered =
    moving === null
      ? others
      : [
          ...others.slice(0, Math.min(moving.position, others.length)),
          moving.id,
          ...others.slice(Math.min(moving.position, others.length)),
        ];
  const current = new Map(rows.map((row) => [row.id, row.priority]));
  for (const [priority, ruleId] of ordered.entries()) {
    if (current.get(ruleId) !== priority) {
      await tx.memberRule.update({ where: { id: ruleId }, data: { priority } });
    }
  }
}

function toMemberRule(record: RuleRecord): MemberRule {
  return {
    id: record.id,
    pattern: record.pattern,
    matchType: record.matchType,
    priority: record.priority,
    memberIds: [...record.memberIds],
  };
}
