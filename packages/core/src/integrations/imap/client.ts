// client.ts: the IMAP client for the household's inbox, on imapflow: a check that logs in and reads the folder's UIDs,
// and the mapping from imapflow's failures to Lantern's error codes.

// The server is the one an admin entered: trusted on a self-hosted install (SPEC Section 10), and on a hosted one
// checked before connecting, as serviceFetch checks an HTTP service's (imapConnectOptions). Timeouts of its own either
// way. imapflow's logger stays off, so a session's commands never reach the logs (docs/integrations/imap.md).

import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { InboxErrorCode, InboxSecurity } from "@app/shared";
import { ImapFlow, type ImapFlowOptions } from "imapflow";
import { UnavailableError } from "../../errors";
import { allowedPrivateHosts, isPrivateAddress, servicesGuarded } from "../../net/guarded-fetch";

/** Where the mailbox is and how to log in to it. */
export interface MailboxSettings {
  readonly host: string;
  readonly port: number;
  readonly security: InboxSecurity;
  readonly username: string;
  readonly password: string;
  readonly folder: string;
}

/** What a check found: the folder's UIDs, and whether the server can tell of new mail as it arrives. */
export interface MailboxCheck {
  /** The folder's UIDVALIDITY: while it stays the same, its UIDs name the same messages. */
  readonly uidValidity: bigint;
  /** The UID the next message will get; every message there now has a lower one. */
  readonly uidNext: number;
  /** The server offers IDLE (RFC 2177). */
  readonly idle: boolean;
}

/** Logs in to a mailbox and reads its folder; `checkMailbox`, or a fake in tests. */
export type CheckMailbox = (settings: MailboxSettings) => Promise<MailboxCheck>;

/**
 * imapflow's options for a mailbox: TLS from the start, STARTTLS required (so a stripped offer fails rather than
 * sending the password in the clear), or none; short timeouts for connecting; no logging.
 *
 * @param settings - The mailbox.
 * @returns The options, auto-IDLE off: the caller decides when to idle.
 */
export function imapOptions(settings: MailboxSettings): ImapFlowOptions {
  return {
    host: settings.host,
    port: settings.port,
    secure: settings.security === "tls",
    doSTARTTLS: settings.security === "tls" ? undefined : settings.security === "starttls",
    auth: { user: settings.username, pass: settings.password },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    disableAutoIdle: true,
    logger: false,
  };
}

/** A host's addresses, every one of them; `node:dns`'s lookup, or a fake in tests. */
export type LookupAll = (host: string) => Promise<readonly { readonly address: string }[]>;

/** The environment and the lookup {@link imapConnectOptions} reads, each overridable in tests. */
export interface ImapGuardDeps {
  /** The raw `APP_PLAN`. */
  readonly plan?: string;
  /** The raw `APP_ALLOW_PRIVATE_FETCH`. */
  readonly allow?: string;
  readonly lookup?: LookupAll;
}

/**
 * imapflow's options for a mailbox, its address checked on a hosted instance before anything connects.
 *
 * SECURITY: on a hosted instance (HOST-2) the admin is a customer, and the hosting network holds the shared database
 * and the other households (#1763). imapflow opens its own socket, which the HTTP guard can't see, so the host is
 * resolved here and refused when any of its addresses is private, loopback, link-local, or otherwise blocked
 * (`isPrivateAddress`), unless `APP_ALLOW_PRIVATE_FETCH` lists it. The connection then goes to the address checked, not
 * the name, so a name that resolves elsewhere a moment later (DNS rebinding) can't slip through, with the name entered
 * kept as the TLS servername, which SNI and the certificate's check use, STARTTLS's upgrade too. A self-hosted install
 * connects to the host as entered, as before.
 *
 * @param settings - The mailbox.
 * @param deps - The plan, the allowlist, and the lookup; the environment's and `node:dns`'s by default.
 * @returns The options.
 * @throws UnavailableError `inbox_unreachable` when the host doesn't resolve or is refused; nothing has connected.
 */
export async function imapConnectOptions(
  settings: MailboxSettings,
  deps: ImapGuardDeps = {},
): Promise<ImapFlowOptions> {
  const options = imapOptions(settings);
  if (!servicesGuarded(deps.plan ?? process.env.APP_PLAN)) return options;
  const host = settings.host
    .trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  if (allowedPrivateHosts(deps.allow ?? process.env.APP_ALLOW_PRIVATE_FETCH).includes(host)) {
    return options;
  }
  const refused = () =>
    new UnavailableError("Lantern couldn't reach the mailbox's server.", "inbox_unreachable");
  let addresses: readonly { readonly address: string }[];
  if (isIP(host) !== 0) addresses = [{ address: host }];
  else {
    try {
      addresses = await (deps.lookup ?? ((name) => lookup(name, { all: true })))(host);
    } catch {
      throw refused();
    }
  }
  const [first] = addresses;
  if (first === undefined || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw refused();
  }
  return {
    ...options,
    host: first.address,
    ...(isIP(host) === 0 ? { servername: settings.host.trim() } : {}),
  };
}

// Node's socket and DNS codes for a server that can't be reached, and imapflow's for one that stopped answering.
const UNREACHABLE = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ETIMEDOUT",
  "CONNECT_TIMEOUT",
  "GREETING_TIMEOUT",
  "NoConnection",
  "EConnectionClosed",
]);

// Node's certificate codes, and imapflow's for a TLS handshake or upgrade that failed.
const TLS_FAILED = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UPGRADE_TIMEOUT",
  "ClosedAfterConnectTLS",
]);

/**
 * Lantern's code for an imapflow failure (docs/integrations/imap.md, "Errors").
 *
 * @param error - What imapflow rejected with.
 * @param stage - What was under way: connecting and logging in, or opening the folder, whose refusal means the folder
 *   isn't there.
 * @returns The code.
 */
export function imapErrorCode(
  error: unknown,
  stage: "connect" | "folder" = "connect",
): InboxErrorCode {
  if (typeof error !== "object" || error === null) return "inbox_bad_response";
  const failure = error as { authenticationFailed?: unknown; code?: unknown; message?: unknown };
  if (failure.authenticationFailed === true) return "inbox_unauthorized";
  const code = typeof failure.code === "string" ? failure.code : "";
  if (UNREACHABLE.has(code)) return "inbox_unreachable";
  if (TLS_FAILED.has(code) || /^(ERR_TLS_|ERR_SSL_|CERT_)/.test(code)) return "inbox_tls_failed";
  // imapflow refuses to go on in the clear when STARTTLS is required and the server doesn't offer it; it has no code.
  if (typeof failure.message === "string" && /STARTTLS/i.test(failure.message)) {
    return "inbox_tls_failed";
  }
  if (stage === "folder") return "inbox_no_folder";
  return "inbox_bad_response";
}

/**
 * Tests a mailbox: logs in, opens the folder read only (EXAMINE, so nothing is marked as read), reads its UIDs, and
 * logs out.
 *
 * Network calls: one IMAP session to the server, after its address is checked on a hosted instance.
 *
 * @param settings - The mailbox.
 * @returns The folder's UIDVALIDITY and next UID, and whether the server offers IDLE.
 * @throws UnavailableError with an `INBOX_ERROR_CODES` code when the address is refused (`imapConnectOptions`), or
 *   connecting, logging in, or opening the folder fails.
 */
export async function checkMailbox(settings: MailboxSettings): Promise<MailboxCheck> {
  const client = new ImapFlow(await imapConnectOptions(settings));
  // A failure on an idle socket also comes as an "error" event; without a listener it would crash the process.
  client.on("error", () => undefined);
  try {
    try {
      await client.connect();
    } catch (error) {
      throw new UnavailableError("Lantern couldn't log in to the mailbox.", imapErrorCode(error));
    }
    try {
      const mailbox = await client.mailboxOpen(settings.folder, { readOnly: true });
      return {
        uidValidity: mailbox.uidValidity,
        uidNext: mailbox.uidNext,
        idle: client.capabilities.has("IDLE"),
      };
    } catch (error) {
      throw new UnavailableError(
        `Lantern couldn't open the folder ${settings.folder}.`,
        imapErrorCode(error, "folder"),
      );
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
}
