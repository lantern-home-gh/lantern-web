// inbox.ts: the household's email inbox on the wire: the mailbox an admin connects, the connection as Settings shows
// it (never its password), and the log of the messages read.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** Why a connection to the mailbox failed (docs/integrations/imap.md, "Errors"). */
export const INBOX_ERROR_CODES = [
  "inbox_unreachable",
  "inbox_tls_failed",
  "inbox_unauthorized",
  "inbox_no_folder",
  "inbox_bad_response",
] as const;

export const inboxErrorCodeSchema = z.enum(INBOX_ERROR_CODES);

export type InboxErrorCode = z.infer<typeof inboxErrorCodeSchema>;

/** How the connection is secured: TLS from the start, STARTTLS (required), or none, for a server on the LAN. */
export const INBOX_SECURITIES = ["tls", "starttls", "none"] as const;

export const inboxSecuritySchema = z.enum(INBOX_SECURITIES);

export type InboxSecurity = z.infer<typeof inboxSecuritySchema>;

/**
 * Body of PUT /settings/inbox: the server, the login, the folder, and the extra senders allowed besides the members
 * (EML-2). Leaving the password out keeps the stored one, for the same server, port, security, and login only.
 */
export const inboxConnectSchema = z.object({
  /** A host name or an IP address: no scheme, port, or path. */
  host: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .pipe(z.union([z.hostname(), z.ipv4(), z.ipv6()])),
  port: z.int().min(1).max(65_535),
  security: inboxSecuritySchema,
  username: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(512).optional(),
  folder: z.string().trim().min(1).max(200).default("INBOX"),
  /** Lowercased and without repeats, so the allowlist compares addresses as mail does. */
  extraSenders: z
    .array(z.string().trim().toLowerCase().pipe(z.email()))
    .max(50)
    .default([])
    .transform((senders) => [...new Set(senders)]),
});

export type InboxConnect = z.infer<typeof inboxConnectSchema>;

/** The connection as Settings shows it: never its password. */
export const inboxConnectionSchema = z.object({
  host: z.string(),
  port: z.int(),
  security: inboxSecuritySchema,
  username: z.string(),
  folder: z.string(),
  extraSenders: z.array(z.string()),
  /** When the watcher last checked the mailbox without an error; null before the first. */
  lastCheckedAt: instantSchema.nullable(),
  /** The last check's failure; null while healthy. */
  errorCode: inboxErrorCodeSchema.nullable(),
});

export type InboxConnectionView = z.infer<typeof inboxConnectionSchema>;

/** Response of GET and PUT /settings/inbox: the connection, or null while no mailbox is connected. */
export const inboxConnectionResponseSchema = z.object({
  connection: inboxConnectionSchema.nullable(),
});

/** What became of a message (EML-4): from a sender not allowed, logged, an invite applied, queued for AI, or failed. */
export const INBOX_MESSAGE_STATUSES = ["ignored", "logged", "invite", "queued", "failed"] as const;

export const inboxMessageStatusSchema = z.enum(INBOX_MESSAGE_STATUSES);

export type InboxMessageStatus = z.infer<typeof inboxMessageStatusSchema>;

/** What an invite did to its event (EML-3): made it, changed it, removed it, nothing (not newer), or nothing known. */
export const INVITE_OUTCOMES = ["created", "updated", "cancelled", "unchanged", "unknown"] as const;

/**
 * One thing done with a message, as stored in its `actions`:
 * - `invite`: an event an invite named, by UID and title, and what became of it;
 * - `calendar`: a calendar part Lantern doesn't act on, with its iTIP method (REPLY, COUNTER, ...);
 * - `ai_import`: the import the message became, while AI is on (#839);
 * - `error`: why the message failed.
 */
export const inboxActionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("invite"),
    outcome: z.enum(INVITE_OUTCOMES),
    uid: z.string(),
    title: z.string(),
  }),
  z.object({ kind: z.literal("calendar"), method: z.string() }),
  z.object({ kind: z.literal("ai_import"), importId: z.uuid() }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);

export type InboxAction = z.infer<typeof inboxActionSchema>;

/** A message in the processing log (EML-4). */
export const inboxMessageSchema = z.object({
  id: z.uuid(),
  /** The From address, lowercase; empty for a message without one. */
  from: z.string(),
  subject: z.string(),
  receivedAt: instantSchema,
  status: inboxMessageStatusSchema,
  actions: z.array(inboxActionSchema),
});

export type InboxMessage = z.infer<typeof inboxMessageSchema>;

/** Query of GET /inbox/messages: the page after the message with this id, or the newest page without. */
export const inboxMessagesQuerySchema = z.object({ after: z.uuid().optional() });

export type InboxMessagesQuery = z.infer<typeof inboxMessagesQuerySchema>;

/** Response of GET /inbox/messages: a page, newest first, and the id to ask for the next page with, or null. */
export const inboxMessagesResponseSchema = z.object({
  messages: z.array(inboxMessageSchema),
  next: z.uuid().nullable(),
});
