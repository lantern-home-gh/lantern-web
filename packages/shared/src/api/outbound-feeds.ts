// outbound-feeds.ts: outbound feeds on the wire: links to the household's calendar, or chosen members', that Google
// Calendar, Apple Calendar, Proton, or any calendar app can subscribe to.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** A feed. Its link holds a secret token, shown only when the feed is made or its token rotated. */
export const outboundFeedSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** The members whose events it carries; `null` for the whole family. */
  memberIds: z.array(z.uuid()).nullable(),
  /** Whether subscribed calendars' events go out too. */
  includeImported: z.boolean(),
  /** Whether event notes go out. */
  includeNotes: z.boolean(),
  /** When a calendar app last fetched it; `null` before the first time. */
  lastFetchedAt: instantSchema.nullable(),
  createdAt: instantSchema,
});

export type OutboundFeed = z.infer<typeof outboundFeedSchema>;

export const outboundFeedsResponseSchema = z.array(outboundFeedSchema);

/** A feed just made or rotated, with its link: `https://…/feeds/<token>.ics`. Only this answer carries it. */
export const outboundFeedWithLinkSchema = outboundFeedSchema.extend({ url: z.url() });

export type OutboundFeedWithLink = z.infer<typeof outboundFeedWithLinkSchema>;

/** Body of POST /calendar-feeds. */
export const newOutboundFeedSchema = z.object({
  name: z.string().trim().min(1).max(80),
  memberIds: z.array(z.uuid()).min(1).max(50).nullable().default(null),
  includeImported: z.boolean().default(false),
  includeNotes: z.boolean().default(false),
});

export type NewOutboundFeed = z.infer<typeof newOutboundFeedSchema>;
export type NewOutboundFeedBody = z.input<typeof newOutboundFeedSchema>;

/** Body of PATCH /calendar-feeds/:id. */
export const outboundFeedUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    memberIds: z.array(z.uuid()).min(1).max(50).nullable(),
    includeImported: z.boolean(),
    includeNotes: z.boolean(),
  })
  .partial();

export type OutboundFeedUpdate = z.infer<typeof outboundFeedUpdateSchema>;

export const outboundFeedParamsSchema = z.object({ id: z.uuid() });
