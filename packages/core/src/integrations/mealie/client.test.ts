// client.test.ts: the Mealie target against the fake: the household's shopping lists, a list's items, each write, an
// add Mealie merges, and each way a call fails.

import { describe, expect, it } from "vitest";
import { createMealieTarget } from "./client";
import { fakeMealie } from "./test-support";

const CONNECTION = { address: "http://mealie.local:9000/", token: "mealie-token" };

/**
 * The code a failed call threw.
 *
 * @param call - The call.
 * @returns Its error's code.
 */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown as { code?: string },
  );
  return error?.code;
}

describe("the Mealie target", () => {
  it("LST-6: lists the household's shopping lists by name, every one on one page", async () => {
    const mealie = fakeMealie({
      lists: [
        { id: "list-1", name: "Groceries" },
        { id: "list-2", name: "Costco" },
      ],
    });
    const target = createMealieTarget(CONNECTION, { fetch: mealie.fetch });
    expect(await target.lists()).toEqual([
      { id: "list-2", name: "Costco" },
      { id: "list-1", name: "Groceries" },
    ]);
    expect(mealie.state.requests[0]?.path).toBe("/api/households/shopping/lists?perPage=-1");
  });

  it("LST-6: reads a list's items by their notes, a food's by Mealie's words, and checked as done", async () => {
    const mealie = fakeMealie({
      items: [
        { id: "a", shoppingListId: "list-1", note: "2 l Milk", quantity: 0, checked: false },
        {
          id: "b",
          shoppingListId: "list-1",
          note: "",
          display: "1 Onion",
          quantity: 1,
          checked: true,
        },
      ],
    });
    const target = createMealieTarget(
      { ...CONNECTION, address: "http://mealie.local:9000/api" },
      { fetch: mealie.fetch },
    );
    expect(await target.items("list-1")).toEqual([
      { id: "a", summary: "2 l Milk", done: false },
      { id: "b", summary: "1 Onion", done: true },
    ]);
  });

  it("LST-6: adds a note with its id, sends an edit whole, deletes, and answers a merged add with the item it joined", async () => {
    const mealie = fakeMealie();
    const target = createMealieTarget(CONNECTION, { fetch: mealie.fetch });
    expect(await target.add("list-1", "6 Eggs")).toBe("item-1");
    // Mealie merges an item with the same note: the answer names the one already there.
    expect(await target.add("list-1", "6 Eggs")).toBe("item-1");
    await target.update("list-1", "item-1", { summary: "12 Eggs", done: true });
    expect(mealie.state.items).toEqual([
      { id: "item-1", shoppingListId: "list-1", note: "12 Eggs", quantity: 0, checked: true },
    ]);
    await target.remove("list-1", "item-1");
    expect(mealie.state.items).toEqual([]);
    expect(
      mealie.state.requests.slice(2).map(({ method, path, body }) => ({ method, path, body })),
    ).toEqual([
      {
        method: "PUT",
        path: "/api/households/shopping/items/item-1",
        body: { shoppingListId: "list-1", note: "12 Eggs", quantity: 0, checked: true },
      },
      { method: "DELETE", path: "/api/households/shopping/items/item-1", body: undefined },
    ]);
  });

  it("LST-6: answers a refused token, a missing list, a server error, and an unreadable answer with their codes", async () => {
    const mealie = fakeMealie();
    const target = (token = "mealie-token") =>
      createMealieTarget({ ...CONNECTION, token }, { fetch: mealie.fetch });
    expect(await codeOf(target("wrong").lists())).toBe("sync_unauthorized");
    expect(await codeOf(target().items("gone"))).toBe("sync_not_found");
    mealie.state.failWith = 502;
    expect(await codeOf(target().lists())).toBe("sync_unreachable");
    mealie.state.failWith = 422;
    expect(await codeOf(target().add("list-1", "Milk"))).toBe("sync_bad_response");
    const odd = createMealieTarget(CONNECTION, {
      fetch: () => Promise.resolve(Response.json({ data: [] })),
    });
    expect(await codeOf(odd.lists())).toBe("sync_bad_response");
  });
});
