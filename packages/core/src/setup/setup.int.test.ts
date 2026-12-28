// setup.int.test.ts: setup on a real database: status, the token, everything in one go, no second setup, concurrent
// setups, and a failed transaction.

// A wrong or missing token is refused; setup creates everything in one go and the admin can sign in; a second setup is
// refused; two concurrent setups leave one household and one login; a failed household transaction leaves no login
// behind.

import { setupRequestSchema, type SetupRequest } from "@app/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAuth } from "../auth/auth";
import { getDb } from "../db";
import { ConflictError, ForbiddenError } from "../errors";
import { verifyPin } from "../members/pin";
import { completeSetup, getSetupStatus } from "./setup";
import { ensureSetupToken } from "./token";

const db = getDb();
const env = {
  APP_BASE_URL: "http://localhost:3000",
  APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
};
const auth = createAuth(db, env);
let token = "";

/** The raw body of a valid request, before parsing. */
const BASE = {
  household: {
    name: "The Does",
    timezone: "Europe/London",
    locale: "en-GB",
    timeFormat: "h24",
    weekStart: 1,
    location: { label: "Bristol, UK", lat: 51.45, lon: -2.58 },
  },
  admin: {
    name: "Jo Doe",
    color: "coral",
    avatarEmoji: "🦊",
    birthday: "1988-06-15",
    email: "jo@example.com",
    password: "correct horse battery",
    pin: "2468",
  },
  members: [
    { name: "Sam", color: "mint", role: "adult" },
    { name: "Kit", color: "sky", role: "child", birthday: "2018-02-28", avatarEmoji: "🐸" },
  ],
};

/**
 * A valid request, with overrides applied to the raw body before parsing.
 *
 * @param overrides - Fields to replace.
 * @param overrides.token - The token; defaults to the generated one.
 * @param overrides.household - The whole household block.
 * @param overrides.admin - Admin fields, merged into the base admin.
 * @returns The parsed request.
 */
function request(
  overrides: { token?: string; household?: unknown; admin?: Record<string, unknown> } = {},
): SetupRequest {
  return setupRequestSchema.parse({
    token: overrides.token ?? token,
    household: overrides.household ?? BASE.household,
    admin: { ...BASE.admin, ...overrides.admin },
    members: BASE.members,
  });
}

beforeEach(async () => {
  // Each test starts from an empty installation: no household, members, logins, or audit rows.
  await db.auditLog.deleteMany();
  await db.list.deleteMany();
  await db.mealSlot.deleteMany();
  await db.calendar.deleteMany();
  await db.member.deleteMany();
  await db.household.deleteMany();
  await db.user.deleteMany();
  await db.setupToken.deleteMany();
  token = (await ensureSetupToken(db, env))?.token ?? "";
});

afterAll(async () => {
  await db.$disconnect();
});

describe("setup status", () => {
  it("is incomplete with a generated token before setup, and complete afterwards", async () => {
    expect(await getSetupStatus(db, env)).toEqual({ complete: false, tokenSource: "log" });
    expect(await getSetupStatus(db, { ...env, APP_SETUP_TOKEN: "x" })).toEqual({
      complete: false,
      tokenSource: "env",
    });

    await completeSetup(db, auth, env, request());

    expect(await getSetupStatus(db, env)).toEqual({ complete: true, tokenSource: "log" });
  });
});

describe("the setup token (SET-4)", () => {
  it("refuses a wrong token before writing anything", async () => {
    await expect(completeSetup(db, auth, env, request({ token: "nope" }))).rejects.toMatchObject({
      code: "setup_token_invalid",
    });
    await expect(
      completeSetup(db, auth, env, request({ token: `${token}x` })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.household.count()).toBe(0);
    expect(await db.user.count()).toBe(0);
  });

  it("refuses every token while none has been generated", async () => {
    await db.setupToken.deleteMany();

    await expect(completeSetup(db, auth, env, request())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("accepts APP_SETUP_TOKEN when set", async () => {
    const configured = { ...env, APP_SETUP_TOKEN: "operator-token" };

    await expect(completeSetup(db, auth, configured, request())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await completeSetup(db, auth, configured, request({ token: "operator-token" }));
    expect(await db.household.count()).toBe(1);
  });
});

describe("completing setup (SET-1)", () => {
  it("creates the household, admin, login, PIN, members, and audit row, and drops the token", async () => {
    const result = await completeSetup(db, auth, env, request());

    expect(result.household).toMatchObject({
      name: "The Does",
      timezone: "Europe/London",
      locale: "en-GB",
      timeFormat: "h24",
      weekStart: 1,
      units: "metric",
      location: { label: "Bristol, UK", lat: 51.45, lon: -2.58 },
    });
    expect(result.member).toMatchObject({
      name: "Jo Doe",
      color: "coral",
      avatarEmoji: "🦊",
      role: "admin",
      sortOrder: 0,
      active: true,
    });
    expect(result.member.birthday?.toString()).toBe("1988-06-15");
    expect(result.user).toMatchObject({ email: "jo@example.com", name: "Jo Doe" });

    const members = await db.member.findMany({
      orderBy: { sortOrder: "asc" },
      include: { pin: true },
    });
    expect(members.map((m) => [m.name, m.role, m.sortOrder, m.userId !== null])).toEqual([
      ["Jo Doe", "admin", 0, true],
      ["Sam", "adult", 1, false],
      ["Kit", "child", 2, false],
    ]);
    expect(members[0]?.userId).toBe(result.user.id);
    expect(members[2]?.birthday?.toISOString()).toBe("2018-02-28T00:00:00.000Z");
    expect(members[1]?.pin).toBeNull();
    expect(await verifyPin("2468", members[0]?.pin?.pinHash ?? "")).toBe(true);
    expect(await verifyPin("2469", members[0]?.pin?.pinHash ?? "")).toBe(false);

    expect(await db.setupToken.count()).toBe(0);
    // CAL-5: the household starts with a local "Family" calendar, the default for new events, the virtual birthdays
    // calendar (MEM-3), the virtual Meals calendar, hidden (MEAL-5), and the virtual To-dos calendar, shown (LST-8).
    expect(
      await db.calendar.findMany({
        select: { name: true, kind: true, visible: true },
        orderBy: { kind: "asc" },
      }),
    ).toEqual([
      { name: "Family", kind: "local", visible: true },
      { name: "Birthdays", kind: "birthdays", visible: true },
      { name: "Meals", kind: "meals", visible: false },
      { name: "To-dos", kind: "todos", visible: true },
    ]);
    // LST-1: and two lists, its default Grocery list and a To-dos list (LST-8).
    expect(
      await db.list.findMany({
        select: { name: true, type: true, isDefaultGrocery: true },
        orderBy: { sortOrder: "asc" },
      }),
    ).toEqual([
      { name: "Grocery", type: "grocery", isDefaultGrocery: true },
      { name: "To-dos", type: "todo", isDefaultGrocery: null },
    ]);
    // MEAL-1: and the planner's four slots, named by kind.
    expect(
      await db.mealSlot.findMany({
        select: { kind: true, name: true },
        orderBy: { sortOrder: "asc" },
      }),
    ).toEqual([
      { kind: "breakfast", name: null },
      { kind: "lunch", name: null },
      { kind: "dinner", name: null },
      { kind: "snack", name: null },
    ]);
    const audit = await db.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor: "user",
      actorId: result.user.id,
      memberId: result.member.id,
      action: "household.setup",
      entity: "household",
      entityId: result.household.id,
      diff: { name: "The Does", timezone: "Europe/London", locale: "en-GB", members: 3 },
    });
  });

  it("lets the admin sign in afterwards with the chosen password", async () => {
    await completeSetup(db, auth, env, request());

    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "jo@example.com", password: "correct horse battery" }),
      }),
    );

    expect(response.status).toBe(200);
    expect(
      response.headers.getSetCookie().some((c) => c.startsWith("lantern.session_token=")),
    ).toBe(true);
  });

  it("refuses a second setup, whatever the token", async () => {
    await completeSetup(db, auth, env, request());

    const again = completeSetup(db, auth, env, request({ admin: { email: "other@example.com" } }));
    await expect(again).rejects.toBeInstanceOf(ConflictError);
    await expect(again).rejects.toMatchObject({ code: "setup_complete" });
    expect(await db.household.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
  });

  // Both get past the "no household yet" check and create their login; the singleton index decides, and the loser
  // deletes its login so that no orphaned account with a working password remains.
  it("leaves one household and one login when two setups race", async () => {
    const results = await Promise.allSettled([
      completeSetup(db, auth, env, request()),
      completeSetup(
        db,
        auth,
        env,
        request({
          household: { name: "The Others", timezone: "UTC", locale: "en" },
          admin: { email: "other@example.com" },
        }),
      ),
    ]);

    const outcomes = results.map((r) =>
      r.status === "fulfilled" ? "fulfilled" : `rejected: ${String(r.reason)}`,
    );
    expect(
      outcomes.filter((o) => o === "fulfilled"),
      outcomes.join(" | "),
    ).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.reason).toMatchObject({ code: "setup_complete" });
    expect(await db.household.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
    expect(await db.member.count()).toBe(3);
    const [household] = await db.household.findMany();
    const [user] = await db.user.findMany();
    const winner = results.find((r) => r.status === "fulfilled");
    expect(winner?.value.household.id).toBe(household?.id);
    expect(winner?.value.user.id).toBe(user?.id);
  });

  it("refuses an email that already has a login, without creating a household", async () => {
    await db.user.create({ data: { id: "existing", email: "jo@example.com", name: "Someone" } });

    await expect(completeSetup(db, auth, env, request())).rejects.toBeInstanceOf(ConflictError);
    expect(await db.household.count()).toBe(0);
  });
});
