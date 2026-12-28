// rewards.spec.ts: the Rewards screen on the runtime image: a child's reward asked for on a display, credited to the
// column tapped, and an adult approving it there after a PIN, then marking it given.

// Along the way: what a reward they can't afford yet says, and the rail's badge while a request waits.

import { expect, test, type APIRequestContext } from "@playwright/test";
import { E2E_BASE_URL, expectOnDisplay, pairDisplay } from "./display.ts";
import { E2E_ADMIN, E2E_AUTH } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin, viewport: { width: 1440, height: 900 } });

/**
 * Adds a reward through the API.
 *
 * @param request - A request context signed in as the admin.
 * @param body - The reward.
 * @returns Its id.
 */
async function addReward(
  request: APIRequestContext,
  body: Record<string, unknown>,
): Promise<string> {
  const response = await request.post("/api/v1/rewards", { data: body });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

test("RWD-4: a display asks for a reward for the column tapped, and an adult approves it there after a PIN", async ({
  browser,
}) => {
  const admin = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: E2E_AUTH.admin });
  const members = (await (await admin.request.get("/api/v1/members")).json()) as {
    id: string;
    name: string;
  }[];
  const kit = members.find((member) => member.name === "Kit")?.id ?? "";
  // Enough for the dessert, not for the trip, whatever Kit had before.
  const before = (
    (await (await admin.request.get(`/api/v1/members/${kit}/balance`)).json()) as {
      balance: number;
    }
  ).balance;
  const bonus = 25 - before;
  if (bonus !== 0) {
    const adjusted = await admin.request.post("/api/v1/points/adjustments", {
      data: { memberId: kit, delta: bonus, note: "Rewards E2E" },
    });
    expect(adjusted.status(), await adjusted.text()).toBe(201);
  }
  const made = [
    await addReward(admin.request, { title: "Dessert pick E2E", emoji: "🍨", cost: 15 }),
    await addReward(admin.request, {
      title: "Big trip E2E",
      emoji: "🤸",
      cost: 120,
      memberIds: [kit],
    }),
  ];
  const display = await pairDisplay(browser, "Rewards E2E", { width: 1920, height: 1080 });
  try {
    const wall = await display.newPage();
    await wall.goto("/display/chores/rewards");
    const column = wall.getByRole("region", { name: "Kit", exact: true });
    await expect(column.getByText("25 stars")).toBeAttached();

    const trip = column.getByRole("article", { name: "Big trip E2E" });
    await expect(trip.getByRole("button", { name: "Request" })).toBeDisabled();
    await expect(trip).toContainText("95 more stars");

    await column
      .getByRole("article", { name: "Dessert pick E2E" })
      .getByRole("button", { name: "Request" })
      .click();
    await expectOnDisplay(wall);
    await expect(column.getByRole("article", { name: "Dessert pick E2E" })).toContainText(
      "Requested",
    );

    // Asked for Kit, the column tapped, and nothing spent until an adult approves.
    const waiting = (await (
      await admin.request.get("/api/v1/redemptions?status=requested")
    ).json()) as {
      id: string;
      memberId: string;
      rewardId: string;
    }[];
    expect(waiting.find((redemption) => redemption.rewardId === made[0])?.memberId).toBe(kit);
    // The rail's Chores tab, which Rewards is under, says requests wait (RWD-4's in-app badge, #1212).
    await expect(
      wall
        .getByRole("navigation")
        .getByRole("link", { name: /^Chores, \d+ reward requests? waiting$/ }),
    ).toBeVisible();

    // An adult answers on the display after their PIN: the admin's avatar, then the pad.
    await wall.getByRole("button", { name: "Approve Kit: Dessert pick E2E" }).click();
    const unlock = wall.getByRole("dialog", { name: "Who's unlocking?" });
    await unlock.getByRole("button", { name: E2E_ADMIN.name }).click();
    for (const digit of E2E_ADMIN.pin) {
      await wall.getByRole("button", { name: digit, exact: true }).click();
    }
    await wall.getByRole("button", { name: "Unlock", exact: true }).click();
    await expectOnDisplay(wall);
    await expect(column.getByText("10 stars")).toBeAttached();
    // Still unlocked, it's handed over without asking again.
    await wall.getByRole("button", { name: "Mark Kit: Dessert pick E2E as given" }).click();
    await expect(
      wall.getByRole("button", { name: "Mark Kit: Dessert pick E2E as given" }),
    ).toBeHidden();
  } finally {
    for (const id of made) await admin.request.delete(`/api/v1/rewards/${id}`);
    await display.close();
    await admin.close();
  }
});
