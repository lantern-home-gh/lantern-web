// ping.ts: GET /api/v1/ping, the smallest endpoint: the server's clock, and an echo of the `echo` query parameter.
// It exists so the route wrapper and the client have one real endpoint to prove themselves on.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** Query of GET /ping. */
export const pingQuerySchema = z.object({
  echo: z.string().max(100).optional(),
});

/** Response of GET /ping. */
export const pingResponseSchema = z.object({
  now: instantSchema,
  echo: z.string().optional(),
});

export type PingQuery = z.infer<typeof pingQuerySchema>;
export type PingResponse = z.infer<typeof pingResponseSchema>;
