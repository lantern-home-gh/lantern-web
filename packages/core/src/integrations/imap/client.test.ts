// client.test.ts: the IMAP client's pure parts: imapflow's options for each kind of security, and its failures mapped
// to Lantern's codes, with errors shaped as imapflow and Node raise them.

import { describe, expect, it } from "vitest";
import { imapErrorCode, imapOptions, type MailboxSettings } from "./client";

const MAILBOX: MailboxSettings = {
  host: "imap.example.com",
  port: 993,
  security: "tls",
  username: "family@example.com",
  password: "app-password",
  folder: "INBOX",
};

/**
 * An error as imapflow and Node shape them: a message and a code.
 *
 * @param code - The code.
 * @param message - The message.
 * @returns The error.
 */
function failure(code: string, message = "failed"): Error {
  return Object.assign(new Error(message), { code });
}

describe("imapOptions", () => {
  it("EML-1: uses TLS from the start for tls", () => {
    expect(imapOptions(MAILBOX)).toMatchObject({ secure: true, doSTARTTLS: undefined });
  });

  // Unset, imapflow would go on in the clear when the offer of STARTTLS is missing, which an attacker can strip.
  it("EML-1: requires STARTTLS for starttls, so the password never goes in the clear", () => {
    expect(imapOptions({ ...MAILBOX, port: 143, security: "starttls" })).toMatchObject({
      secure: false,
      doSTARTTLS: true,
    });
  });

  it("EML-1: never upgrades for none, a server on the LAN", () => {
    expect(imapOptions({ ...MAILBOX, port: 143, security: "none" })).toMatchObject({
      secure: false,
      doSTARTTLS: false,
    });
  });

  it("EML-1: logs in with the login and password, logs nothing, and never idles on its own", () => {
    expect(imapOptions(MAILBOX)).toMatchObject({
      host: "imap.example.com",
      port: 993,
      auth: { user: "family@example.com", pass: "app-password" },
      logger: false,
      disableAutoIdle: true,
    });
  });
});

describe("imapErrorCode", () => {
  it("EML-1: a refused login is inbox_unauthorized", () => {
    const refused = Object.assign(new Error("Authentication failed"), {
      authenticationFailed: true,
    });
    expect(imapErrorCode(refused)).toBe("inbox_unauthorized");
  });

  it("EML-1: a server that can't be reached or stops answering is inbox_unreachable", () => {
    for (const code of [
      "ENOTFOUND",
      "ECONNREFUSED",
      "ETIMEDOUT",
      "CONNECT_TIMEOUT",
      "GREETING_TIMEOUT",
    ]) {
      expect(imapErrorCode(failure(code))).toBe("inbox_unreachable");
    }
  });

  it("EML-1: a certificate or TLS failure is inbox_tls_failed", () => {
    for (const code of [
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "CERT_HAS_EXPIRED",
      "ERR_TLS_CERT_ALTNAME_INVALID",
      "ERR_SSL_WRONG_VERSION_NUMBER",
      "UPGRADE_TIMEOUT",
    ]) {
      expect(imapErrorCode(failure(code))).toBe("inbox_tls_failed");
    }
    // Required STARTTLS that the server doesn't offer has no code of its own, only its message.
    expect(imapErrorCode(new Error("Server does not support STARTTLS"))).toBe("inbox_tls_failed");
  });

  it("EML-1: a folder that won't open is inbox_no_folder, unless the connection dropped meanwhile", () => {
    const refused = Object.assign(new Error("Command failed"), { responseStatus: "NO" });
    expect(imapErrorCode(refused, "folder")).toBe("inbox_no_folder");
    expect(imapErrorCode(failure("NotFound"), "folder")).toBe("inbox_no_folder");
    expect(imapErrorCode(failure("EConnectionClosed"), "folder")).toBe("inbox_unreachable");
  });

  it("EML-1: anything else is inbox_bad_response", () => {
    expect(imapErrorCode(failure("ParserError3"))).toBe("inbox_bad_response");
    expect(imapErrorCode("not an error")).toBe("inbox_bad_response");
  });
});
