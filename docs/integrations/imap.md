# IMAP

The household's inbox (EML) is one mailbox on any IMAP server. Lantern reads it and never sends mail (EML-2). Only an admin connects it, so on a self-hosted install its address is trusted, as Immich's is (SPEC Section 10): it may be on the LAN, and it isn't held to the SSRF guard. On a hosted instance (`APP_PLAN` set) the address is resolved and refused before connecting when it's private, unless `APP_ALLOW_PRIVATE_FETCH` lists it, and the connection goes to the address checked with the name as the TLS servername (`imapConnectOptions`, `docs/decisions/1763-hosted-imap-guarded.md`).

Verified on 2026-10-24 against RFC 9051 (IMAP4rev2), RFC 3501 (IMAP4rev1), and RFC 2177 (IDLE) at rfc-editor.org, and against imapflow 2.5.2's type declarations and README.

## The client

Lantern uses `imapflow` (`packages/core/src/integrations/imap/client.ts`):
- **Why imapflow:** SPEC Section 4 names it. It handles IMAP4rev1 and rev2, IDLE, and the extensions a server offers, it's promise-based, and its ES module build runs on Bun.
- **Version:** 2.5.2, the newest published over a week ago (`bunfig.toml`'s minimum release age).
- **Logging:** its own logger is off (`logger: false`), so a session's commands never reach Lantern's logs.

The options Lantern sets:

|Option|Value|Why|
|---|---|---|
|`host`, `port`|As the admin enters them: 993 for TLS, 143 for STARTTLS or none, by default||
|`secure`|`true` for TLS (implicit, usually port 993)|The connection is encrypted from the start|
|`doSTARTTLS`|`true` for STARTTLS, `false` for none|With `true`, connecting fails if the server doesn't offer STARTTLS, so the password never crosses the wire in the clear. Unset, imapflow would continue in cleartext with only a warning, and an attacker on the path can strip the offer (imapflow's own note)|
|`auth`|`{ user, pass }`|An app password; imapflow picks LOGIN or AUTHENTICATE PLAIN|
|`connectionTimeout`|15 s|DNS, TCP, and TLS together; imapflow's default is 90 s, too long for Settings' Test and save|
|`greetingTimeout`|10 s|Its default is 16 s|
|`socketTimeout`|31 minutes for the watcher's session (`SESSION_SOCKET_TIMEOUT_MS`); the default 5 minutes for the check|After this long with nothing heard, imapflow ends an IDLE with a NOOP to probe the server, and with auto-IDLE off nothing idles again, so the next quiet spell closes the connection. At the default, a server that sends nothing while idling dropped every few minutes (#1364), so the session's is longer than its 29-minute IDLE. The check keeps the default, so a hung Test and save ends sooner|
|`disableAutoIdle`|`true` for the check|Test and save only logs in and opens the folder|
|`logger`|`false`|No session details in the logs|

**None, without TLS,** is offered for a server on the LAN, as SPEC Section 10 allows for an admin's own service. The test stack's GreenMail uses it too. Settings says the password then travels unencrypted.

## Testing a connection (Test and save)

`checkMailbox` (#848) does what Settings' test and the watcher need, and nothing more:
1. Connect and log in.
2. Open the folder read only (EXAMINE), so nothing is marked as read.
3. Read its UIDVALIDITY and UIDNEXT, and whether the server offers IDLE (`capabilities`).
4. Log out.

The UIDs it reads let the first watch start from the newest message, so connecting a mailbox doesn't import its history (#830).

## UIDs and UIDVALIDITY (RFC 9051, 2.3.1.1)

- **UIDs only grow:** each new message in a folder gets a UID higher than any before it. So "past the last UID processed" finds exactly the new messages, in the order they arrived.
- **UIDVALIDITY:** a changed value means the UIDs no longer name the same messages; the folder was rebuilt or replaced. Lantern then starts again from the newest message rather than reading the folder again.
- **Storage:** both are 32-bit unsigned numbers, so they're stored as `bigint`, above Postgres's signed `integer`.

## IDLE (RFC 2177)

- **What it does:** with IDLE, the server tells a selected folder's client about new messages as they arrive (an untagged EXISTS; imapflow's `exists` event).
- **Re-issuing:** a server may drop an idle connection after 30 minutes, so clients re-issue IDLE before then.
- **Lantern's session (#879)** idles by hand, with imapflow's auto-IDLE off (`disableAutoIdle`), in `openMailbox` (`packages/core/src/integrations/imap/session.ts`):
  - `idle()` lasts until the next command;
  - a wait ends on an `exists` event or after its time (29 minutes for the watcher, #830);
  - an IDLE that ends on its own while the wait goes on, as imapflow's probe of a quiet socket ends one, is entered again, unless it lasted under a minute (refused or failed), so a server that won't idle isn't asked over and over (#1364);
  - the check that follows starts with a NOOP, which ends the IDLE and has the server report what arrived.
- **Without IDLE:** the watcher checks every 2 minutes, as EML-1 asks.
- **Fetching:** imapflow allows no other command while a `fetch` is being read. So a check lists the new messages' UIDs and sizes with `fetchAll` (`<last UID + 1>:*`, filtered again, since `*` always includes the newest message), then downloads each with `fetchOne`. A message over 25 MB is never downloaded.

## Errors

imapflow rejects with an `AuthenticationFailure` (`authenticationFailed: true`) for a refused login. Its other errors have a `code`: one of `ImapFlowErrorCode`, or Node's own for the socket, DNS, and TLS layers. Lantern maps them to `INBOX_ERROR_CODES` (`@app/shared`):

|Code|From|
|---|---|
|`inbox_unauthorized`|`AuthenticationFailure`|
|`inbox_unreachable`|`ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `ECONNRESET`, `EHOSTUNREACH`, `ENETUNREACH`, `ETIMEDOUT`, `CONNECT_TIMEOUT`, `GREETING_TIMEOUT`, `NoConnection`, `EConnectionClosed`|
|`inbox_tls_failed`|Node's TLS and certificate codes (`ERR_TLS_*`, `ERR_SSL_*`, `CERT_*`, `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`), `UPGRADE_TIMEOUT`, `ClosedAfterConnectTLS`, and a STARTTLS the server doesn't offer|
|`inbox_no_folder`|A refused EXAMINE of the folder (`NotFound`, or a NO to the command)|
|`inbox_bad_response`|Anything else|

## Tests

- **Error mapping:** `client.test.ts` checks it with errors shaped as imapflow's.
- **The connection (#827):** its tests replace `checkMailbox` with a fake, and its route tests reach a closed local port for the real client's failure path.
- **The watcher (#830):** `watcher.int.test.ts` runs it against a fake session (`MailSession`): the order of UIDs, a changed UIDVALIDITY, a message too large, mail arriving while idle, polling, failures and recovery, and reconnecting on new settings.
- **A real server (#878):** the test stack's GreenMail (`docker-compose.test.yml`). `integrations/imap/session.int.test.ts` runs the real session against it: listing and downloading past a UID, a wait ended by mail arriving during IDLE, by its time, or by its signal, a dropped connection, a wrong password, and a missing folder. `inbox/watcher-greenmail.int.test.ts` runs the watcher on it: a message delivered while it idles is read within seconds, and a dropped connection recovers. Each test makes a folder of its own (`createTestFolder`), delivers with APPEND (`deliverTestMessage`), and reaches GreenMail through a local relay that can cut its connections (`openDroppingLink`, all in `inbox/test-support.ts`).

## Who sent a message (RFC 8601)

The allowlist matches the From address, which a sender writes themselves. So `processMessage` (`packages/core/src/inbox/process.ts`) also reads the topmost `Authentication-Results` header, the one the mailbox's own provider prepends when mail arrives; any below it came with the message and could be forged. `senderVerdict` (`inbox/authentication.ts`, #1364) takes from it:
- `dmarc=pass` for the From's domain: verified;
- `dmarc=fail`: unverified;
- otherwise a `dkim=pass` whose `header.d` (or `header.i`), or an `spf=pass` whose `smtp.mailfrom`, is the From's domain or one under it (DMARC's relaxed alignment, without the Public Suffix List): verified; anything else unverified;
- no `Authentication-Results` at all (a server on the LAN, say): unchecked, and the allowlist alone decides.

An unverified message is logged as ignored, with why, and nothing more of it is read. A From with several addresses is ignored too, since DMARC won't judge one. Gmail, iCloud Mail, and Fastmail all add the header.
