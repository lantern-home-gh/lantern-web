// account.int.test.ts: accounts are created with a stored password hash and read back; duplicates, blank names, and
// short passwords are refused.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { createAccount, getAccountUser } from "./account";
import { createAuth } from "./auth";

const db = getDb();
const auth = createAuth(db, {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
});

afterAll(async () => {
  await db.$disconnect();
});

describe("accounts", () => {
  it("creates a user with a credential account holding a hash, not the password", async () => {
    const user = await createAccount(
      { email: " Eve@Example.com ", name: " Eve ", password: "long enough" },
      auth,
    );

    expect(user).toEqual({
      id: expect.any(String) as string,
      email: "eve@example.com",
      name: "Eve",
    });
    const account = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(account.providerId).toBe("credential");
    expect(account.password).not.toBeNull();
    expect(account.password).not.toContain("long enough");
    expect(await getAccountUser(db, user.id)).toEqual(user);
  });

  it("refuses a second account with the same email, whatever the case", async () => {
    await createAccount({ email: "fay@example.com", name: "Fay", password: "long enough" }, auth);

    await expect(
      createAccount({ email: "FAY@example.com", name: "Fay again", password: "long enough" }, auth),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await db.user.count({ where: { email: "fay@example.com" } })).toBe(1);
  });

  it("refuses a blank name, a password outside Better Auth's bounds, and a common one", async () => {
    await expect(
      createAccount({ email: "gil@example.com", name: "  ", password: "long enough" }, auth),
    ).rejects.toBeInstanceOf(ValidationFailedError);
    await expect(
      createAccount({ email: "gil@example.com", name: "Gil", password: "short" }, auth),
    ).rejects.toBeInstanceOf(ValidationFailedError);
    await expect(
      createAccount({ email: "gil@example.com", name: "Gil", password: "x".repeat(129) }, auth),
    ).rejects.toBeInstanceOf(ValidationFailedError);
    // ASVS 6.2.4: one of the most common passwords, as setup and an admin's new login both create accounts here.
    await expect(
      createAccount({ email: "gil@example.com", name: "Gil", password: "Superman" }, auth),
    ).rejects.toMatchObject({ code: "common_password" });
    expect(await db.user.count({ where: { email: "gil@example.com" } })).toBe(0);
  });

  it("reports a missing user as not found", async () => {
    await expect(getAccountUser(db, "nobody")).rejects.toBeInstanceOf(NotFoundError);
  });
});
