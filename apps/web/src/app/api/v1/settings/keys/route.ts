// route.ts: GET /api/v1/settings/keys: whether the push and link key pairs read under the server's APP_SECRET_KEY,
// for the admin's notice after a restore under another key (#1942).

import { getDb, getKeyHealth } from "@app/core";
import type { KeyHealth } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Each pair's state: `ok`, `unreadable`, or `none`. Admins only (403 otherwise); writes nothing. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<KeyHealth> => getKeyHealth(getDb(), principal),
});
