// notices.ts: who hears about reward requests: the adults who answer them when one is asked for, and the member who
// asked once it's answered. The words are the caller's, in the household's language.

import type { PushPrefs, Redemption } from "@app/shared";
import type { Db } from "../db";
import type { sendJob } from "../jobs/queue";
import { actingMemberId, type Principal } from "../principal";
import { notifyUsers } from "../push/notify";
import type { PushMessage } from "../push/send";

/** What a notice is about, for its words. */
export interface NoticeAbout {
  /** The member the request is for. */
  readonly name: string;
  /** The reward asked for. */
  readonly title: string;
}

/**
 * What the caller words a notice with: the message for one browser, from its prefs (`showDetails` decides whether the
 * words may name the member and the reward, SPEC Section 9) and what the notice is about.
 */
export type NoticeWords = (prefs: PushPrefs, about: NoticeAbout) => PushMessage;

/**
 * What a request is about: its member's name and its reward's title.
 *
 * @param db - The database client.
 * @param redemption - The request.
 * @returns The names.
 */
async function aboutOf(db: Db, redemption: Redemption): Promise<NoticeAbout> {
  const member = await db.member.findUnique({
    where: { id: redemption.memberId },
    select: { name: true },
  });
  return { name: member?.name ?? "", title: redemption.reward.title };
}

/**
 * Tells the admins and adults with a login that a reward was asked for (RWD-4, APP-4): those whose browsers have
 * reward requests on. The member who asked isn't told, as when an adult asks for themselves; a display without a PIN
 * names no one, so every adult hears.
 *
 * @param db - The database client.
 * @param principal - Who asked.
 * @param redemption - The request, as asking answered it.
 * @param words - The notice, per browser.
 * @param send - Queues a job; pg-boss's by default.
 * @returns How many pushes were queued.
 * @throws Error when the job queue can't be reached.
 * Side effects: send-push jobs.
 */
export async function noticeRewardRequested(
  db: Db,
  principal: Principal,
  redemption: Redemption,
  words: NoticeWords,
  send?: typeof sendJob,
): Promise<number> {
  const asker = actingMemberId(principal);
  const adults = await db.member.findMany({
    where: {
      active: true,
      role: { in: ["admin", "adult"] },
      userId: { not: null },
      ...(asker === null ? {} : { id: { not: asker } }),
    },
    select: { userId: true },
  });
  const userIds = adults.flatMap((member) => (member.userId === null ? [] : [member.userId]));
  const about = await aboutOf(db, redemption);
  return notifyUsers(db, userIds, "rewardRequests", (prefs) => words(prefs, about), send);
}

/**
 * Tells the member who asked that their request was answered: approved or denied. Their own login's browsers with
 * reward decisions on hear; a member without a login, or the adult who answered their own request, doesn't.
 *
 * @param db - The database client.
 * @param principal - Who answered.
 * @param redemption - The request, as the answer left it.
 * @param words - The notice, per browser.
 * @param send - Queues a job; pg-boss's by default.
 * @returns How many pushes were queued.
 * @throws Error when the job queue can't be reached.
 * Side effects: send-push jobs.
 */
export async function noticeRewardAnswered(
  db: Db,
  principal: Principal,
  redemption: Redemption,
  words: NoticeWords,
  send?: typeof sendJob,
): Promise<number> {
  if (redemption.memberId === actingMemberId(principal)) return 0;
  const member = await db.member.findUnique({
    where: { id: redemption.memberId },
    select: { userId: true },
  });
  if (member?.userId == null) return 0;
  const about = await aboutOf(db, redemption);
  return notifyUsers(db, [member.userId], "rewardDecisions", (prefs) => words(prefs, about), send);
}
