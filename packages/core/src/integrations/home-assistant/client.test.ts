// client.test.ts: the Home Assistant target against the fake: its to-do lists, a list's items, each action, and each
// way a call fails.

import { describe, expect, it } from "vitest";
import { createHomeAssistantTarget } from "./client";
import { fakeHomeAssistant } from "./test-support";

const CONNECTION = { address: "http://homeassistant.local:8123/", token: "ha-token" };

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

describe("the Home Assistant target", () => {
  it("LST-6: lists the to-do entities alone, by name", async () => {
    const ha = fakeHomeAssistant({
      lists: {
        "todo.shopping_list": { name: "Shopping List", items: [] },
        "todo.chores": { name: "Chores", items: [] },
      },
    });
    const target = createHomeAssistantTarget(CONNECTION, { fetch: ha.fetch });
    expect(await target.lists()).toEqual([
      { id: "todo.chores", name: "Chores" },
      { id: "todo.shopping_list", name: "Shopping List" },
    ]);
    // The trailing slash goes; the token goes as a bearer token.
    expect(ha.state.requests[0]?.path).toBe("/api/states");
  });

  // An address ending in /api once called /api/api/states, which answered 404 and showed as a missing list.
  it("LST-6: an address entered with /api reads the same", async () => {
    const ha = fakeHomeAssistant({
      lists: { "todo.shopping_list": { name: "Shopping List", items: [] } },
    });
    for (const address of [
      "http://homeassistant.local:8123/api",
      "http://homeassistant.local:8123/api/",
    ]) {
      const target = createHomeAssistantTarget({ ...CONNECTION, address }, { fetch: ha.fetch });
      expect(await target.lists()).toEqual([{ id: "todo.shopping_list", name: "Shopping List" }]);
      expect(await target.items("todo.shopping_list")).toEqual([]);
    }
    expect(new Set(ha.state.requests.map((request) => request.path))).toEqual(
      new Set([
        "/api/states",
        "/api/states/todo.shopping_list",
        "/api/services/todo/get_items?return_response",
      ]),
    );
  });

  it("LST-6: reads a list's items, done ones too, through get_items with return_response", async () => {
    const ha = fakeHomeAssistant({
      lists: {
        "todo.shopping_list": {
          name: "Shopping List",
          items: [
            { uid: "a", summary: "Milk", status: "needs_action" },
            { uid: "b", summary: "Eggs", status: "completed" },
          ],
        },
      },
    });
    const target = createHomeAssistantTarget(CONNECTION, { fetch: ha.fetch });
    expect(await target.items("todo.shopping_list")).toEqual([
      { id: "a", summary: "Milk", done: false },
      { id: "b", summary: "Eggs", done: true },
    ]);
    expect(ha.state.requests.at(-1)).toEqual({
      method: "POST",
      path: "/api/services/todo/get_items?return_response",
      body: { entity_id: "todo.shopping_list", status: ["needs_action", "completed"] },
    });
  });

  it("LST-6: adds, renames and completes by uid, and removes by uid", async () => {
    const ha = fakeHomeAssistant({
      lists: {
        "todo.shopping_list": {
          name: "Shopping List",
          // Two items with one name: the uid tells them apart.
          items: [
            { uid: "a", summary: "Milk", status: "needs_action" },
            { uid: "b", summary: "Milk", status: "needs_action" },
          ],
        },
      },
    });
    const target = createHomeAssistantTarget(CONNECTION, { fetch: ha.fetch });
    // Home Assistant doesn't answer an add with the new item's uid.
    expect(await target.add("todo.shopping_list", "2 l Juice")).toBeNull();
    await target.update("todo.shopping_list", "b", { summary: "Oat milk", done: true });
    await target.remove("todo.shopping_list", "a");
    expect(ha.state.lists["todo.shopping_list"]?.items).toEqual([
      { uid: "b", summary: "Oat milk", status: "completed" },
      { uid: "uid-1", summary: "2 l Juice", status: "needs_action" },
    ]);
    expect(ha.state.requests.map((request) => request.body)).toEqual([
      { entity_id: "todo.shopping_list", item: "2 l Juice" },
      { entity_id: "todo.shopping_list", item: "b", rename: "Oat milk", status: "completed" },
      { entity_id: "todo.shopping_list", item: "a" },
    ]);
  });

  it("LST-6: answers a refused token, a missing list, a server error, garbage, and no network with their codes", async () => {
    const ha = fakeHomeAssistant({
      lists: { "todo.shopping_list": { name: "Shopping", items: [] } },
    });
    const target = (token = "ha-token", doFetch: typeof fetch = ha.fetch) =>
      createHomeAssistantTarget({ ...CONNECTION, token }, { fetch: doFetch });
    expect(await codeOf(target("wrong").lists())).toBe("sync_unauthorized");
    expect(await codeOf(target().items("todo.gone"))).toBe("sync_not_found");
    ha.state.failWith = 503;
    expect(await codeOf(target().lists())).toBe("sync_unreachable");
    ha.state.failWith = 400;
    expect(await codeOf(target().lists())).toBe("sync_bad_response");
    const garbage: typeof fetch = () => Promise.resolve(new Response("<html>"));
    expect(await codeOf(target("ha-token", garbage).lists())).toBe("sync_bad_response");
    const wrongShape: typeof fetch = () => Promise.resolve(Response.json({ states: [] }));
    expect(await codeOf(target("ha-token", wrongShape).lists())).toBe("sync_bad_response");
    const offline: typeof fetch = () => Promise.reject(new TypeError("fetch failed"));
    expect(await codeOf(target("ha-token", offline).items("todo.shopping_list"))).toBe(
      "sync_unreachable",
    );
  });
});
