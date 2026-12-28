// onboarding.int.test.ts: a member's own first run in the database: it starts at the welcome, each write moves it and
// announces the member, the contributor has one too, and a display, a memberless login, and a gone member don't.

// A deactivated member's login reads as memberless, as the principal treats it.

import type { ChangeNotice } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ChangeListener } from "../changes/listener";
import { getDb } from "../db";
import { ForbiddenError, NotFoundError } from "../errors";
import { createLogger } from "../logger";
import type { Principal } from "../principal";
import { onboardingStageOf, setOwnOnboarding } from "./onboarding";

const db = getDb();
const notices: ChangeNotice[] = [];
let listener: ChangeListener;
let admin: Principal;
let contributor: Principal;
let adminId: string;

/**
 * Waits for the notices published after a point, delivered through LISTEN once their transaction commits.
 *
 * @param count - How many there were before.
 * @returns The ones since.
 */
async function noticesSince(count: number): Promise<ChangeNotice[]> {
  await vi.waitFor(() => {
    expect(notices.length).toBeGreaterThan(count);
  });
  return notices.slice(count);
}

beforeAll(async () => {
  await db.household.create({ data: { name: "The Does", timezone: "UTC", locale: "en" } });
  await db.user.createMany({
    data: [
      { id: "user-jo", name: "Jo", email: "jo@example.com" },
      { id: "user-gran", name: "Gran", email: "gran@example.com" },
      { id: "user-nobody", name: "Nobody", email: "nobody@example.com" },
      { id: "user-ex", name: "Ex", email: "ex@example.com" },
    ],
  });
  const jo = await db.member.create({
    data: { name: "Jo", color: "coral", role: "admin", userId: "user-jo" },
  });
  const gran = await db.member.create({
    data: { name: "Gran", color: "lavender", role: "contributor", userId: "user-gran" },
  });
  await db.member.create({
    data: { name: "Ex", color: "mint", role: "adult", userId: "user-ex", active: false },
  });
  adminId = jo.id;
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  contributor = { kind: "user", userId: "user-gran", memberId: gran.id, role: "contributor" };
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("onboarding-test"),
  });
  listener.subscribe({ onChange: (notice) => notices.push(notice), onReset: () => undefined });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

describe("a member's first run", () => {
  it("SET-6: starts at the welcome, and is null for a login without a member", async () => {
    expect(await onboardingStageOf(db, "user-jo")).toBe("welcome");
    expect(await onboardingStageOf(db, "user-nobody")).toBeNull();
  });

  // A deactivated member's login resolves without a member, so its PUT and GET would answer 403: a stage for it would
  // open a welcome whose Skip fails.
  it("SET-6: is null for a deactivated member's login, as for one without a member", async () => {
    expect(await onboardingStageOf(db, "user-ex")).toBeNull();
  });

  it("SET-6, SET-7: moves to each stage it's sent, the same stage again too, and announces the member each time", async () => {
    for (const stage of ["checklist", "done", "done", "welcome"] as const) {
      const before = notices.length;
      expect(await setOwnOnboarding(db, admin, stage)).toEqual({ stage });
      expect(await onboardingStageOf(db, "user-jo")).toBe(stage);
      expect(await noticesSince(before)).toContainEqual({ entities: ["member"], ids: [adminId] });
    }
  });

  // The contributor's app is Photos alone, but they meet the welcome too, so the write can't ask for records.read.
  it("SET-6: lets the contributor set their own", async () => {
    expect(await setOwnOnboarding(db, contributor, "done")).toEqual({ stage: "done" });
    expect(await onboardingStageOf(db, "user-gran")).toBe("done");
    expect(await onboardingStageOf(db, "user-jo")).toBe("welcome");
  });

  it("refuses a display, with or without a PIN, a login without a member, and no one", async () => {
    const refused: Principal[] = [
      {
        kind: "device",
        deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
        permissions: { editEvents: true, editLists: true },
      },
      {
        kind: "device-elevated",
        deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
        memberId: adminId,
        role: "admin",
      },
      { kind: "user", userId: "user-nobody", memberId: null, role: null },
      { kind: "anonymous" },
    ];
    for (const principal of refused) {
      await expect(setOwnOnboarding(db, principal, "done")).rejects.toThrow(ForbiddenError);
    }
    expect(await onboardingStageOf(db, "user-jo")).toBe("welcome");
  });

  // A principal is resolved before the handler runs, so its member can be gone by the time the write lands.
  it("answers NotFound for a member gone since the request's principal was resolved", async () => {
    const gone: Principal = {
      kind: "user",
      userId: "user-gone",
      memberId: "0190f3a0-0000-7000-8000-0000000000ff",
      role: "adult",
    };
    await expect(setOwnOnboarding(db, gone, "done")).rejects.toThrow(NotFoundError);
  });
});
