// route.ts: POST /api/v1/settings/keys/reset: an admin who can't put the old APP_SECRET_KEY back replaces the push and
// link key pairs that don't read under this one (#1942).

import { getDb, resetUnreadableKeys } from "@app/core";
import type { KeyHealth } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Replaces each pair that doesn't read, answering each pair's state afterwards; one that reads is left alone, so a
 * repeat changes nothing. Admins only (403 otherwise). Side effects: as resetUnreadableKeys (every subscription
 * marked, its prefs kept, every link marked to be linked again, audited, `link` notices).
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  handler: ({ principal }): Promise<KeyHealth> => resetUnreadableKeys(getDb(), principal),
});
