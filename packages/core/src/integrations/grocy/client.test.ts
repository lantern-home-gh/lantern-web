// client.test.ts: the Grocy target against the fake: its shopping lists, a list's rows, each write, and each way a
// call fails.

import { describe, expect, it } from "vitest";
import { createGrocyTarget } from "./client";
import { fakeGrocy } from "./test-support";

const CONNECTION = { address: "http://grocy.local/", token: "grocy-key" };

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

describe("the Grocy target", () => {
  it("LST-6: lists the shopping lists by name, with the key in its header", async () => {
    const grocy = fakeGrocy({
      lists: [
        { id: 1, name: "Shopping list" },
        { id: 2, name: "Hardware" },
      ],
    });
    const target = createGrocyTarget(CONNECTION, { fetch: grocy.fetch });
    expect(await target.lists()).toEqual([
      { id: "2", name: "Hardware" },
      { id: "1", name: "Shopping list" },
    ]);
    expect(grocy.state.requests[0]?.path).toBe("/api/objects/shopping_lists");
  });

  it("LST-6: reads one list's rows by its filter, a product's row by its note, and done as Grocy's 0 or 1", async () => {
    const grocy = fakeGrocy({
      rows: [
        { id: 5, shopping_list_id: 1, product_id: null, note: "2 l Milk", amount: 1, done: 0 },
        { id: 6, shopping_list_id: 1, product_id: 9, note: null, amount: 3, done: 1 },
        { id: 7, shopping_list_id: 2, product_id: null, note: "Nails", amount: 1, done: 0 },
      ],
    });
    // An address given with /api reads the same.
    const target = createGrocyTarget(
      { ...CONNECTION, address: "http://grocy.local/api" },
      { fetch: grocy.fetch },
    );
    expect(await target.items("1")).toEqual([
      { id: "5", summary: "2 l Milk", done: false },
      { id: "6", summary: "", done: true },
    ]);
    expect(grocy.state.requests.at(-1)?.path).toBe(
      "/api/objects/shopping_list?query%5B%5D=shopping_list_id%3D1",
    );
  });

  it("LST-6: adds a note with Grocy's id, edits its note and done, and deletes it", async () => {
    const grocy = fakeGrocy();
    const target = createGrocyTarget(CONNECTION, { fetch: grocy.fetch });
    const id = await target.add("1", "6 Eggs");
    expect(id).toBe("101");
    await target.update("1", "101", { summary: "12 Eggs", done: true });
    expect(grocy.state.rows).toEqual([
      { id: 101, shopping_list_id: 1, product_id: null, note: "12 Eggs", amount: 1, done: 1 },
    ]);
    await target.remove("1", "101");
    expect(grocy.state.rows).toEqual([]);
    expect(grocy.state.requests.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      {
        method: "POST",
        path: "/api/objects/shopping_list",
        body: { shopping_list_id: 1, note: "6 Eggs", amount: 1 },
      },
      { method: "PUT", path: "/api/objects/shopping_list/101", body: { note: "12 Eggs", done: 1 } },
      { method: "DELETE", path: "/api/objects/shopping_list/101", body: undefined },
    ]);
  });

  it("LST-6: answers a refused key, a missing list, a server error, and an unreadable answer with their codes", async () => {
    const grocy = fakeGrocy();
    const target = (token = "grocy-key") =>
      createGrocyTarget({ ...CONNECTION, token }, { fetch: grocy.fetch });
    expect(await codeOf(target("wrong").lists())).toBe("sync_unauthorized");
    expect(await codeOf(target().items("9"))).toBe("sync_not_found");
    grocy.state.failWith = 500;
    expect(await codeOf(target().lists())).toBe("sync_unreachable");
    grocy.state.failWith = 400;
    expect(await codeOf(target().add("1", "Milk"))).toBe("sync_bad_response");
    const odd = createGrocyTarget(CONNECTION, {
      fetch: () => Promise.resolve(Response.json([{ name: "No id" }])),
    });
    expect(await codeOf(odd.lists())).toBe("sync_bad_response");
  });
});
