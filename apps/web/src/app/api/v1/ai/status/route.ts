// route.ts: GET /api/v1/ai/status: whether AI is on, which every screen reads before showing any AI.

import { getAiStatus, getDb } from "@app/core";
import type { AiStatus } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Whether a provider is set and whether its model reads images. Everyone who reads records; a contributor gets 403. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<AiStatus> => getAiStatus(getDb(), principal),
});
