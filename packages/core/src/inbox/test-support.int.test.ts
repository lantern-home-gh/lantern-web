// test-support.int.test.ts: the test stack's mailbox is there for the inbox's integration tests: GreenMail greets a
// connection as an IMAP server, lets its user log in, and refuses a wrong password.

import net from "node:net";
import { describe, expect, it } from "vitest";
import { testMailbox, type TestMailbox } from "./test-support";

/** What the server said: its greeting, then its tagged reply to LOGIN. */
interface Exchange {
  readonly greeting: string;
  readonly reply: string;
}

// Speaks just enough IMAP over a plain connection to log in (RFC 9051, 6.2.3), so this test checks the server without
// the client the inbox will use.
function logIn(mailbox: TestMailbox, password: string): Promise<Exchange> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: mailbox.host, port: mailbox.port });
    socket.setTimeout(5000, () => {
      socket.destroy(new Error("The test mailbox stopped answering"));
    });
    socket.once("error", reject);
    let received = "";
    let sent = false;
    socket.on("data", (data: Buffer) => {
      received += data.toString("utf8");
      const lines = received.split("\r\n");
      const greeting = lines[0] ?? "";
      // The greeting is the first whole line; LOGIN goes once it has arrived.
      if (!sent && lines.length > 1) {
        sent = true;
        socket.write(`a1 LOGIN "${mailbox.user}" "${password}"\r\n`);
      }
      const reply = lines.find((line) => line.startsWith("a1 "));
      if (reply !== undefined) {
        socket.end();
        resolve({ greeting, reply });
      }
    });
  });
}

describe("the test stack's mailbox", () => {
  it("EML-1: greets a connection as an IMAP server and lets its user log in", async () => {
    const mailbox = testMailbox();
    const { greeting, reply } = await logIn(mailbox, mailbox.password);
    expect(greeting).toMatch(/^\* OK/);
    expect(reply).toMatch(/^a1 OK/);
  });

  it("EML-1: refuses a wrong password, so the inbox's tests can check a failed login", async () => {
    const mailbox = testMailbox();
    const { reply } = await logIn(mailbox, "not-the-password");
    expect(reply).toMatch(/^a1 NO/);
  });
});
