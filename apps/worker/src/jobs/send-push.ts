// send-push.ts: sends one push to one browser, queued by whatever had something to tell someone (notifyUsers).

import { SEND_PUSH_QUEUE, getDb, sendPush, type SendPushJob } from "@app/core";
import type { JobDefinition } from "./job";

/** Whether this process has said that notifications are held, so it says it once rather than for every push. */
let heldWarned = false;

export const sendPushJob: JobDefinition<SendPushJob> = {
  queue: SEND_PUSH_QUEUE,
  /**
   * Sends the push. A push service that can't take it just now throws, and pg-boss retries by the job's own policy
   * (notifyUsers); one that refuses it is logged and dropped.
   *
   * @param data - The subscription and the message.
   * @param logger - The job's logger.
   * Network calls and side effects: as {@link sendPush}.
   */
  async run(data, logger) {
    const outcome = await sendPush(getDb(), data.subscriptionId, data.message);
    if (outcome === "refused") {
      logger.warn({ subscriptionId: data.subscriptionId }, "A push service refused a notification");
    }
    // Once per process: every push is held alike until an admin puts the old APP_SECRET_KEY back or resets the keys.
    if (outcome === "held" && !heldWarned) {
      heldWarned = true;
      logger.warn(
        "Notifications are held: their key can't be read with this APP_SECRET_KEY. Put the old one back, or reset it in the app.",
      );
    }
  },
};
