// device-arrangement.test.ts: reading and writing this device's own layouts of Home's cards, one per member, with
// their scale, and the lists of cards an earlier version kept.

import { DASHBOARD_CARDS, layoutCards, type DashboardEntry } from "@app/shared";
import { describe, expect, it } from "vitest";
import { deviceArrangementFrom, deviceLayoutFrom, keptWith } from "./device-arrangement";

const ALEX = "0190a0b4-0000-7000-8000-000000000001";
const SAM = "0190a0b4-0000-7000-8000-000000000002";

const phone: DashboardEntry[] = [
  { card: "chores", visible: true },
  { card: "agenda", visible: true },
  { card: "photos", visible: false },
];

describe("deviceArrangementFrom", () => {
  // A card the arrangement doesn't list (one added since it was kept) still follows, as on the server.
  it("reads a member's arrangement, complete and placed", () => {
    const cards = deviceArrangementFrom(keptWith(null, ALEX, phone), ALEX);
    expect(cards).toEqual(layoutCards(phone));
    expect(cards).toHaveLength(DASHBOARD_CARDS.length);
    expect(new Set(cards?.map((entry) => entry.card))).toEqual(new Set(DASHBOARD_CARDS));
  });

  // A computer two people sign in on keeps one for each; neither sees the other's.
  it("reads only the signed-in member's", () => {
    const kept = keptWith(null, ALEX, phone);
    expect(deviceArrangementFrom(kept, SAM)).toBeNull();
  });

  // Nothing kept, or text another version or a damaged store left, means Home shows the server's, never throws.
  it("reads nothing kept, or text that isn't arrangements, as none", () => {
    expect(deviceArrangementFrom(null, ALEX)).toBeNull();
    expect(deviceArrangementFrom("not json", ALEX)).toBeNull();
    expect(deviceArrangementFrom(JSON.stringify([phone]), ALEX)).toBeNull();
    expect(deviceArrangementFrom(JSON.stringify({ [ALEX]: "chores" }), ALEX)).toBeNull();
    expect(deviceArrangementFrom(JSON.stringify({ [ALEX]: { scale: 120 } }), ALEX)).toBeNull();
  });
});

describe("deviceLayoutFrom", () => {
  // #1798: a list of cards kept before the grid reads as the columns it showed, at 100%.
  it("DASH-2: reads a list an earlier version kept as its layout at 100%", () => {
    expect(deviceLayoutFrom(JSON.stringify({ [ALEX]: phone }), ALEX)).toEqual({
      cards: layoutCards(phone),
      scale: 100,
    });
  });

  it("DASH-2: keeps a layout's places and scale, and reads a scale that doesn't read as 100%", () => {
    const placed: DashboardEntry[] = [
      { card: "agenda", visible: true, column: 1, row: 1, width: 8, height: 6 },
    ];
    const kept = keptWith(null, ALEX, placed, 130);
    expect(deviceLayoutFrom(kept, ALEX)).toEqual({ cards: layoutCards(placed), scale: 130 });
    expect(
      deviceLayoutFrom(JSON.stringify({ [ALEX]: { cards: placed, scale: 7 } }), ALEX)?.scale,
    ).toBe(100);
  });

  it("DASH-2: keeps the scale already kept when a write leaves it out", () => {
    const kept = keptWith(keptWith(null, ALEX, phone, 80), ALEX, phone.slice(0, 1));
    expect(deviceLayoutFrom(kept, ALEX)?.scale).toBe(80);
  });
});

describe("keptWith", () => {
  it("keeps the other members' arrangements when one changes or goes", () => {
    const both = keptWith(keptWith(null, ALEX, phone), SAM, phone.slice(0, 1));
    const alexGone = keptWith(both, ALEX, null);
    expect(deviceArrangementFrom(alexGone, ALEX)).toBeNull();
    expect(deviceArrangementFrom(alexGone, SAM)?.[0]).toMatchObject({
      card: "chores",
      visible: true,
    });
  });

  // The key goes once nobody has one, so the device holds nothing for Home.
  it("keeps nothing once no member has an arrangement", () => {
    expect(keptWith(keptWith(null, ALEX, phone), ALEX, null)).toBeNull();
    expect(keptWith("not json", ALEX, null)).toBeNull();
  });
});
