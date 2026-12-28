// offline-writes-lists.test.ts: list writes against a stubbed network: queueing and replay in order with keys,
// refusals, a create then an edit, restored writes, waiting checks, comments, and item bodies holding decoded due days.

import { dehydrate, hydrate, onlineManager, type QueryClient } from "@tanstack/react-query";
import { IDEMPOTENCY_KEY_HEADER, PROBLEM_CONTENT_TYPE, Temporal, type List } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "./query-client";
import { deserializeCache, serializeCache } from "./offline-cache";
import { applyPendingListWrites, type ListWriteVariables } from "./offline-lists";
import { isOfflineWrite, listPendingWrites, runOfflineWrite } from "./offline-writes";
import { itemPatchBody, LIST_WRITES, newItemBody } from "./offline-writes-lists";
import { queryKeys } from "./query-keys";

const LIST = "0190f3a0-0000-7000-8000-0000000000a1";
const ITEM = "0190f3a0-0000-7000-8000-0000000000b1";

const BOARD: List[] = [
  {
    id: LIST,
    name: "Grocery",
    color: "lime",
    icon: "🛒",
    type: "grocery",
    isDefaultGrocery: true,
    sortOrder: 0,
    uncheckedCount: 0,
    items: [],
  },
];

// The item the server answers with.
const saved = (extra: Record<string, unknown> = {}) => ({
  id: ITEM,
  listId: LIST,
  text: "Milk",
  quantity: null,
  unit: null,
  category: "dairy_eggs",
  assigneeIds: [],
  assigneeId: null,
  checked: false,
  checkedAt: null,
  sortOrder: 0,
  recipeIds: [],
  dueDate: null,
  dueTime: null,
  note: null,
  ...extra,
});

let client: QueryClient;
let requests: { method: string; url: string; key: string | null; body: unknown }[];
let answer: (method: string, url: string) => Response;

beforeEach(() => {
  client = createQueryClient();
  client.mount();
  client.setQueryData(queryKeys.lists.board, BOARD);
  requests = [];
  answer = (method) =>
    method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(saved());
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      const method = init.method ?? "GET";
      if (method === "GET") return Promise.resolve(Response.json(BOARD));
      requests.push({
        method,
        url,
        key: new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER),
        body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
      });
      return Promise.resolve(answer(method, url));
    }),
  );
  onlineManager.setOnline(false);
});

afterEach(() => {
  client.unmount();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  client.clear();
});

const add = (key: string, id = ITEM) =>
  runOfflineWrite(client, LIST_WRITES.createItem, {
    idempotencyKey: key,
    listId: LIST,
    body: { id, text: "Milk", quantity: null, unit: null },
  });

describe("queued list writes", () => {
  it("LST-7: queue offline and replay in order with their keys, building each request from its variables", async () => {
    expect(await add("k1")).toBe("queued");
    await runOfflineWrite(client, LIST_WRITES.updateItem, {
      idempotencyKey: "k2",
      listId: LIST,
      itemId: ITEM,
      body: { checked: true },
    });
    await runOfflineWrite(client, LIST_WRITES.clearChecked, {
      idempotencyKey: "k3",
      listId: LIST,
      itemIds: [ITEM],
    });
    expect(requests).toEqual([]);
    answer = (method, url) =>
      url.endsWith("clear-checked")
        ? Response.json({ clearedIds: [ITEM] })
        : Response.json(
            saved(method === "PATCH" ? { checked: true, checkedAt: "2032-02-11T12:00:00Z" } : {}),
          );
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(3);
    });
    expect(requests.map((request) => [request.method, request.url, request.key])).toEqual([
      ["POST", `/api/v1/lists/${LIST}/items`, "k1"],
      ["PATCH", `/api/v1/lists/${LIST}/items/${ITEM}`, "k2"],
      ["POST", `/api/v1/lists/${LIST}/clear-checked`, "k3"],
    ]);
    expect(requests[1]?.body).toEqual({ checked: true });
    expect(requests[2]?.body).toEqual({ itemIds: [ITEM] });
  });

  // #619's review: a write queued by an older bundle names its person in the one-person `assigneeId`, which the server
  // still reads. Rewriting the body would change its idempotency fingerprint (the body's text), so a retry of a write
  // the server already stored would be refused as `idempotency_mismatch` and dropped.
  it("LST-2: sends a write queued with the one-person field exactly as it was queued", async () => {
    const person = "0190f3a0-0000-7000-8000-0000000000c1";
    const create = { id: ITEM, text: "Milk", quantity: null, unit: null, assigneeId: null };
    const patch = { assigneeId: person };
    await runOfflineWrite(client, LIST_WRITES.createItem, {
      idempotencyKey: "k-old-1",
      listId: LIST,
      body: create,
    });
    await runOfflineWrite(client, LIST_WRITES.updateItem, {
      idempotencyKey: "k-old-2",
      listId: LIST,
      itemId: ITEM,
      body: patch,
    });
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    expect(requests.map((request) => request.body)).toEqual([create, patch]);
  });

  it("LST-7: drops a write the server refuses and runs the next", async () => {
    void runOfflineWrite(client, LIST_WRITES.deleteItem, {
      idempotencyKey: "k4",
      listId: LIST,
      itemId: ITEM,
    }).catch(() => undefined);
    void add("k5");
    answer = (method) =>
      method === "DELETE"
        ? new Response(JSON.stringify({ type: "about:blank", title: "Not found", status: 404 }), {
            status: 404,
            headers: { "Content-Type": PROBLEM_CONTENT_TYPE },
          })
        : Response.json(saved());
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests.map((request) => request.method)).toEqual(["DELETE", "POST"]);
    });
  });

  it("LST-7: replays a create and then an edit of the same item, and merges the server's answer into the board", async () => {
    await add("k6");
    await runOfflineWrite(client, LIST_WRITES.updateItem, {
      idempotencyKey: "k7",
      listId: LIST,
      itemId: ITEM,
      body: { text: "Oat milk" },
    });
    answer = (method) => Response.json(saved(method === "PATCH" ? { text: "Oat milk" } : {}));
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    await vi.waitFor(() => {
      const board = client.getQueryData<List[]>(queryKeys.lists.board);
      expect(board?.[0]?.items.map((row) => row.text)).toEqual(["Oat milk"]);
    });
  });

  it("LST-7: shows writes restored after a reload in the overlay", async () => {
    await add("k8");
    const text = serializeCache({
      timestamp: 1,
      buster: "1",
      clientState: dehydrate(client, {
        shouldDehydrateMutation: (mutation) => isOfflineWrite(mutation),
      }),
    });
    const after = createQueryClient();
    hydrate(after, deserializeCache(text).clientState);
    const writes = listPendingWrites<ListWriteVariables>(after).filter(
      (write) => write.key[1] === "list_item",
    );
    const [grocery] = applyPendingListWrites(
      BOARD,
      writes,
      Temporal.Instant.from("2032-02-11T12:00:00Z"),
    );
    expect(grocery?.items.map((row) => [row.text, row.pending])).toEqual([["Milk", true]]);
    after.clear();
  });

  // A refetch while a check waits answers the server's older copy; the overlay keeps the check.
  it("LST-7: never flips a waiting check back when the board refetches", async () => {
    const [cached] = BOARD;
    if (cached === undefined) throw new Error("The board has the Grocery list.");
    client.setQueryData<List[]>(queryKeys.lists.board, [
      { ...cached, items: [saved() as List["items"][number]], uncheckedCount: 1 },
    ]);
    await runOfflineWrite(client, LIST_WRITES.updateItem, {
      idempotencyKey: "k9",
      listId: LIST,
      itemId: ITEM,
      body: { checked: true },
    });
    const board = client.getQueryData<List[]>(queryKeys.lists.board) ?? [];
    const writes = listPendingWrites<ListWriteVariables>(client);
    const [grocery] = applyPendingListWrites(
      board,
      writes,
      Temporal.Instant.from("2032-02-11T12:00:00Z"),
    );
    expect(grocery?.items[0]).toMatchObject({ checked: true, pending: true });
  });
});

describe("queued comments", () => {
  const COMMENT = "0190f3a0-0000-7000-8000-0000000000d1";
  const ME = "0190f3a0-0000-7000-8000-0000000000c1";
  const comments = () =>
    client
      .getQueryData<List[]>(queryKeys.lists.board)?.[0]
      ?.items[0]?.comments?.map((comment) => comment.id);

  // The server gets the text and the id alone: it names the author itself, so a browser can't write as someone else.
  it("LST-13: replay an add and a delete, and keep the board's comments in step with each answer", async () => {
    answer = (method, url) =>
      method === "DELETE"
        ? new Response(null, { status: 204 })
        : url.endsWith("/comments")
          ? Response.json(
              {
                id: COMMENT,
                memberId: ME,
                text: "The brass one",
                createdAt: "2031-03-01T10:00:00Z",
                links: [],
              },
              { status: 201 },
            )
          : Response.json(saved());
    await add("k1");
    await runOfflineWrite(client, LIST_WRITES.addComment, {
      idempotencyKey: "k2",
      listId: LIST,
      itemId: ITEM,
      memberId: ME,
      body: { id: COMMENT, text: "The brass one" },
    });
    // The board isn't refetched here, so what it shows is what each answer put there.
    vi.spyOn(client, "invalidateQueries").mockResolvedValue();
    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await vi.waitFor(() => {
      expect(comments()).toEqual([COMMENT]);
    });
    await runOfflineWrite(client, LIST_WRITES.deleteComment, {
      idempotencyKey: "k3",
      listId: LIST,
      itemId: ITEM,
      commentId: COMMENT,
    });
    await vi.waitFor(() => {
      expect(comments()).toEqual([]);
    });
    const path = `/api/v1/lists/${LIST}/items/${ITEM}/comments`;
    expect(requests.slice(1)).toEqual([
      { method: "POST", url: path, key: "k2", body: { id: COMMENT, text: "The brass one" } },
      { method: "DELETE", url: `${path}/${COMMENT}`, key: "k3", body: undefined },
    ]);
  });
});

describe("item bodies", () => {
  // Guards #402: a due day from the item editor made the write throw before it queued, since the bodies hold decoded
  // dates, which a plain parse reads as wire text and refuses; and a note must survive the encode the fix added.
  it("LST-8: build a to-do's body with its due day, time, and note as decoded values", () => {
    const day = Temporal.PlainDate.from("2032-02-12");
    const body = newItemBody({
      text: "  Call the plumber ",
      quantity: null,
      unit: null,
      dueDate: day,
      dueTime: "09:30",
      note: "Ask about the boiler",
    });
    expect(body.text).toBe("Call the plumber");
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.dueDate?.equals(day)).toBe(true);
    const patch = itemPatchBody({ dueDate: day, dueTime: null });
    expect(patch.dueDate?.equals(day)).toBe(true);
    expect(itemPatchBody({ dueDate: null })).toEqual({ dueDate: null });
    expect(itemPatchBody({ note: "  Bring the ladder " })).toEqual({ note: "Bring the ladder" });
    expect(itemPatchBody({ note: null })).toEqual({ note: null });
  });

  it("LST-8: refuse what the API would", () => {
    expect(() => newItemBody({ text: " ", quantity: null, unit: null })).toThrow();
    expect(() => itemPatchBody({ dueTime: "9:30 in the morning" })).toThrow();
  });
});
