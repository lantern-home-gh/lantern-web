// export.int.test.ts: GET /api/v1/lists/:id/export: 401 without credentials; every role and a display get the list as
// text or Markdown in the household's words, as a file when asked; 400 for a bad format; 404 once deleted.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { GET } from "./[id]/export/route";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;
let listId: string;

beforeAll(async () => {
  seed = await seedHousehold();
  const list = await getDb().list.create({
    data: {
      name: "Grocery",
      color: "lime",
      icon: "🛒",
      type: "grocery",
      isDefaultGrocery: true,
      sortOrder: 0,
    },
  });
  listId = list.id;
  await getDb().listItem.create({
    data: {
      listId,
      text: "milk",
      quantity: 2,
      unit: "cup",
      category: "dairy_eggs",
      sortOrder: 1,
      assignees: { create: [{ memberId: seed.ids.adult }] },
    },
  });
  await getDb().listItem.create({
    data: { listId, text: "bananas", quantity: 6, category: "produce", sortOrder: 2 },
  });
});

afterAll(async () => {
  await getDb().$disconnect();
});

const get = (query: string, principal = seed.adult, id = listId) =>
  call(GET, "GET", `/api/v1/lists/${id}/export${query}`, { principal, params: { id } });

describe("GET /api/v1/lists/:id/export", () => {
  it("answers 401 without credentials, every role but the contributor and a display 200, and the contributor 403", async () => {
    expect(
      (await call(GET, "GET", `/api/v1/lists/${listId}/export`, { params: { id: listId } })).status,
    ).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await get("", principal)).status).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect((await get("", seed.contributor)).status).toBe(403);
  });

  it("LST-6: writes text by default, with the aisles' and units' names", async () => {
    const response = await get("");
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBeNull();
    expect(await response.text()).toBe(
      "Grocery\n\nFruit and vegetables:\n• 6 bananas\n\nDairy and eggs:\n• 2 cups milk (Sam)\n",
    );
  });

  it("LST-6: writes Markdown, as a file when asked", async () => {
    const response = await get("?format=markdown&download=true");
    expect(response.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe(
      "attachment; filename*=UTF-8''Grocery.md",
    );
    expect(await response.text()).toContain("- [ ] 2 cups milk (Sam)");
  });

  // A to-do for several people names each one, a deactivated member too: the to-do is still theirs.
  it("LST-8: names everyone a to-do is for", async () => {
    const db = getDb();
    const pat = await db.member.create({
      data: { name: "Pat", color: "rose", role: "adult", active: false },
    });
    const jobs = await db.list.create({
      data: { name: "Jobs", color: "sky", icon: "✅", type: "todo", sortOrder: 2 },
    });
    await db.listItem.create({
      data: {
        listId: jobs.id,
        text: "Plan the party",
        sortOrder: 0,
        assignees: { create: [{ memberId: seed.ids.admin }, { memberId: pat.id }] },
      },
    });
    const line = (await (await get("", seed.adult, jobs.id)).text()).split("\n")[2];
    expect(line).toMatch(/^• Plan the party \((Jo, Pat|Pat, Jo)\)$/);
  });

  // Due times follow the household's clock, not its locale's: they read "6:30 PM" in en-US even on 24 hours (#1372).
  it("LST-8: writes a to-do's due time on the household's clock", async () => {
    const db = getDb();
    const errands = await db.list.create({
      data: { name: "Errands", color: "sky", icon: "✅", type: "todo", sortOrder: 3 },
    });
    await db.listItem.create({
      data: {
        listId: errands.id,
        text: "Book the vet",
        sortOrder: 0,
        dueDate: new Date("2025-10-24T00:00:00Z"),
        dueTime: "18:30",
      },
    });
    const line = async () => (await (await get("", seed.adult, errands.id)).text()).split("\n")[2];
    await db.household.updateMany({ data: { locale: "en-US", timeFormat: "h24" } });
    expect(await line()).toBe("• Book the vet, due Fri, Oct 24, 18:30");
    await db.household.updateMany({ data: { locale: "en-GB", timeFormat: "h12" } });
    expect(await line()).toMatch(/^• Book the vet, due Fri 24 Oct, 6:30\spm$/i);
    await db.household.updateMany({ data: { locale: "en-GB", timeFormat: "h12" } });
  });

  it("answers 400 for a bad format and 404 once the list is deleted", async () => {
    expect((await get("?format=pdf")).status).toBe(400);
    const gone = await getDb().list.create({
      data: {
        name: "Gone",
        color: "rose",
        icon: "🎁",
        type: "generic",
        sortOrder: 1,
        deletedAt: new Date(),
      },
    });
    expect((await get("", seed.adult, gone.id)).status).toBe(404);
  });
});
