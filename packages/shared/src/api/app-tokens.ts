// app-tokens.ts: the mobile app's sign-ins: POST /api/v1/app-tokens, and a person's own under /api/v1/me/app-tokens.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** The prefix every app token starts with, so a leaked one is recognizable for what it is. */
export const APP_TOKEN_PREFIX = "lantern_app_";

/** Body of POST /app-tokens: the login, and what the app calls the phone. */
export const appTokenRequestSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(80),
});

/** One of a person's app sign-ins, as More lists them; never the token. */
export const appTokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: instantSchema,
  lastSeenAt: instantSchema.nullable(),
});

/** Response of POST /app-tokens: the sign-in and its token, shown this once. */
export const appTokenCreatedSchema = appTokenSchema.extend({
  token: z.string().startsWith(APP_TOKEN_PREFIX),
});

/** Path parameters of DELETE /me/app-tokens/:id. */
export const appTokenParamsSchema = z.object({ id: z.uuid() });

/** Response of GET /me/app-tokens: the unrevoked ones, newest first. */
export const appTokensResponseSchema = z.object({ tokens: z.array(appTokenSchema) });

export type AppTokenRequest = z.infer<typeof appTokenRequestSchema>;
export type AppToken = z.infer<typeof appTokenSchema>;
export type AppTokenCreated = z.infer<typeof appTokenCreatedSchema>;
export type AppTokensResponse = z.infer<typeof appTokensResponseSchema>;

/** Response of POST /me/media-ticket: a ticket for media addresses (`?ticket=`), and when it stops working. */
export const mediaTicketSchema = z.object({ ticket: z.string(), expiresAt: instantSchema });

export type MediaTicket = z.infer<typeof mediaTicketSchema>;
