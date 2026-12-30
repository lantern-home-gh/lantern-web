// members.int.test.ts: members and their roles on a real database, from a set-up household: listing, who may change
// what, the last-admin guard, and sign-outs.

// Listing and ordering; who may create, edit, deactivate, and give logins (admins) and set PINs (admins, adults for
// themselves), and none of what outlasts it from a display unlocked with a PIN; the last-admin guard, including two admins demoting each other at once; a deactivation signs the member
// out; a PIN change clears the lockout; a login reset signs the member out and lets the new password in; audit rows
// carry no secrets.

import { DEFAULT_DISPLAY_PERMISSIONS, setupRequestSchema, type MemberRole } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuth, type Auth } from "../auth/auth";
import { principalFromSession } from "../auth/session";
import { getDb } from "../db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { completeSetup } from "../setup/setup";
import { ensureSetupToken } from "../setup/token";
import {
  createMember,
  deactivateMember,
  listMembers,
  removeMemberLogin,
  setMemberLogin,
  setMemberPin,
  updateMember,
} from "./members";
import { verifyPin } from "./pin";

const db = getDb();
// A trusted proxy range, so each sign-in below can come from its own client address: Better Auth limits sign-in
// attempts per address, and this file signs in more often than one address may in ten seconds.
const env = {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
  APP_TRUST_PROXY: "10.0.0.0/8",
};
let clients = 0;
const auth: Auth = createAuth(db, env);
const PASSWORD = "correct horse battery";

let jo: Principal; // the admin from setup, with a login and a PIN
let sam: Principal; // an adult, no login yet
let kit: Principal; // a child
let joId = "";
let samId = "";
let kitId = "";
const display: Principal = {
  kind: "device",
  deviceId: "d1",
  permissions: DEFAULT_DISPLAY_PERMISSIONS,
};

/**
 * A member principal, as the session resolver would build it.
 *
 * @param memberId - The member.
 * @param role - Their role.
 * @param userId - Their login, or a placeholder for a member without one.
 * @returns The principal.
 */
function asMember(memberId: string, role: MemberRole, userId = `no-login-${memberId}`): Principal {
  return { kind: "user", userId, memberId, role };
}

/**
 * Signs in through Better Auth and returns the session cookie.
 *
 * @param email - The login.
 * @param password - Its password.
 * @returns The cookie header value, or `null` when sign-in was refused.
 */
async function signIn(email: string, password: string): Promise<string | null> {
  const response = await auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": `203.0.113.${String((clients += 1))}, 10.0.0.2`,
      },
      body: JSON.stringify({ email, password }),
    }),
  );
  if (response.status !== 200) return null;
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}

/**
 * The principal a cookie resolves to.
 *
 * @param cookie - A session cookie.
 * @returns The principal, or `null` for a session that no longer exists.
 */
function whoIs(cookie: string): Promise<Principal | null> {
  return principalFromSession(
    new Headers({ cookie }),
    () => auth,
    () => db,
  );
}

beforeAll(async () => {
  const token = (await ensureSetupToken(db, env))?.token ?? "";
  const result = await completeSetup(
    db,
    auth,
    env,
    setupRequestSchema.parse({
      token,
      household: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
      admin: {
        name: "Jo Doe",
        color: "coral",
        email: "jo@example.com",
        password: PASSWORD,
        pin: "2468",
      },
      members: [
        { name: "Sam", color: "mint", role: "adult" },
        { name: "Kit", color: "sky", role: "child", birthday: "2018-02-28" },
      ],
    }),
  );
  joId = result.member.id;
  jo = asMember(joId, "admin", result.user.id);
  const members = await listMembers(db, jo);
  samId = members[1]?.id ?? "";
  kitId = members[2]?.id ?? "";
  sam = asMember(samId, "adult");
  kit = asMember(kitId, "child");
});

afterAll(async () => {
  await db.$disconnect();
});

describe("listMembers", () => {
  it("lists members in display order, with the login's email and whether a PIN is set", async () => {
    const members = await listMembers(db, display);

    expect(members.map((m) => [m.name, m.sortOrder, m.email, m.hasPin])).toEqual([
      ["Jo Doe", 0, "jo@example.com", true],
      ["Sam", 1, null, false],
      ["Kit", 2, null, false],
    ]);
    expect(members[2]?.birthday?.toString()).toBe("2018-02-28");
  });

  it("refuses a login without an active member, and anonymous requests", async () => {
    const unlinked: Principal = { kind: "user", userId: "u-x", memberId: null, role: null };
    await expect(listMembers(db, unlinked)).rejects.toThrow(ForbiddenError);
    await expect(listMembers(db, { kind: "anonymous" })).rejects.toThrow(ForbiddenError);
  });
});

describe("createMember", () => {
  it("MEM-1: only an admin may add a member; a display without a PIN can't either", async () => {
    const input = { name: "Gran", color: "lavender", role: "contributor" } as const;
    for (const principal of [sam, kit, display]) {
      await expect(createMember(db, principal, input)).rejects.toThrow(
        expect.objectContaining({ code: "admin_only" }) as Error,
      );
    }

    const gran = await createMember(db, jo, input);

    expect(gran).toMatchObject({ name: "Gran", role: "contributor", sortOrder: 3, active: true });
    expect(
      await db.auditLog.findFirst({ where: { action: "member.create", entityId: gran.id } }),
    ).toMatchObject({ actor: "user", memberId: joId, diff: { name: "Gran", role: "contributor" } });
  });
});

describe("updateMember", () => {
  it("changes only what differs, and records the changed fields", async () => {
    const before = await db.member.findUniqueOrThrow({ where: { id: kitId } });

    const same = await updateMember(db, jo, kitId, { name: "Kit", color: "sky" });
    const changed = await updateMember(db, jo, kitId, {
      name: "Kit D",
      avatarEmoji: "🐸",
      birthday: null,
    });

    expect(same.name).toBe("Kit");
    expect(changed).toMatchObject({ name: "Kit D", avatarEmoji: "🐸", birthday: null });
    expect(
      (await db.member.findUniqueOrThrow({ where: { id: kitId } })).updatedAt.getTime(),
    ).toBeGreaterThan(before.updatedAt.getTime());
    const audits = await db.auditLog.findMany({
      where: { action: "member.update", entityId: kitId },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.diff).toEqual({ name: "Kit D", avatarEmoji: "🐸", birthday: null });
    await expect(updateMember(db, sam, kitId, { name: "x" })).rejects.toThrow(ForbiddenError);
    await expect(
      updateMember(db, jo, "00000000-0000-7000-8000-000000000000", { name: "x" }),
    ).rejects.toThrow(NotFoundError);
  });

  it("MEM-1: the last admin who can sign in can't be demoted or deactivated", async () => {
    await expect(updateMember(db, jo, joId, { role: "adult" })).rejects.toThrow(
      expect.objectContaining({ code: "last_admin" }) as Error,
    );
    await expect(deactivateMember(db, jo, joId)).rejects.toThrow(
      expect.objectContaining({ code: "last_admin" }) as Error,
    );
    // An admin without a login doesn't count: they can't administer anything.
    await updateMember(db, jo, samId, { role: "admin" });
    await expect(updateMember(db, jo, joId, { role: "adult" })).rejects.toThrow(
      expect.objectContaining({ code: "last_admin" }) as Error,
    );
    await updateMember(db, jo, samId, { role: "adult" });
  });

  it("MEM-1: two admins demoting each other at once leave one admin standing", async () => {
    await updateMember(db, jo, samId, { role: "admin" });
    const samWithLogin = await setMemberLogin(db, auth, jo, samId, {
      email: "sam@example.com",
      password: PASSWORD,
    });
    expect(samWithLogin.email).toBe("sam@example.com");

    const results = await Promise.allSettled([
      updateMember(db, jo, samId, { role: "adult" }),
      updateMember(db, jo, joId, { role: "adult" }),
    ]);

    const failures = results.filter((r) => r.status === "rejected");
    expect(failures).toHaveLength(1);
    expect(failures[0]?.status === "rejected" ? failures[0].reason : null).toBeInstanceOf(
      ConflictError,
    );
    const admins = await db.member.findMany({ where: { role: "admin", active: true } });
    expect(admins).toHaveLength(1);
    // Back to the starting roles: Jo the admin, Sam an adult with a login.
    await updateMember(db, jo, admins[0]?.id ?? "", { role: "admin" });
    await updateMember(db, jo, joId, { role: "admin" });
    await updateMember(db, jo, samId, { role: "adult" });
  });

  it("deactivating signs the member out, keeps their login for a reactivation, and hides them from the active list", async () => {
    const cookie = await signIn("sam@example.com", PASSWORD);
    expect(cookie).not.toBeNull();
    expect(await whoIs(cookie ?? "")).toMatchObject({ memberId: samId, role: "adult" });

    await deactivateMember(db, jo, samId);

    expect(await whoIs(cookie ?? "")).toBeNull();
    expect((await listMembers(db, jo, { active: true })).map((m) => m.name)).toEqual([
      "Jo Doe",
      "Kit D",
      "Gran",
    ]);
    expect((await listMembers(db, jo, { active: false })).map((m) => m.name)).toEqual(["Sam"]);
    expect(
      await db.auditLog.findFirst({ where: { action: "member.deactivate", entityId: samId } }),
    ).toMatchObject({ diff: { active: false } });

    // The login still works after a reactivation, and the session resolver sees the member again.
    const back = await updateMember(db, jo, samId, { active: true });
    expect(back.email).toBe("sam@example.com");
    const again = await signIn("sam@example.com", PASSWORD);
    expect(await whoIs(again ?? "")).toMatchObject({ memberId: samId, role: "adult" });
  });

  it("a role change away from adult or admin removes the PIN", async () => {
    await setMemberPin(db, jo, samId, "1357");
    expect((await listMembers(db, jo)).find((m) => m.id === samId)?.hasPin).toBe(true);

    const asChild = await updateMember(db, jo, samId, { role: "child" });

    expect(asChild.hasPin).toBe(false);
    expect(await db.memberPin.findUnique({ where: { memberId: samId } })).toBeNull();
    await updateMember(db, jo, samId, { role: "adult" });
  });
});

describe("setMemberPin", () => {
  it("MEM-1: an admin sets anyone's PIN, an adult only their own, and children have none", async () => {
    await expect(setMemberPin(db, sam, joId, "1111")).rejects.toThrow(ForbiddenError);
    await expect(setMemberPin(db, kit, kitId, "1111")).rejects.toThrow(ForbiddenError);
    await expect(setMemberPin(db, display, samId, "1111")).rejects.toThrow(
      expect.objectContaining({ code: "pin_required" }) as Error,
    );
    await expect(setMemberPin(db, jo, kitId, "1111")).rejects.toThrow(ValidationFailedError);
    const before = await db.auditLog.count({ where: { action: "member.pin_set" } });

    await setMemberPin(db, sam, samId, "9753");
    await setMemberPin(db, jo, samId, "8642");

    const pin = await db.memberPin.findUniqueOrThrow({ where: { memberId: samId } });
    expect(await verifyPin("8642", pin.pinHash)).toBe(true);
    const audit = await db.auditLog.findMany({
      where: { action: "member.pin_set", entityId: samId },
    });
    expect(audit.length - before).toBe(2);
    // NOTE: the rows' ids are random (UUIDv7s and Better Auth's user ids) and can hold "8642" by chance, which once
    // failed this test (#1808). So the ids are checked to be the expected ones and left out with the timestamp, the
    // diff must be empty, and the PINs and the hash are looked for in every other column.
    const serverMade = new Set(["id", "actorId", "memberId", "entityId", "createdAt"]);
    const actors = [sam, jo].map((who) => (who.kind === "user" ? who.userId : null));
    for (const row of audit) {
      expect(row.entityId).toBe(samId);
      expect([samId, joId]).toContain(row.memberId);
      expect(actors).toContain(row.actorId);
      expect(row.diff).toEqual({});
      const stored = JSON.stringify(Object.entries(row).filter(([key]) => !serverMade.has(key)));
      for (const secret of ["9753", "8642", pin.pinHash]) expect(stored).not.toContain(secret);
    }
  });

  it("a new PIN clears a lockout", async () => {
    await db.memberPin.update({
      where: { memberId: samId },
      data: { failedAttempts: 5, lockedUntil: new Date(Date.now() + 300_000) },
    });

    await setMemberPin(db, jo, samId, "2468");

    expect(await db.memberPin.findUniqueOrThrow({ where: { memberId: samId } })).toMatchObject({
      failedAttempts: 0,
      lockedUntil: null,
    });
  });
});

describe("a display unlocked with an admin's PIN", () => {
  // Issue #2122: a PIN watched at the wall let a child make their own login an admin, or set a PIN of their own on an
  // adult, and both outlasted the two minutes the display was unlocked.
  const unlocked = (memberId: string): Principal => ({
    kind: "device-elevated",
    deviceId: "d1",
    memberId,
    role: "admin",
  });
  const refused = expect.objectContaining({ code: "session_required" }) as Error;

  it("MEM-1: can't change a role, reactivate someone, or set a PIN", async () => {
    await expect(updateMember(db, unlocked(joId), kitId, { role: "admin" })).rejects.toThrow(
      refused,
    );
    await expect(setMemberPin(db, unlocked(joId), samId, "1234")).rejects.toThrow(refused);
    await expect(setMemberPin(db, unlocked(joId), joId, "1234")).rejects.toThrow(refused);
    await deactivateMember(db, jo, kitId);
    await expect(updateMember(db, unlocked(joId), kitId, { active: true })).rejects.toThrow(
      refused,
    );
    expect(await db.member.findUniqueOrThrow({ where: { id: kitId } })).toMatchObject({
      role: "child",
      active: false,
    });
    await updateMember(db, jo, kitId, { active: true });
  });

  it("MEM-1: still changes what doesn't outlast the PIN, the member's own role sent along or not", async () => {
    const { color, role } = await db.member.findUniqueOrThrow({ where: { id: kitId } });

    const changed = await updateMember(db, unlocked(joId), kitId, { color: "lime", role });

    expect(changed).toMatchObject({ color: "lime", role: "child" });
    await updateMember(db, jo, kitId, { color });
  });
});

describe("setMemberLogin and removeMemberLogin", () => {
  it("MEM-1: only an admin gives or resets a login", async () => {
    const input = { email: "kit@example.com", password: PASSWORD };
    await expect(setMemberLogin(db, auth, sam, kitId, input)).rejects.toThrow(ForbiddenError);
    await expect(setMemberLogin(db, auth, display, kitId, input)).rejects.toThrow(ForbiddenError);
    await expect(removeMemberLogin(db, sam, samId)).rejects.toThrow(ForbiddenError);
  });

  it("gives a child a login they can sign in with, and refuses a taken email", async () => {
    await expect(
      setMemberLogin(db, auth, jo, kitId, { email: "JO@example.com", password: PASSWORD }),
    ).rejects.toThrow(expect.objectContaining({ code: "email_taken" }) as Error);
    expect(await db.user.findMany({ where: { email: "jo@example.com" } })).toHaveLength(1);

    const member = await setMemberLogin(db, auth, jo, kitId, {
      email: "Kit@Example.com",
      password: PASSWORD,
    });

    expect(member.email).toBe("kit@example.com");
    const cookie = await signIn("kit@example.com", PASSWORD);
    expect(await whoIs(cookie ?? "")).toMatchObject({ memberId: kitId, role: "child" });
    // The whole shape, since Getting started's password step reads the row by it (onboarding/steps.ts).
    expect(
      await db.auditLog.findFirst({
        where: { action: "member.login_set", entity: "member", entityId: kitId },
      }),
    ).toMatchObject({ diff: { email: "kit@example.com" } });
  });

  it("resets a login: new email and password, old sessions gone, no email collision", async () => {
    const old = await signIn("kit@example.com", PASSWORD);
    await expect(
      setMemberLogin(db, auth, jo, kitId, { email: "sam@example.com", password: "another one" }),
    ).rejects.toThrow(expect.objectContaining({ code: "email_taken" }) as Error);

    const member = await setMemberLogin(db, auth, jo, kitId, {
      email: "kit.doe@example.com",
      password: "another one",
    });

    expect(member.email).toBe("kit.doe@example.com");
    expect(await whoIs(old ?? "")).toBeNull();
    expect(await signIn("kit.doe@example.com", PASSWORD)).toBeNull();
    const fresh = await signIn("kit.doe@example.com", "another one");
    expect(await whoIs(fresh ?? "")).toMatchObject({ memberId: kitId });
    expect(
      await db.auditLog.findFirst({
        where: { action: "member.login_reset", entity: "member", entityId: kitId },
      }),
    ).toMatchObject({ diff: { email: "kit.doe@example.com" } });
  });

  it("refuses a login for a deactivated member", async () => {
    await deactivateMember(db, jo, kitId);
    await expect(
      setMemberLogin(db, auth, jo, kitId, { email: "kit@example.com", password: PASSWORD }),
    ).rejects.toThrow(expect.objectContaining({ code: "member_inactive" }) as Error);
    await updateMember(db, jo, kitId, { active: true });
  });

  it("MEM-1: removes a login but not the member, and never the last admin's", async () => {
    await expect(removeMemberLogin(db, jo, joId)).rejects.toThrow(
      expect.objectContaining({ code: "last_admin" }) as Error,
    );
    const cookie = await signIn("kit.doe@example.com", "another one");

    const member = await removeMemberLogin(db, jo, kitId);

    expect(member).toMatchObject({ id: kitId, email: null, active: true });
    expect(await db.user.findUnique({ where: { email: "kit.doe@example.com" } })).toBeNull();
    expect(await whoIs(cookie ?? "")).toBeNull();
    await expect(removeMemberLogin(db, jo, kitId)).rejects.toThrow(
      expect.objectContaining({ code: "no_login" }) as Error,
    );
    expect(
      await db.auditLog.findFirst({ where: { action: "member.login_removed", entityId: kitId } }),
    ).toMatchObject({ diff: { email: "kit.doe@example.com" } });
  });
});
