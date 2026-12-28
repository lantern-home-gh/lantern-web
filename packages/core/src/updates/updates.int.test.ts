// updates.int.test.ts: the update check against a real database, with a fake Releases API: nothing is asked while
// APP_UPDATE_CHECK_URL is unset, and unsetting it forgets the answer.

// A check is due every 12 hours and backs off while failing, keeping the release it read before; a new address starts
// again; only a release build is ever told a newer one is out; and the `next` channel reads betas too.

import { Temporal, type ChangeNotice } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangeListener } from "../changes/listener";
import { getDb } from "../db";
import { ForbiddenError } from "../errors";
import { createLogger } from "../logger";
import type { Principal } from "../principal";
import { checkDueUpdate, getUpdateStatus, isNewerRelease } from "./updates";

const db = getDb();
const URL = "https://git.example.com/api/v1/repos/owner/lantern/releases/latest";
const env = { APP_UPDATE_CHECK_URL: URL };
const admin: Principal = {
  kind: "user",
  userId: "user-admin",
  memberId: "member-admin",
  role: "admin",
};
const notices: ChangeNotice[] = [];
let listener: ChangeListener;

const release = (tag: string) => ({
  tag_name: tag,
  name: tag,
  body: `Notes for ${tag}`,
  html_url: `https://git.example.com/owner/lantern/releases/tag/${tag}`,
  published_at: "2031-03-01T09:05:00Z",
});

/** What the fake Releases API answers next; `null` fails the request as a network error would. */
let answer: { status: number; body: unknown } | null = null;
const fake = vi.fn<typeof fetch>(() =>
  answer === null
    ? Promise.reject(new TypeError("fetch failed"))
    : Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status })),
);

const start = Temporal.Instant.from("2031-03-02T08:00:00Z");
const check = (now: Temporal.Instant, withEnv: Record<string, string> = env) =>
  checkDueUpdate(db, { env: withEnv, fetch: fake, now });
const status = (version: string, withEnv: Record<string, string> = env) =>
  getUpdateStatus(db, admin, { version, env: withEnv });

// Notices are delivered after the commit, through LISTEN.
async function noticesSince(count: number): Promise<ChangeNotice[]> {
  await vi.waitFor(() => {
    expect(notices.length).toBeGreaterThan(count);
  });
  return notices.slice(count);
}

beforeAll(async () => {
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("updates-test"),
  });
  listener.subscribe({ onChange: (notice) => notices.push(notice), onReset: () => undefined });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

beforeEach(async () => {
  fake.mockClear();
  answer = { status: 200, body: release("v1.1.0") };
  await db.updateCheck.deleteMany({});
});

describe("checkDueUpdate", () => {
  it("OPS-4: asks nothing while the address is unset", async () => {
    expect(await check(start, {})).toBe("off");
    expect(await check(start, { APP_UPDATE_CHECK_URL: "  " })).toBe("off");
    expect(fake).not.toHaveBeenCalled();
    expect(await status("1.0.0", {})).toEqual({
      status: "off",
      current: "1.0.0",
      latest: null,
      checkedAt: null,
      errorCode: null,
    });
  });

  it("OPS-4: reads the latest release, then again 12 hours later, with a notice each time", async () => {
    expect(await status("1.0.0")).toMatchObject({ status: "unchecked", latest: null });
    const before = notices.length;
    expect(await check(start)).toBe("checked");
    expect(fake).toHaveBeenCalledTimes(1);
    expect((await noticesSince(before)).some((notice) => notice.entities.includes("update"))).toBe(
      true,
    );
    expect(await status("1.0.0")).toEqual({
      status: "available",
      current: "1.0.0",
      latest: {
        version: "1.1.0",
        name: "v1.1.0",
        notes: "Notes for v1.1.0",
        url: "https://git.example.com/owner/lantern/releases/tag/v1.1.0",
        publishedAt: Temporal.Instant.from("2031-03-01T09:05:00Z"),
      },
      checkedAt: start,
      errorCode: null,
    });

    expect(await check(start.add({ hours: 11, minutes: 59 }))).toBe("not_due");
    expect(fake).toHaveBeenCalledTimes(1);
    answer = { status: 200, body: release("v1.2.0") };
    expect(await check(start.add({ hours: 12 }))).toBe("checked");
    expect((await status("1.1.0")).latest?.version).toBe("1.2.0");
  });

  it("OPS-4: the running release, or a newer one, is current, and so is a repository with no release", async () => {
    await check(start);
    expect((await status("1.1.0")).status).toBe("current");
    expect((await status("1.2.0")).status).toBe("current");
    answer = { status: 404, body: { message: "Not Found" } };
    expect(await check(start.add({ hours: 12 }))).toBe("checked");
    expect(await status("1.0.0")).toMatchObject({ status: "current", latest: null });
  });

  it("OPS-4: a build that isn't a release is never told to update", async () => {
    await check(start);
    for (const version of ["dev", "0.0.0-dryrun", "3832a33"]) {
      expect(await status(version)).toMatchObject({ status: "current", current: version });
    }
  });

  it("OPS-4: a failure backs off from 30 minutes and keeps the release read before", async () => {
    await check(start);
    answer = null;
    const due = start.add({ hours: 12 });
    expect(await check(due)).toBe("failed");
    // The newer release read before is still out, so the notice stays while the check fails.
    expect(await status("1.0.0")).toMatchObject({
      status: "available",
      errorCode: "update_unreachable",
      checkedAt: start,
    });
    expect(await status("1.1.0")).toMatchObject({ status: "unavailable" });
    expect(await check(due.add({ minutes: 29 }))).toBe("not_due");
    expect(await check(due.add({ minutes: 30 }))).toBe("failed");
    // The second failure waits an hour.
    expect(await check(due.add({ minutes: 89 }))).toBe("not_due");
    answer = { status: 403, body: {} };
    expect(await check(due.add({ minutes: 90 }))).toBe("failed");
    expect((await status("1.1.0")).errorCode).toBe("update_unauthorized");
    answer = { status: 200, body: release("v1.1.0") };
    const row = await db.updateCheck.findFirstOrThrow();
    expect(await check(Temporal.Instant.fromEpochMilliseconds(row.nextAttemptAt.getTime()))).toBe(
      "checked",
    );
    expect(await status("1.1.0")).toMatchObject({ status: "current", errorCode: null });
  });

  it("OPS-4: backs off to a day at most", async () => {
    answer = null;
    const waits: number[] = [];
    let now = start;
    for (let failure = 0; failure < 8; failure += 1) {
      expect(await check(now)).toBe("failed");
      const row = await db.updateCheck.findFirstOrThrow();
      const next = Temporal.Instant.fromEpochMilliseconds(row.nextAttemptAt.getTime());
      waits.push(now.until(next).total("minutes"));
      now = next;
    }
    expect(waits).toEqual([30, 60, 120, 240, 480, 960, 1440, 1440]);
    expect((await db.updateCheck.findFirstOrThrow()).failures).toBe(8);
  });

  it("OPS-4: a new address is another repository: its answer starts again, read at once", async () => {
    await check(start);
    const other = { APP_UPDATE_CHECK_URL: `${URL}?other` };
    expect(await status("1.0.0", other)).toMatchObject({ status: "unchecked", latest: null });
    answer = null;
    expect(await check(start.add({ minutes: 1 }), other)).toBe("failed");
    expect(await status("1.0.0", other)).toMatchObject({
      status: "unavailable",
      latest: null,
      errorCode: "update_unreachable",
    });
    expect((await db.updateCheck.findFirstOrThrow()).failures).toBe(1);
  });

  it("OPS-4: unsetting the address forgets the answer", async () => {
    await check(start);
    const before = notices.length;
    expect(await check(start.add({ minutes: 1 }), {})).toBe("off");
    expect(await db.updateCheck.count()).toBe(0);
    expect((await noticesSince(before)).some((notice) => notice.entities.includes("update"))).toBe(
      true,
    );
  });
});

describe("the release channel", () => {
  const LIST = "https://git.example.com/api/v1/repos/owner/lantern/releases?limit=20";
  const next = { ...env, APP_CHANNEL: "next" };

  // OPS-8: a :next image hears of each beta and of the release that follows, from the list of recent releases.
  it("OPS-8: on next, offers the newest of the recent releases, betas included", async () => {
    answer = {
      status: 200,
      body: [release("v1.0.0-beta.1"), release("v1.0.0-beta.2"), release("v0.9.0")],
    };
    expect(await check(start, next)).toBe("checked");
    expect(fake).toHaveBeenCalledWith(LIST, expect.anything());
    expect(await status("1.0.0-beta.1", next)).toMatchObject({
      status: "available",
      latest: { version: "1.0.0-beta.2", name: "v1.0.0-beta.2" },
    });
    expect((await status("1.0.0-beta.2", next)).status).toBe("current");

    answer = { status: 200, body: [release("v1.0.0"), release("v1.0.0-beta.2")] };
    expect(await check(start.add({ hours: 12 }), next)).toBe("checked");
    expect(await status("1.0.0-beta.2", next)).toMatchObject({
      status: "available",
      latest: { version: "1.0.0" },
    });
  });

  // OPS-8: a stable image reads releases/latest, which Gitea never answers with a prerelease.
  it("OPS-8: on stable, or with no channel or an unknown one, reads the latest release as before", async () => {
    for (const stable of [
      env,
      { ...env, APP_CHANNEL: "stable" },
      { ...env, APP_CHANNEL: "beta" },
    ]) {
      fake.mockClear();
      await db.updateCheck.deleteMany({});
      answer = { status: 200, body: release("v1.0.0") };
      expect(await check(start, stable)).toBe("checked");
      expect(fake).toHaveBeenCalledTimes(1);
      expect(fake).toHaveBeenCalledWith(URL, expect.anything());
      expect(await status("1.0.0-beta.2", stable)).toMatchObject({
        status: "available",
        latest: { version: "1.0.0" },
      });
    }
  });

  it("OPS-8: a change of channel counts as a new address, read at once", async () => {
    await check(start);
    expect(await status("1.0.0", next)).toMatchObject({ status: "unchecked", latest: null });
    answer = { status: 200, body: [release("v1.1.0-beta.1")] };
    expect(await check(start.add({ minutes: 1 }), next)).toBe("checked");
    expect(fake).toHaveBeenLastCalledWith(LIST, expect.anything());
    expect((await status("1.0.0", next)).latest?.version).toBe("1.1.0-beta.1");
    expect(await status("1.0.0")).toMatchObject({ status: "unchecked", latest: null });
  });

  it("OPS-8: on next, an address that names no list is read as it is", async () => {
    const plain = {
      APP_UPDATE_CHECK_URL: "https://git.example.com/latest.json",
      APP_CHANNEL: "next",
    };
    expect(await check(start, plain)).toBe("checked");
    expect(fake).toHaveBeenCalledWith("https://git.example.com/latest.json", expect.anything());
    expect((await status("1.0.0", plain)).latest?.version).toBe("1.1.0");
  });
});

describe("getUpdateStatus", () => {
  it("OPS-4: is for admins only", async () => {
    const people: Principal[] = [
      { kind: "user", userId: "user-adult", memberId: "member-adult", role: "adult" },
      { kind: "user", userId: "user-child", memberId: "member-child", role: "child" },
      { kind: "device", deviceId: "display-1", permissions: { editEvents: true, editLists: true } },
    ];
    for (const principal of people) {
      await expect(getUpdateStatus(db, principal, { env })).rejects.toThrow(ForbiddenError);
    }
  });
});

describe("isNewerRelease", () => {
  it("OPS-4: compares releases part by part, as numbers", () => {
    expect(isNewerRelease("1.0.1", "1.0.0")).toBe(true);
    expect(isNewerRelease("1.10.0", "1.9.3")).toBe(true);
    expect(isNewerRelease("2.0.0", "1.99.99")).toBe(true);
    expect(isNewerRelease("1.0.0", "1.0.0")).toBe(false);
    expect(isNewerRelease("1.0.0", "1.0.1")).toBe(false);
  });

  // OPS-8: Gitea's latest release skips prereleases, so a household on a beta learns of the release that follows it.
  it("OPS-8: orders a beta before its release, and a release's betas by N", () => {
    expect(isNewerRelease("1.0.0-beta.2", "1.0.0-beta.1")).toBe(true);
    expect(isNewerRelease("1.0.0", "1.0.0-beta.2")).toBe(true);
    expect(isNewerRelease("1.0.1", "1.0.0")).toBe(true);
    expect(isNewerRelease("1.0.0-beta.1", "1.0.0")).toBe(false);
    expect(isNewerRelease("1.0.0-beta.1", "1.0.0-beta.1")).toBe(false);
    expect(isNewerRelease("1.0.0-beta.1", "0.9.0")).toBe(true);
  });

  it("OPS-4: anything that isn't X.Y.Z or X.Y.Z-beta.N never compares", () => {
    expect(isNewerRelease("1.1.0", "dev")).toBe(false);
    expect(isNewerRelease("1.1.0-beta.1", "dev")).toBe(false);
    expect(isNewerRelease("1.1.0", "main-0123abc")).toBe(false);
    expect(isNewerRelease("1.1.0-rc.1", "1.0.0")).toBe(false);
    expect(isNewerRelease("1.1.0-beta.0", "1.0.0")).toBe(false);
    expect(isNewerRelease("latest", "1.0.0")).toBe(false);
  });
});
