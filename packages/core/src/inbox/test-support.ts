// test-support.ts: the test stack's mailbox for the inbox's integration tests: GreenMail (docker-compose.test.yml),
// found through the TEST_IMAP_* variables the stack sets, with a folder of its own per test and a link that can drop.

import { randomUUID } from "node:crypto";
import net from "node:net";
import { ImapFlow } from "imapflow";
import type { MailboxSettings } from "../integrations/imap/client";

/** The test mailbox's IMAP server and its one user's login. */
export interface TestMailbox {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
}

/**
 * The test stack's mailbox, read from the environment.
 *
 * @returns Its server's host and port, and the login and password of its user.
 * @throws Error naming the variables when they aren't set, as outside the test stack.
 */
export function testMailbox(): TestMailbox {
  const {
    TEST_IMAP_HOST: host,
    TEST_IMAP_PORT: port,
    TEST_IMAP_USER: user,
    TEST_IMAP_PASSWORD: password,
  } = process.env;
  if (host === undefined || port === undefined || user === undefined || password === undefined) {
    throw new Error(
      "The inbox's integration tests need TEST_IMAP_HOST, TEST_IMAP_PORT, TEST_IMAP_USER, and TEST_IMAP_PASSWORD: " +
        "run them in the test stack (docs/workspace.md)",
    );
  }
  return { host, port: Number(port), user, password };
}

/**
 * Runs something on a connection of the test's own to the test mailbox, as a mail server delivering would.
 *
 * Network calls: an IMAP session to the test mailbox, logged out after.
 *
 * @param use - What to do on the connection.
 * @returns What `use` returned.
 */
async function withTestClient<T>(use: (client: ImapFlow) => Promise<T>): Promise<T> {
  const { host, port, user, password } = testMailbox();
  const client = new ImapFlow({
    host,
    port,
    secure: false,
    auth: { user, pass: password },
    logger: false,
  });
  client.on("error", () => undefined);
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.logout().catch(() => undefined);
  }
}

/**
 * Makes a new, empty folder in the test mailbox, so tests running at once never see each other's messages.
 *
 * Network calls: an IMAP CREATE on the test mailbox.
 *
 * @returns The folder's name.
 */
export async function createTestFolder(): Promise<string> {
  const folder = `Test-${randomUUID()}`;
  await withTestClient((client) => client.mailboxCreate(folder));
  return folder;
}

/**
 * Puts a message in a folder of the test mailbox (IMAP APPEND), as delivery would.
 *
 * Network calls: an IMAP APPEND on the test mailbox.
 *
 * @param folder - The folder.
 * @param source - The message as it would arrive.
 */
export async function deliverTestMessage(folder: string, source: Buffer): Promise<void> {
  await withTestClient((client) => client.append(folder, source));
}

/** A link in front of the test mailbox that can be cut, as a network or a server dropping its connections would. */
export interface DroppingLink {
  /** The settings that reach the test mailbox's folder through the link. */
  readonly settings: MailboxSettings;
  /** Cuts every connection through the link now; new ones still go through. */
  readonly drop: () => void;
  /** Cuts everything and stops listening. */
  readonly close: () => Promise<void>;
}

/**
 * Opens a link on 127.0.0.1 that relays every connection to the test mailbox, so a test can drop them.
 *
 * Network calls: listens on a free local port, and connects to the test mailbox once for each connection made to it.
 *
 * @param folder - The folder the settings name.
 * @returns The link.
 */
export async function openDroppingLink(folder: string): Promise<DroppingLink> {
  const mailbox = testMailbox();
  const sockets = new Set<net.Socket>();
  const track = (socket: net.Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);
  };
  const server = net.createServer((incoming) => {
    const outgoing = net.connect({ host: mailbox.host, port: mailbox.port });
    track(incoming);
    track(outgoing);
    incoming.pipe(outgoing).pipe(incoming);
    incoming.on("close", () => outgoing.destroy());
    outgoing.on("close", () => incoming.destroy());
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as net.AddressInfo;
  const drop = () => {
    for (const socket of sockets) socket.destroy();
  };
  return {
    settings: {
      host: "127.0.0.1",
      port,
      security: "none",
      username: mailbox.user,
      password: mailbox.password,
      folder,
    },
    drop,
    close: () =>
      new Promise<void>((resolve) => {
        drop();
        server.close(() => {
          resolve();
        });
      }),
  };
}
