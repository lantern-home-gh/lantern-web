// route.ts: GET /api/v1/storage: how much disk Lantern uses, or how much of their limit uploaded photos take,
// and whether it's past the household's warning threshold; for Settings → Storage and the app's top bar.

import { getDb, getStorageUsage } from "@app/core";
import type { StorageUsage } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The usage. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<StorageUsage> => getStorageUsage(getDb(), principal),
});
