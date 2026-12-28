// route.ts: POST /api/v1/push/test: a test notification to this browser, to check notifications work on it.

import { getDb, getHouseholdIntl, sendTestPush } from "@app/core";
import { pushTestBodySchema, type PushTestBody } from "@app/shared";
import { enqueue } from "@/server/jobs";
import { serverTranslator } from "@/server/messages";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Queues the test notification and answers 204; the worker sends it within a few seconds. For the signed-in member
 * whose browser it is: 403 for a display, a contributor, or a login without a member; 404 for a browser not saved for
 * them; 422 `rate_limited` past five in ten minutes. Side effects: one send-push job.
 */
export const POST = defineRoute<PushTestBody>({
  method: "POST",
  auth: "required",
  body: pushTestBodySchema,
  handler: async ({ principal, body }) => {
    const db = getDb();
    const t = serverTranslator((await getHouseholdIntl(db)).locale);
    await sendTestPush(
      db,
      principal,
      body.endpoint,
      {
        payload: {
          title: t("push.test.title"),
          body: t("push.test.body"),
          path: "/app/more/notifications",
          tag: "test",
        },
        // Worth seeing only while someone is checking the device.
        ttlSeconds: 600,
        urgency: "high",
      },
      { send: enqueue },
    );
    return noContent();
  },
});
