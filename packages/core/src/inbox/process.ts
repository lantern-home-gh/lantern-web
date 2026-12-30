// process.ts: what happens to a message the inbox's watcher reads: parsed, checked against the allowlist, its
// calendar parts found, and recorded in the processing log with what was done.

// Lantern never replies to a message (EML-2), and reads nothing more of one from a sender not on the allowlist, or of
// one whose mail provider couldn't confirm its From (authentication.ts), since anyone can write a member's address
// there. Each Message-ID is acted on once, so a message read twice (a folder rebuilt, a copy delivered again) changes
// nothing.

import { nowInstant, Temporal, type InboxAction, type InboxMessageStatus } from "@app/shared";
import { simpleParser, type ParsedMail } from "mailparser";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { Prisma } from "../generated/prisma/client";
import { createEmailImport, queueAiImport, type RunAiImportJob } from "../ai/imports";
import { senderVerdict } from "./authentication";
import { applyInvite } from "./invites";

/** The largest message read; a bigger one is logged as failed without being parsed. */
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024;

/** Where a message came from in the mailbox, for one without a Message-ID. */
export interface MessageSource {
  readonly uidValidity: bigint;
  readonly uid: bigint;
}

/**
 * Applies a message's calendar part, inside the transaction that logs the message: `applyInvite` unless a test passes
 * another.
 *
 * @param tx - The transaction.
 * @param calendar - The part's text: an iCalendar object with an iTIP method.
 * @returns What was done.
 */
export type ApplyCalendar = (tx: Tx, calendar: string) => Promise<InboxAction[]>;

/** What processing depends on; tests replace them. */
export interface ProcessDependencies {
  /** Applies a calendar part; `applyInvite` by default. */
  readonly applyCalendar?: ApplyCalendar;
  /** Hands an email's import to the worker once it's saved; pg-boss by default. */
  readonly queueImport?: (job: RunAiImportJob) => Promise<void>;
}

/** Why an ignored message was ignored, for the person reading the log. */
const NOT_ALLOWED = "Not an allowed sender.";
const NOT_VERIFIED =
  "Its mail provider couldn't confirm it came from this address, so it may be forged.";

/** A message as the log records it. */
interface Logged {
  readonly messageId: string;
  readonly from: string;
  readonly subject: string;
  readonly receivedAt: Temporal.Instant;
}

/**
 * Text as PostgreSQL can store it: it refuses a NUL character, which an encoded word in a header can hold.
 *
 * @param text - What the message gave.
 * @returns The text without NULs.
 */
function storable(text: string): string {
  return text.replaceAll("\u0000", "");
}

/**
 * The addresses allowed to send to the inbox (EML-2): the logins of active members, and the mailbox's extra senders,
 * lowercase.
 *
 * @param db - The database client, or a transaction.
 * @returns The addresses.
 */
export async function allowedSenders(db: Db | Tx): Promise<Set<string>> {
  const [members, mailbox] = await Promise.all([
    db.member.findMany({
      where: { active: true, user: { isNot: null } },
      select: { user: { select: { email: true } } },
    }),
    db.inboxMailbox.findUnique({ where: { singleton: true }, select: { extraSenders: true } }),
  ]);
  const logins = members.flatMap(({ user }) => (user === null ? [] : [user.email]));
  return new Set([...logins, ...(mailbox?.extraSenders ?? [])].map((email) => email.toLowerCase()));
}

/**
 * A message's calendar parts as text: `text/calendar` (an invite in the body) and `application/ics` (one attached).
 * Google sends the same invite as both, so a part repeated word for word is read once.
 *
 * @param mail - The parsed message.
 * @returns Each distinct part's text, decoded as UTF-8, which iCalendar's default is (RFC 5545, 3.1.4).
 */
function calendarParts(mail: ParsedMail): string[] {
  const parts = mail.attachments
    .filter(({ contentType }) =>
      ["text/calendar", "application/ics"].includes(contentType.toLowerCase()),
    )
    // Trimmed: the line break before a MIME boundary belongs to the boundary, so a 7-bit part loses its last one,
    // and its base64 copy keeps it.
    .map(({ content }) => (Buffer.isBuffer(content) ? content.toString("utf8").trim() : ""))
    .filter((text) => text !== "");
  return [...new Set(parts)];
}

/**
 * Records a message in the log, unless one with its Message-ID is there already.
 *
 * Side effects: inserts an `inbox_message` row and publishes an `inbox` notice.
 *
 * @param tx - The transaction.
 * @param message - The message.
 * @param status - What became of it.
 * @param actions - What was done.
 * @returns The row's id, or null for a repeat.
 */
async function record(
  tx: Tx,
  message: Logged,
  status: InboxMessageStatus,
  actions: InboxAction[],
): Promise<string | null> {
  const row = await tx.inboxMessage.create({
    data: {
      messageId: message.messageId,
      fromAddress: message.from.slice(0, 320),
      subject: message.subject.slice(0, 998),
      receivedAt: fromInstant(message.receivedAt),
      status,
      actions,
    },
    select: { id: true },
  });
  await publishChange(tx, ["inbox"], [row.id]);
  return row.id;
}

/**
 * Processes one message from the mailbox (EML-2, EML-3):
 * - a repeat of a Message-ID already logged changes nothing;
 * - a sender not on the allowlist, or one the mailbox's provider found forged or couldn't confirm (`senderVerdict`), is
 *   logged as `ignored` with why, and nothing more is read;
 * - an allowed message's calendar parts are applied, and it is logged as `invite`, or as `logged` when none was an
 *   invite Lantern acts on (a REPLY, say);
 * - anything else becomes an `email` AI import, queued, while AI is on, and is logged as `queued`; with AI off, it is
 *   logged as `logged`;
 * - a message too big or unreadable, or one whose invite fails, is logged as `failed` with why, by its place in the
 *   mailbox alone when its own headers can't be stored.
 *
 * Side effects: an `inbox_message` row and an `inbox` notice, and what applying the calendar parts writes or the
 * `ai_import` row, in one transaction, so an invite applied or an import made is always logged; then the import's
 * `run-ai-import` job.
 *
 * @param db - The database client.
 * @param raw - The message as read from the mailbox (RFC 5322).
 * @param source - Its folder's UIDVALIDITY and its UID, which name a message without a Message-ID.
 * @param deps - The calendar part's handler and the import's queue.
 * @returns The log row's id, or null for a repeat.
 */
export async function processMessage(
  db: Db,
  raw: Buffer,
  source: MessageSource,
  deps: ProcessDependencies = {},
): Promise<string | null> {
  const fallbackId = fallbackIdOf(source);
  const read: Logged = { messageId: fallbackId, from: "", subject: "", receivedAt: nowInstant() };
  if (raw.length > MAX_MESSAGE_BYTES) return logOversizedMessage(db, source);
  let mail: ParsedMail;
  try {
    // Only what the log, the invites, and AI import need: no HTML rewritten, no links found, no text turned into HTML;
    // an HTML-only message's text is still made from its HTML, for AI import to read.
    mail = await simpleParser(raw, {
      keepCidLinks: true,
      skipImageLinks: true,
      skipTextLinks: true,
      skipTextToHtml: true,
    });
  } catch {
    return logFailure(db, read, "Lantern couldn't read the message.");
  }
  const date = mail.date?.getTime();
  const headerId = storable(mail.messageId ?? "").trim();
  const senders = mail.from?.value ?? [];
  const message: Logged = {
    messageId: headerId === "" ? fallbackId : headerId.slice(0, 998),
    from: storable(senders[0]?.address ?? "").toLowerCase(),
    subject: storable(mail.subject ?? ""),
    receivedAt:
      date === undefined || Number.isNaN(date)
        ? read.receivedAt
        : Temporal.Instant.fromEpochMilliseconds(date),
  };
  // The provider's verdict on the From, from the topmost Authentication-Results only (authentication.ts).
  const verdict = senderVerdict(
    mail.headerLines
      .filter(({ key }) => key === "authentication-results")
      .map(({ line }) => line.slice(line.indexOf(":") + 1)),
    message.from,
  );
  // An import the message became, queued once the log's transaction commits, so the worker finds it.
  const made: { importId: string | null } = { importId: null };
  let logged: string | null;
  try {
    logged = await db.$transaction(async (tx) => {
      if (
        (await tx.inboxMessage.findUnique({ where: { messageId: message.messageId } })) !== null
      ) {
        return null;
      }
      // A From with several addresses is matched by none of them: a member's could ride beside a stranger's, and DMARC
      // won't judge such a message.
      if (senders.length !== 1 || !(await allowedSenders(tx)).has(message.from)) {
        return record(tx, message, "ignored", [{ kind: "error", message: NOT_ALLOWED }]);
      }
      if (verdict === "unverified") {
        return record(tx, message, "ignored", [{ kind: "error", message: NOT_VERIFIED }]);
      }
      const calendars = calendarParts(mail);
      if (calendars.length === 0) {
        // With AI on, a message without an invite is read for what it holds (EML-3, AI-2); with AI off, only logged.
        if ((await tx.aiProvider.findUnique({ where: { singleton: true } })) === null) {
          return record(tx, message, "logged", []);
        }
        const text = [`Subject: ${message.subject}`, "", storable(mail.text ?? "")]
          .join("\n")
          .trim();
        made.importId = await createEmailImport(tx, text);
        return record(tx, message, "queued", [{ kind: "ai_import", importId: made.importId }]);
      }
      const apply = deps.applyCalendar ?? applyInvite;
      const actions: InboxAction[] = [];
      for (const calendar of calendars) actions.push(...(await apply(tx, calendar)));
      // Logged only when no part was an invite: a REPLY or COUNTER, say, which Lantern doesn't act on.
      const invited = actions.some((action) => action.kind === "invite");
      return record(tx, message, invited ? "invite" : "logged", actions);
    });
  } catch {
    // Everything it wrote rolled back. A repeat logged meanwhile by a second read makes logFailure's insert a
    // duplicate, which it takes as a repeat.
    const reason = "Lantern couldn't apply the message's invite.";
    // SECURITY: anyone can write to the inbox, and what a message says of itself can be something PostgreSQL refuses
    // (a date in the year 0, a Message-ID too long for its index). Logged then with only its place in the mailbox:
    // left to throw, the watcher would never get past it, and no later message would be read (#2121). With the
    // database down this throws too, so the message is read again once it's back.
    return logFailure(db, message, reason).catch(() => logFailure(db, read, reason));
  }
  if (made.importId !== null) {
    await (deps.queueImport ?? queueAiImport)({ importId: made.importId });
  }
  return logged;
}

/**
 * The name of a message without a Message-ID, from where it is in the mailbox.
 *
 * @param source - Its folder's UIDVALIDITY and its UID.
 * @returns A Message-ID of Lantern's own.
 */
function fallbackIdOf(source: MessageSource): string {
  return `<${String(source.uidValidity)}.${String(source.uid)}@inbox.lantern>`;
}

/**
 * Logs a message over 25 MB as failed, unread: the watcher learns its size before downloading it, so it never does.
 *
 * Side effects: an `inbox_message` row, unless one already names it.
 *
 * @param db - The database client.
 * @param source - Where it is in the mailbox, which names it in the log.
 * @returns The log row's id, or null for a repeat.
 */
export async function logOversizedMessage(db: Db, source: MessageSource): Promise<string | null> {
  return logFailure(
    db,
    { messageId: fallbackIdOf(source), from: "", subject: "", receivedAt: nowInstant() },
    "The message is over 25 MB, so Lantern didn't read it.",
  );
}

/**
 * Logs a message as failed, in a transaction of its own, after what it was doing rolled back.
 *
 * @param db - The database client.
 * @param message - The message, as far as it was read.
 * @param reason - Why, for the person reading the log.
 * @returns The log row's id, or null when the message was logged meanwhile.
 */
async function logFailure(db: Db, message: Logged, reason: string): Promise<string | null> {
  try {
    return await db.$transaction((tx) =>
      record(tx, message, "failed", [{ kind: "error", message: reason }]),
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return null;
    }
    throw error;
  }
}
