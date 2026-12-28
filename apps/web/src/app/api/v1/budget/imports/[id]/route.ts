// route.ts: DELETE /api/v1/budget/imports/:id: undoing a statement import whole.

import { getDb, undoImport } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the import. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Deletes every transaction the import added and answers 204, a second time too (BUD-7). Who imported it only: 404
 * for anyone else; 409 `budget_off`.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await undoImport(getDb(), principal, params.id);
    return noContent();
  },
});
