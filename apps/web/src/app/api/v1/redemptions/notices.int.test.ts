// notices.int.test.ts: the push notifications that follow a reward request and its answer: who is told, in what words,
// and who isn't (the one who asked or answered, a browser without the kind on).

// The worker's queue is replaced, so the test reads what would be sent without a push service.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { SEND_PUSH_QUEUE, getDb, type Principal, type SendPushJob } from "@app/core";
import { DEFAULT_PUSH_PREFS, redemptionSchema, type PushPrefs } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { POST as ask } from "../rewards/[id]/redemptions/route";
import { POST as approve } from "./[id]/approve/route";
import { POST as deny } from "./[id]/deny/route";

const queued: { queue: string; data: SendPushJob }[] = [];

vi.mock("@/server/principal", () => import("../events/test-support"));
vi.mock("@/server/jobs", () => ({
  enqueue: (queue: string, data: SendPushJob) => {
    queued.push({ queue, data });
    return Promise.resolve("job-1");
  },
}));

let seed: EventSeed;
const db = getDb();
const KEYS = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};

/**
 * A browser of a login's, with these kinds on.
 *
 * @param userId - The login.
 * @param name - The endpoint's last part.
 * @param prefs - The kinds on.
 * @returns The subscription's id.
 */
async function browser(userId: string, name: string, prefs: Partial<PushPrefs>): Promise<string> {
  const row = await db.pushSubscription.create({
    data: {
      userId,
      endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
      keys: KEYS,
      prefs: { ...DEFAULT_PUSH_PREFS, ...prefs },
    },
  });
  return row.id;
}

let joDetails = "";
let samPlain = "";
let kitPhone = "";

beforeAll(async () => {
  seed = await seedCalendar();
  // Kit's login, so Kit's own browser can hear the answer.
  await db.user.create({ data: { id: "user-kit", name: "Kit", email: "kit@example.com" } });
  await db.member.update({ where: { id: seed.ids.child }, data: { userId: "user-kit" } });
  await db.pointEntry.create({
    data: { memberId: seed.ids.child, delta: 100, reason: "adjustment", createdBy: "system" },
  });
  joDetails = await browser("user-jo", "jo", { rewardRequests: true, showDetails: true });
  samPlain = await browser("user-sam", "sam", { rewardRequests: true });
  await browser("user-sam", "sam-tablet", { choreReminders: true });
  kitPhone = await browser("user-kit", "kit", { rewardDecisions: true, showDetails: true });
});

beforeEach(() => {
  queued.length = 0;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Kit asks for a new reward.
 *
 * @param principal - Who asks.
 * @returns The request.
 */
async function asked(principal: Principal = seed.display) {
  const reward = await db.reward.create({ data: { title: "Movie night", cost: 10 } });
  const response = await call(ask, "POST", `/api/v1/rewards/${reward.id}/redemptions`, {
    principal,
    body: { memberId: seed.ids.child },
    params: { id: reward.id },
  });
  expect(response.status).toBe(201);
  return redemptionSchema.parse(await response.json());
}

/**
 * The pushes queued, by browser, with their words.
 *
 * @returns Each browser's body.
 */
function bodies(): Map<string, string> {
  expect(queued.every((job) => job.queue === SEND_PUSH_QUEUE)).toBe(true);
  return new Map(queued.map((job) => [job.data.subscriptionId, job.data.message.payload.body]));
}

describe("reward notices", () => {
  it("RWD-4, APP-4: a request tells the adults whose browsers want it, naming it only where details are on", async () => {
    const redemption = await asked();
    expect(bodies()).toEqual(
      new Map([
        [joDetails, "Kit asked for Movie night."],
        [samPlain, "A reward request is waiting for an answer."],
      ]),
    );
    expect(queued[0]?.data.message.payload).toMatchObject({
      title: "Reward request",
      path: "/app/chores/rewards",
      tag: `redemption-${redemption.id}`,
    });
  });

  it("APP-4: an answer tells the member who asked, on their own browser", async () => {
    const approved = await asked();
    await call(approve, "POST", `/api/v1/redemptions/${approved.id}/approve`, {
      principal: seed.adult,
      params: { id: approved.id },
    });
    expect(bodies().get(kitPhone)).toBe("Movie night was approved.");

    queued.length = 0;
    const denied = await asked();
    queued.length = 0;
    await call(deny, "POST", `/api/v1/redemptions/${denied.id}/deny`, {
      principal: seed.adult,
      params: { id: denied.id },
    });
    expect(bodies()).toEqual(new Map([[kitPhone, "Movie night wasn't approved this time."]]));
  });

  // An adult asking for themselves, or answering their own request, isn't told what they just did.
  it("leaves out the member who asked, or who answered their own request", async () => {
    const reward = await db.reward.create({ data: { title: "Lie-in", cost: 1 } });
    await db.pointEntry.create({
      data: { memberId: seed.ids.adult, delta: 5, reason: "adjustment", createdBy: "system" },
    });
    const response = await call(ask, "POST", `/api/v1/rewards/${reward.id}/redemptions`, {
      principal: seed.adult,
      body: { memberId: seed.ids.adult },
      params: { id: reward.id },
    });
    const own = redemptionSchema.parse(await response.json());
    expect([...bodies().keys()]).toEqual([joDetails]);

    queued.length = 0;
    await call(approve, "POST", `/api/v1/redemptions/${own.id}/approve`, {
      principal: seed.adult,
      params: { id: own.id },
    });
    expect(queued).toEqual([]);
  });
});
