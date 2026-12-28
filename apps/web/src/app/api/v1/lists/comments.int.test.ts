// comments.int.test.ts: comments on list items through their routes: adding, replaying, reading with the board, and
// deleting, and who may do which.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { listCommentSchema, listsResponseSchema, type ListComment } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, settleNotices, type EventSeed } from "../events/test-support";
import { DELETE as DELETE_COMMENT } from "./[id]/items/[itemId]/comments/[commentId]/route";
import { POST as ADD_COMMENT } from "./[id]/items/[itemId]/comments/route";
import { DELETE as DELETE_ITEM } from "./[id]/items/[itemId]/route";
import { GET as GET_LISTS } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const ID = "0190f3a0-0000-7000-8000-00000000d001";

let seed: EventSeed;
let listId: string;
let lampId: string;
let rugId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  const db = getDb();
  const list = await db.list.create({
    data: { name: "Things to buy", color: "teal", icon: "🏠", type: "generic", sortOrder: 0 },
  });
  listId = list.id;
  const item = (text: string, sortOrder: number) =>
    db.listItem.create({ data: { listId, text, sortOrder }, select: { id: true } });
  lampId = (await item("Large floor lamps", 0)).id;
  rugId = (await item("Dining room rug", 1)).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const add = (principal: Principal, itemId: string, body: unknown) =>
  call(ADD_COMMENT, "POST", `/api/v1/lists/${listId}/items/${itemId}/comments`, {
    principal,
    body,
    params: { id: listId, itemId },
  });
const remove = (principal: Principal, itemId: string, commentId: string) =>
  call(DELETE_COMMENT, "DELETE", `/api/v1/lists/${listId}/items/${itemId}/comments/${commentId}`, {
    principal,
    params: { id: listId, itemId, commentId },
  });

/**
 * An item's comments, as the board carries them.
 *
 * @param itemId - The item.
 * @returns Its comments.
 */
async function commentsOf(itemId: string): Promise<readonly ListComment[]> {
  const response = await call(GET_LISTS, "GET", "/api/v1/lists", { principal: seed.adult });
  const board = listsResponseSchema.parse(await response.json());
  return board.flatMap((list) => list.items).find((item) => item.id === itemId)?.comments ?? [];
}

describe("LST-13: comments on an item", () => {
  it("adds one once however often it's sent, and the board carries it with its item", async () => {
    const body = { id: ID, text: "  https://example.com/lamp is on sale " };
    const created = await add(seed.adult, lampId, body);
    expect(created.status).toBe(201);
    expect(listCommentSchema.parse(await created.json())).toMatchObject({
      id: ID,
      memberId: seed.ids.adult,
      text: "https://example.com/lamp is on sale",
    });
    await settleNotices(seed);
    expect(seed.notices).toContainEqual(
      expect.objectContaining({ entities: ["list_item"], ids: [lampId] }),
    );
    expect((await add(seed.adult, lampId, body)).status).toBe(200);

    expect((await add(seed.child, lampId, { text: "I like it" })).status).toBe(201);
    expect((await commentsOf(lampId)).map((comment) => [comment.memberId, comment.text])).toEqual([
      [seed.ids.adult, "https://example.com/lamp is on sale"],
      [seed.ids.child, "I like it"],
    ]);
    expect(await commentsOf(rugId)).toEqual([]);
  });

  it("refuses an empty one, an id used on another item, and an item that isn't there", async () => {
    expect((await add(seed.adult, lampId, { text: "   " })).status).toBe(400);
    expect((await add(seed.adult, lampId, { text: "x".repeat(2001) })).status).toBe(400);
    const elsewhere = await add(seed.adult, rugId, { id: ID, text: "Again" });
    expect(elsewhere.status).toBe(409);
    expect((await add(seed.adult, seed.ids.adult, { text: "Hello" })).status).toBe(404);
  });

  // A comment is signed, so a display writes none, whatever its toggles say and even with an adult's PIN.
  it("takes comments from people signed in, not from a display or the contributor", async () => {
    for (const principal of [seed.display, seed.elevatedAdmin, seed.contributor]) {
      expect((await add(principal, lampId, { text: "Hello" })).status).toBe(403);
    }
  });

  it("lets a child delete their own comment and an adult anyone's, and a repeat changes nothing", async () => {
    const [theirs, childs] = await commentsOf(lampId);
    if (theirs === undefined || childs === undefined) throw new Error("No comments.");
    expect((await remove(seed.child, lampId, theirs.id)).status).toBe(403);
    expect((await remove(seed.display, lampId, childs.id)).status).toBe(403);
    expect((await remove(seed.child, rugId, childs.id)).status).toBe(404);
    expect((await remove(seed.child, lampId, childs.id)).status).toBe(204);
    expect((await remove(seed.child, lampId, childs.id)).status).toBe(204);
    expect((await commentsOf(lampId)).map((comment) => comment.id)).toEqual([theirs.id]);

    const again = await add(seed.child, lampId, { text: "Really" });
    const { id } = listCommentSchema.parse(await again.json());
    expect((await remove(seed.adult, lampId, id)).status).toBe(204);
    // An add replayed after its delete doesn't bring the comment back.
    expect((await add(seed.child, lampId, { id, text: "Really" })).status).toBe(409);
    const audit = await getDb().auditLog.findMany({
      where: { action: "list_item_comment.delete" },
      select: { entityId: true, diff: true },
    });
    expect(audit).toHaveLength(2);
    expect(JSON.stringify(audit)).not.toContain("Really");
  });

  it("refuses a comment on a deleted item", async () => {
    await call(DELETE_ITEM, "DELETE", `/api/v1/lists/${listId}/items/${rugId}`, {
      principal: seed.adult,
      params: { id: listId, itemId: rugId },
    });
    expect((await add(seed.adult, rugId, { text: "Too late" })).status).toBe(404);
  });
});
