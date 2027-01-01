// pictures.int.test.ts: avatars, routine pictures, and rewards that name an Immich photo, against the fake Immich served
// on 127.0.0.1 and a real database: shown while Immich has the photo, and gone, then back, as Immich says.

// The library's photos are made by hand, as a sync leaves them, so each can be in no chosen album. Every test builds on
// the last, as one household's Immich would change over a few days.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mediaKey, nowInstant, type ChangeNotice, type Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ChangeListener } from "../changes/listener";
import { getDb } from "../db";
import { uuidv7 } from "../ids";
import type { ImmichClient } from "../integrations/immich/client";
import {
  fakeImmich,
  serveFakeImmich,
  type FakeAsset,
  type ServedFake,
} from "../integrations/immich/test-support";
import { createLogger } from "../logger";
import { listMembers, updateMember } from "../members/members";
import { openMedia } from "../photos/media";
import { adjustPoints } from "../points/ledger";
import type { Principal } from "../principal";
import { savingsGoalsOf, setSavingsGoal } from "../rewards/goals";
import { listRedemptions, requestReward } from "../rewards/redemptions";
import { createReward, listRewards } from "../rewards/rewards";
import { createRoutine, listRoutines, updateRoutine } from "../routines/routines";
import { connectImmich, disconnectImmich, storedImmichClient } from "./connection";
import { checkPictures } from "./pictures";
import { syncImmich, type ImmichSyncResult } from "./sync";

const db = getDb();
const KEY = "immich-key";
const FACES = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const THUMBNAIL = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 9]);
/** What each picture shows: every asset is in an album Lantern doesn't show, so no listing vouches for it. */
const ASSETS: FakeAsset[] = ["face", "teeth", "film"].map((id) => ({
  id,
  albumIds: ["elsewhere"],
  thumbnail: THUMBNAIL,
}));
const immich = fakeImmich({ apiKey: KEY, assets: [...ASSETS] });
const { state } = immich;
const received: ChangeNotice[] = [];
let served: ServedFake;
let listener: ChangeListener;
let admin: Principal = { kind: "anonymous" };
let maya = "";
let routineId = "";
let now: Temporal.Instant = nowInstant();

/**
 * A ready library photo Immich has, as a sync leaves it.
 *
 * @param assetId - The asset.
 * @returns Its id.
 */
async function livePhoto(assetId: string): Promise<string> {
  const id = uuidv7();
  await db.photo.create({
    data: {
      id,
      source: "immich",
      storage: "immich",
      sourceRef: assetId,
      sourceChecksum: `sum-${assetId}`,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
    },
  });
  return id;
}

/**
 * Connects Immich, or connects it again.
 *
 * @returns Once it's saved.
 */
const connect = () => connectImmich(db, admin, { address: served.address, apiKey: KEY });

/**
 * Syncs, a minute after the last sync.
 *
 * @returns What the sync did.
 */
function sync(): Promise<ImmichSyncResult> {
  now = now.add({ minutes: 1 });
  return syncImmich(db, { now });
}

/**
 * Every address a screen is given for the pictures.
 *
 * @returns The avatar's, the step's, and the reward's, which its goal and a request for it show too.
 */
async function addresses() {
  const member = (await listMembers(db, admin, {})).find((row) => row.id === maya);
  const [routine] = await listRoutines(db, admin);
  const [reward] = await listRewards(db, admin);
  const [redemption] = await listRedemptions(db, admin);
  return {
    avatar: member?.avatarUrl,
    step: routine?.steps[0]?.photoUrl,
    reward: reward?.photoUrl,
    goal: (await savingsGoalsOf(db, [maya]))[maya]?.photoUrl,
    request: redemption?.reward.photoUrl,
  };
}

const NONE = { avatar: null, step: null, reward: null, goal: null, request: null };

/**
 * The notices a step sends that tell screens to read pictures again. A notice of its own is sent last, which arrives
 * after every one before it.
 *
 * @param step - The step.
 * @returns How many named members, routines, rewards, and requests together.
 */
async function pictureNotices(step: () => Promise<unknown>): Promise<number> {
  received.length = 0;
  await step();
  await db.$executeRaw`SELECT pg_notify('lantern_changes', '{"entities":["weather"]}')`;
  await expect
    .poll(() => received.some((notice) => notice.entities.includes("weather")))
    .toBe(true);
  const wanted = ["member", "routine", "reward", "redemption"] as const;
  return received.filter((notice) => wanted.every((entity) => notice.entities.includes(entity)))
    .length;
}

beforeAll(async () => {
  served = await serveFakeImmich(immich.handle);
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("immich-pictures-test"),
  });
  listener.subscribe({ onChange: (notice) => received.push(notice), onReset: () => undefined });
  await listener.start();
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  maya = (await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } })).id;
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  await connect();
  await updateMember(db, admin, maya, { avatarPhotoId: await livePhoto("face") });
  const routine = await createRoutine(db, admin, {
    memberId: maya,
    name: "Morning",
    windowStart: "07:00",
    windowEnd: "08:00",
    days: [1, 2, 3, 4, 5],
    points: 1,
    steps: [{ title: "Teeth", emoji: "🪥", photoId: await livePhoto("teeth") }],
  });
  routineId = routine.id;
  const reward = await createReward(db, admin, {
    title: "Movie night",
    emoji: null,
    photoId: await livePhoto("film"),
    cost: 5,
    quantityRemaining: null,
    memberIds: [],
  });
  await adjustPoints(db, admin, { memberId: maya, delta: 10, note: "A start" });
  await setSavingsGoal(db, admin, maya, reward.id);
  await requestReward(db, admin, reward.id, { memberId: maya });
});

beforeEach(() => {
  state.requests.length = 0;
});

afterAll(async () => {
  await listener.stop();
  await served.close();
  await db.$disconnect();
});

describe("pictures Immich has", () => {
  it("PHO-1: show after their photos leave the library, straight from Immich", async () => {
    // No chosen album holds any of them, so the sync takes all three out of the library.
    expect(await pictureNotices(sync)).toBe(0);
    expect(await db.photo.count({ where: { source: "immich", deletedAt: null } })).toBe(0);
    await db.photo.deleteMany({ where: { source: "immich" } });
    const shown = await addresses();
    expect(Object.values(shown).every((url) => url?.startsWith("/api/v1/media/"))).toBe(true);
    const picture = await openMedia(db, admin, shown.avatar?.split("/").at(-1) ?? "");
    const answer = await picture.answer({
      range: null,
      head: false,
      signal: new AbortController().signal,
    });
    expect(answer).toMatchObject({ status: 200, headers: { "Content-Type": "image/jpeg" } });
    expect(Uint8Array.from(answer.body as Uint8Array)).toEqual(THUMBNAIL);
  });

  it("PHO-1: give no address once Immich says it doesn't have the photo, and one again once it does", async () => {
    const before = await addresses();
    state.assets = [];
    expect(await pictureNotices(sync)).toBe(1);
    expect(await addresses()).toEqual(NONE);
    // Nothing is new at the next sync, so no screen is told to read anything again.
    expect(await pictureNotices(sync)).toBe(0);
    state.assets = [...ASSETS];
    expect(await pictureNotices(sync)).toBe(1);
    expect(await addresses()).toEqual(before);
  });

  it("PHO-1: stay as they are while Immich can't answer, refuses the key, or sends something else", async () => {
    const before = await addresses();
    state.fail = { path: "/assets/", status: 503 };
    expect(await pictureNotices(sync)).toBe(0);
    state.fail = { path: "/albums", status: 503 };
    expect(await sync()).toMatchObject({ outcome: "failed" });
    state.fail = null;
    state.lacks = ["asset.view"];
    await sync();
    state.lacks = [];
    state.assets = ASSETS.map((asset) => ({ ...asset, thumbnail: new Uint8Array([1, 2, 3]) }));
    await sync();
    expect(await addresses()).toEqual(before);

    // And a missing one isn't brought back by any of them.
    state.assets = ASSETS.filter((asset) => asset.id !== "face");
    await sync();
    state.fail = { path: "/assets/", status: 503 };
    await sync();
    state.fail = null;
    expect(await addresses()).toEqual({ ...before, avatar: null });
    state.assets = [...ASSETS];
    await sync();
    expect(await addresses()).toEqual(before);
  });

  it("PHO-1: stay as they are when Immich stops after the listing, and its proxy answers 404 for everything", async () => {
    const before = await addresses();
    const client = await storedImmichClient(db);
    if (client === null) throw new Error("Immich isn't connected");
    state.fail = { path: "/", status: 404, message: "404 page not found" };
    await checkPictures(db, client, new Map());
    state.fail = null;
    expect(await addresses()).toEqual(before);
  });

  it("PHO-1: aren't asked about while a chosen album's listing has them", async () => {
    const before = await addresses();
    state.albums = [{ id: FACES, name: "Faces" }];
    state.assets = ASSETS.map((asset) =>
      asset.id === "face" ? { ...asset, albumIds: [FACES] } : asset,
    );
    await db.album.create({ data: { name: "Faces", immichAlbumId: FACES } });
    await db.photo.updateMany({
      where: { source: "picture", sourceRef: "face" },
      data: { status: "failed" },
    });
    await sync();
    const thumbnails = state.requests.filter((request) => request.path.endsWith("?size=thumbnail"));
    // The face once, as the one listed photo to check the key with.
    expect(thumbnails.map((request) => request.path.split("/")[2]).sort()).toEqual([
      "face",
      "film",
      "teeth",
    ]);
    expect(await addresses()).toEqual(before);
  });

  it("PHO-1: give no address while Immich is disconnected, and come back after it's connected again", async () => {
    const before = await addresses();
    expect(await pictureNotices(() => disconnectImmich(db, admin))).toBe(1);
    expect(await addresses()).toEqual(NONE);
    await expect(
      openMedia(db, admin, before.avatar?.split("/").at(-1) ?? ""),
    ).rejects.toMatchObject({ kind: "not_found" });

    // A routine is saved with its steps' pictures, so the editor can still save one whose picture is away.
    const [routine] = await listRoutines(db, admin);
    const step = routine?.steps[0];
    const saved = await updateRoutine(db, admin, routineId, {
      steps: [{ id: step?.id, title: "Brush", emoji: "🪥", photoId: step?.photoId ?? null }],
    });
    expect(saved.steps[0]).toMatchObject({ photoId: step?.photoId, photoUrl: null });

    await connect();
    expect(await pictureNotices(sync)).toBe(1);
    expect(await addresses()).toEqual(before);
  });

  it("PHO-1: stay hidden when Immich is disconnected while a sync is asking about them", async () => {
    const before = await addresses();
    const client = {
      openStill: async () => {
        // Repeatable, so each picture's answer may come after it.
        await disconnectImmich(db, admin);
        return { bytes: THUMBNAIL, contentType: "image/jpeg" };
      },
    };
    await checkPictures(db, client as unknown as ImmichClient, new Map());
    expect(await addresses()).toEqual(NONE);
    await connect();
    await sync();
    expect(await addresses()).toEqual(before);
  });

  it("PHO-1: leave a picture stored here alone, whatever Immich says", async () => {
    const id = uuidv7();
    await db.photo.create({
      data: {
        id,
        source: "picture",
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
      },
    });
    const { avatarUrl } = await updateMember(db, admin, maya, { avatarPhotoId: id });
    expect(avatarUrl).not.toBeNull();
    state.assets = [];
    await sync();
    await disconnectImmich(db, admin);
    expect(await addresses()).toEqual({ ...NONE, avatar: avatarUrl });
  });
});
