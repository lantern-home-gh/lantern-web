// reward-notices.ts: the push notifications that follow a reward request and its answer, worded in the household's
// language and queued for the worker; a notice that can't be queued is logged, never failing the write it follows.

import {
  getDb,
  getHouseholdIntl,
  noticeRewardAnswered,
  noticeRewardRequested,
  type Principal,
} from "@app/core";
import type { Redemption } from "@app/shared";
import { enqueue } from "./jobs";
import { logger } from "./logger";
import { serverTranslator } from "./messages";

/** Where a tap on either notice goes: Rewards, under Chores (#1212). */
const REWARDS_PATH = "/app/chores/rewards";

/** A day: an answer read late is still worth reading. */
const TTL_SECONDS = 24 * 60 * 60;

/**
 * Tells the adults that a reward was asked for.
 *
 * @param principal - Who asked.
 * @param redemption - The request.
 * @returns Resolves once queued, or once a failure is logged.
 * Side effects: send-push jobs.
 */
export async function tellRewardRequested(
  principal: Principal,
  redemption: Redemption,
): Promise<void> {
  const db = getDb();
  try {
    const t = serverTranslator((await getHouseholdIntl(db)).locale);
    await noticeRewardRequested(
      db,
      principal,
      redemption,
      (prefs, about) => ({
        payload: {
          title: t("push.rewardRequest.title"),
          body: prefs.showDetails
            ? t("push.rewardRequest.details", { name: about.name, title: about.title })
            : t("push.rewardRequest.body"),
          path: REWARDS_PATH,
          tag: `redemption-${redemption.id}`,
        },
        ttlSeconds: TTL_SECONDS,
        urgency: "normal",
      }),
      enqueue,
    );
  } catch (error) {
    logger.error(
      { err: error, redemptionId: redemption.id },
      "Couldn't queue a reward request's notice",
    );
  }
}

/**
 * Tells the member who asked that their request was approved or denied.
 *
 * @param principal - Who answered.
 * @param redemption - The request, as the answer left it.
 * @returns Resolves once queued, or once a failure is logged.
 * Side effects: send-push jobs.
 */
export async function tellRewardAnswered(
  principal: Principal,
  redemption: Redemption,
): Promise<void> {
  const db = getDb();
  const answer = redemption.status === "approved" ? "approved" : "denied";
  try {
    const t = serverTranslator((await getHouseholdIntl(db)).locale);
    await noticeRewardAnswered(
      db,
      principal,
      redemption,
      (prefs, about) => ({
        payload: {
          title: t("push.rewardAnswer.title"),
          body: prefs.showDetails
            ? t(`push.rewardAnswer.${answer}Details`, { title: about.title })
            : t(`push.rewardAnswer.${answer}`),
          path: REWARDS_PATH,
          tag: `redemption-${redemption.id}`,
        },
        ttlSeconds: TTL_SECONDS,
        urgency: "normal",
      }),
      enqueue,
    );
  } catch (error) {
    logger.error(
      { err: error, redemptionId: redemption.id },
      "Couldn't queue a reward answer's notice",
    );
  }
}
