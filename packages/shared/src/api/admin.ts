// admin.ts: administration actions that exist only outside production: POST /api/v1/admin/reset-demo.

import * as z from "zod";

/** The answer to a reset request: the job is queued; the worker does the rest and signs everyone out. */
export const resetDemoResponseSchema = z.object({ queued: z.literal(true) });

export type ResetDemoResponse = z.infer<typeof resetDemoResponseSchema>;
