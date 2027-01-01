// storage.test.ts: what an admin sees of the storage on each kind of install: a hosted household its limit and never a
// disk, on the free plan too, and a self-hosted one its disk, with the limit beside it where it set one.

import {
  householdSchema,
  storageUsageSchema,
  type MeResponse,
  type Plan,
  type StorageLimit,
  type StorageUsage,
} from "@app/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { queryKeys } from "@/lib/query-keys";
import en from "../../../../../messages/en.json";
import { StorageScreen, StorageWarning } from "./storage";

const NONE = { count: 0, bytes: 0 };
/** A self-hosted install's disk, with room. */
const DISK: StorageUsage = storageUsageSchema.parse({
  photos: [{ source: "immich", count: 7, bytes: 3_000_000 }],
  backups: { count: 1, bytes: 6_000_000 },
  disk: { freeBytes: 600_000_000, totalBytes: 1_000_000_000, usedPercent: 40 },
  warningPercent: 90,
  warning: false,
});
/** A limit nearly used up, mostly by family photos. */
const LIMIT: StorageLimit = {
  totalBytes: 1_000_000_000,
  usedBytes: 950_000_000,
  usedPercent: 95,
  warning: true,
  uploads: {
    family: { count: 300, bytes: 900_000_000 },
    waiting: { count: 2, bytes: 40_000_000 },
    recipes: { count: 5, bytes: 10_000_000 },
    avatars: NONE,
  },
};
const HOSTED: StorageUsage = { ...DISK, disk: null, limit: LIMIT };
const ADMIN = { member: { role: "admin" } } as MeResponse;

/**
 * Renders part of the screen with the household and its storage already read.
 *
 * @param element - What to render.
 * @param usage - What the storage route answered.
 * @param plan - The household's plan.
 * @returns The markup, its quotes as people read them.
 */
function render(element: ReactElement, usage: StorageUsage, plan: Plan): string {
  const client = new QueryClient();
  client.setQueryData(queryKeys.storage, usage);
  client.setQueryData(queryKeys.me, ADMIN);
  client.setQueryData(queryKeys.household, {
    ...householdSchema.parse({
      id: "01890a5d-ac96-774b-bcce-b302099a8057",
      name: "The Testers",
      timezone: "America/New_York",
      locale: "en-US",
      timeFormat: "h12",
      weekStart: 0,
      units: "imperial",
      location: null,
      settings: {},
    }),
    plan,
    upgradeUrl: plan === "free" ? "https://my.example.com/account" : null,
  });
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en-US",
      timeZone: "America/New_York",
      messages: en,
      children: createElement(QueryClientProvider, { client, children: element }),
    }),
  ).replaceAll("&#x27;", "'");
}

const screen = (usage: StorageUsage, plan: Plan) =>
  render(createElement(StorageScreen, { me: ADMIN }), usage, plan);
const topBar = (usage: StorageUsage) =>
  render(createElement(StorageWarning, { isAdmin: true }), usage, "self");

describe("StorageScreen", () => {
  it("PHO-6: shows a hosted household what uploads take and how to make room, and no disk", () => {
    const page = screen(HOSTED, "full");
    expect(page).toContain("95% used by uploaded photos");
    expect(page).toContain("50 MB left of 1 GB");
    for (const text of ["Photos your family sent", "300 photos", "900 MB", "Recipe photos"]) {
      expect(page).toContain(text);
    }
    // A kind nobody uploaded isn't listed.
    expect(page).not.toContain("People's pictures");
    expect(page).toContain("decline a photo under Sent by family");
    expect(page).not.toContain("Lantern Full");
    expect(page).not.toMatch(/disk/i);
  });

  it("HOST-1: sends nobody on the free plan to the family photos they can't open", () => {
    const page = screen(HOSTED, "free");
    expect(page).not.toContain("decline a photo under Sent by family");
    expect(page).toContain("Remove a person's picture or a recipe's photo");
    expect(page).toContain("To hide or decline them, you need Lantern Full");
    expect(page).toContain("Upgrade to Lantern Full");

    const own = { ...LIMIT, uploads: { ...LIMIT.uploads, family: NONE, waiting: NONE } };
    expect(screen({ ...HOSTED, limit: own }, "free")).not.toContain("Lantern Full");
  });

  it("PHO-6: shows a self-hosted install its disk, and its limit too where it set one", () => {
    const page = screen(DISK, "self");
    expect(page).toContain("40% of the disk used");
    expect(page).toContain("Photos from Immich");
    expect(page).not.toContain("uploaded photos");
    const both = screen({ ...DISK, limit: LIMIT }, "self");
    expect(both).toContain("40% of the disk used");
    expect(both).toContain("95% used by uploaded photos");
    expect(screen({ ...DISK, disk: null }, "self")).toContain("can't read how full the disk is");
  });

  it("PHO-2: says how the move to the storage bucket stands, only where one is set", () => {
    expect(screen(DISK, "self")).not.toMatch(/bucket/i);
    const waiting = screen({ ...DISK, bucket: { waiting: 1, error: null } }, "self");
    expect(waiting).toContain("1 photo is waiting to move.");
    expect(waiting).not.toContain('role="alert"');
    const refused = screen({ ...DISK, bucket: { waiting: 2, error: "s3_unauthorized" } }, "self");
    expect(refused).toContain("refused Lantern's key. Check APP_S3_ACCESS_KEY_ID");
    expect(refused).toContain("Lantern keeps trying.");
    // A code from a newer server.
    const unknown = screen({ ...HOSTED, bucket: { waiting: 2, error: "s3_new" } }, "full");
    expect(unknown).toContain("couldn't move at least one photo");
  });
});

describe("StorageWarning", () => {
  it("PHO-6: warns of the limit, and of the disk first when both are nearly full", () => {
    expect(topBar(DISK)).toBe("");
    expect(topBar(HOSTED)).toContain("Photo storage 95% full");
    const full = { freeBytes: 0, totalBytes: 1000, usedPercent: 100 };
    const both = topBar({ ...DISK, disk: full, warning: true, limit: LIMIT });
    expect(both).toContain("Disk 100% full");
    expect(both).not.toContain("Photo storage");
  });
});
