// guard.test.ts: the inbox's IMAP address on a hosted instance is checked before anything connects, and on a
// self-hosted install still reaches the admin's LAN mail server.

// Guards #1763: imapflow opens its own socket, which the HTTP guard (#1759) can't see, so a hosted household's admin
// could otherwise point the inbox at the shared database or another household's container.

import net, { type AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { checkMailbox, imapConnectOptions, type MailboxSettings } from "./client";

const MAILBOX: MailboxSettings = {
  host: "imap.example.com",
  port: 993,
  security: "tls",
  username: "family@example.com",
  password: "app-password",
  folder: "INBOX",
};

/** A public address, outside every blocked range; never connected to, since these tests only build options. */
const PUBLIC = "93.184.215.14";

let server: net.Server;
let port = 0;
let connections = 0;

beforeAll(async () => {
  // Not an IMAP server: each connection is counted and closed at once, which is all a test needs to see.
  server = net.createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
});

afterEach(() => {
  delete process.env.APP_PLAN;
  delete process.env.APP_ALLOW_PRIVATE_FETCH;
  connections = 0;
});

/**
 * The code a failed call threw.
 *
 * @param call - The call.
 * @returns Its error's code, or undefined when it succeeded.
 */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown as { code?: string },
  );
  return error?.code;
}

/**
 * A lookup that answers the addresses given, for any name.
 *
 * @param addresses - What the name resolves to.
 * @returns The lookup.
 */
function resolvesTo(...addresses: string[]) {
  return () => Promise.resolve(addresses.map((address) => ({ address })));
}

describe("imapConnectOptions on a hosted instance", () => {
  it.each([
    ["loopback", "127.0.0.1"],
    ["private", "10.0.0.5"],
    ["private", "192.168.1.20"],
    ["link-local (cloud metadata)", "169.254.169.254"],
    ["IPv6 loopback", "[::1]"],
  ])("refuses a %s address entered as %s", async (_kind, host) => {
    expect(await codeOf(imapConnectOptions({ ...MAILBOX, host }, { plan: "free" }))).toBe(
      "inbox_unreachable",
    );
  });

  it("refuses a name that resolves to a private address, or to any private one among several", async () => {
    expect(
      await codeOf(imapConnectOptions(MAILBOX, { plan: "full", lookup: resolvesTo("10.1.2.3") })),
    ).toBe("inbox_unreachable");
    expect(
      await codeOf(
        imapConnectOptions(MAILBOX, { plan: "full", lookup: resolvesTo(PUBLIC, "172.16.0.9") }),
      ),
    ).toBe("inbox_unreachable");
  });

  it("refuses a name that doesn't resolve", async () => {
    const failing = () => Promise.reject(new Error("ENOTFOUND"));
    expect(await codeOf(imapConnectOptions(MAILBOX, { plan: "free", lookup: failing }))).toBe(
      "inbox_unreachable",
    );
  });

  // The connection goes to the address checked, so a later answer (DNS rebinding) can't send it elsewhere; the name
  // stays the TLS servername, so the certificate is still checked against it.
  it("connects to the address it checked, keeping the name as the TLS servername", async () => {
    const options = await imapConnectOptions(MAILBOX, {
      plan: "free",
      lookup: resolvesTo(PUBLIC),
    });
    expect(options).toMatchObject({ host: PUBLIC, servername: "imap.example.com", port: 993 });
    const literal = await imapConnectOptions({ ...MAILBOX, host: PUBLIC }, { plan: "free" });
    expect(literal.host).toBe(PUBLIC);
    expect(literal.servername).toBeUndefined();
  });

  it("leaves a host APP_ALLOW_PRIVATE_FETCH lists as entered", async () => {
    const options = await imapConnectOptions(
      { ...MAILBOX, host: "Mail.Home.Lan" },
      { plan: "free", allow: "mail.home.lan", lookup: resolvesTo("192.168.1.5") },
    );
    expect(options.host).toBe("Mail.Home.Lan");
  });
});

describe("imapConnectOptions on a self-hosted install", () => {
  it("connects to the host as entered, without looking it up", async () => {
    const lookup = () => Promise.reject(new Error("looked up"));
    const options = await imapConnectOptions({ ...MAILBOX, host: "192.168.1.5" }, { lookup });
    expect(options.host).toBe("192.168.1.5");
    expect(options.servername).toBeUndefined();
  });
});

describe("checkMailbox", () => {
  it("on a hosted instance, refuses a loopback server or a name resolving to one before connecting", async () => {
    process.env.APP_PLAN = "free";
    for (const host of ["127.0.0.1", "localhost"]) {
      expect(await codeOf(checkMailbox({ ...MAILBOX, host, port, security: "none" })), host).toBe(
        "inbox_unreachable",
      );
    }
    expect(connections).toBe(0);
  });

  // The admin owns the network there, and the mail server usually lives on it (SPEC Section 10).
  it("on a self-hosted install, still reaches the admin's LAN server", async () => {
    await codeOf(checkMailbox({ ...MAILBOX, host: "127.0.0.1", port, security: "none" }));
    expect(connections).toBe(1);
  });
});
