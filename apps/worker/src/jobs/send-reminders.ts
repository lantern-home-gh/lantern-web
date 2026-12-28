// send-reminders.ts: every minute, sends the reminders whose time has come: before events, and chores at their due
// times, worded in the household's language and on its clock.

import { getDb, getHouseholdIntl, sendChoreReminders, sendEventReminders } from "@app/core";
import { workerTimeFormat, workerTranslator } from "../messages";
import type { JobDefinition } from "./job";

export const sendRemindersJob: JobDefinition = {
  queue: "send-reminders",
  // Every minute: a reminder is due at its minute, and still sent for 10 minutes after if a run was missed.
  cron: "* * * * *",
  /**
   * Sends the reminders due now.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for what was sent.
   * Side effects and network calls: as {@link sendEventReminders} and {@link sendChoreReminders}.
   */
  async run(_data, logger) {
    const db = getDb();
    const intl = await getHouseholdIntl(db);
    const t = workerTranslator(intl.locale);
    const time = workerTimeFormat(intl);
    const events = await sendEventReminders(db, (prefs, about) => {
      const at = time.format(about.start.epochMilliseconds);
      return {
        payload: {
          title: t("push.eventReminder.title"),
          body: prefs.showDetails
            ? t("push.eventReminder.details", { title: about.title, time: at })
            : t("push.eventReminder.body", { time: at }),
          path: "/app/calendar",
        },
        // Worth nothing once the event has begun.
        ttlSeconds: Math.max(60, prefs.eventLeadMinutes * 60),
        urgency: "high",
      };
    });
    const chores = await sendChoreReminders(db, (prefs, about) => {
      const at = time.format(about.at.epochMilliseconds);
      const body = !prefs.showDetails
        ? t("push.choreReminder.body", { time: at })
        : about.own || about.name === null
          ? t("push.choreReminder.details", { title: about.title, time: at })
          : t("push.choreReminder.theirs", { name: about.name, title: about.title, time: at });
      return {
        payload: { title: t("push.choreReminder.title"), body, path: "/app/chores" },
        // An hour: a reminder read late still says it's due.
        ttlSeconds: 60 * 60,
        urgency: "high",
      };
    });
    if (events + chores > 0) logger.info({ events, chores }, "Sent reminders");
  },
};
