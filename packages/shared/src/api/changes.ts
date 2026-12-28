// changes.ts: change notices (SPEC Section 4.4): what a committed write tells every open client, over the SSE stream
// at /api/v1/stream. A notice names the entities that changed and, when they fit, the ids.

import * as z from "zod";

/** The entities a notice can name. The first element of every query key on the client is one of these. */
export const CHANGE_ENTITIES = [
  "household",
  "member",
  "calendar",
  "event",
  "device",
  "member_rule",
  "countdown",
  "outbound_feed",
  "weather",
  "list",
  "list_item",
  "product",
  "store",
  "meal_slot",
  "recipe",
  "meal_entry",
  "meal_template",
  "dashboard",
  "chore",
  "points",
  "routine",
  "photo",
  "album",
  "immich",
  "reward",
  "redemption",
  "habit",
  "inbox",
  "ai",
  "ai_import",
  "update",
  "list_sync",
  "recipe_box_import",
  "link",
  "upload",
  "budget",
  "budget_entry",
] as const;

export const changeEntitySchema = z.enum(CHANGE_ENTITIES);

/** What changed: one or more entities, and the ids of the changed records when the notice had room for them. */
export const changeNoticeSchema = z.object({
  entities: z.array(changeEntitySchema).min(1),
  ids: z.array(z.string().min(1)).optional(),
});

/**
 * The SSE event names the stream sends. `hello` opens every stream with the server's build (DSP-9); `changed` carries
 * a notice; `reset` means the server may have missed some; `revoked` tells a display its credential is gone, just
 * before the stream closes.
 */
export const STREAM_EVENTS = {
  hello: "hello",
  changed: "changed",
  reset: "reset",
  revoked: "revoked",
} as const;

/** A `hello` message: the build the server runs, so a page from an older build knows to reload (DSP-9). */
export const streamHelloSchema = z.object({ build: z.string().min(1) });

export type StreamHello = z.infer<typeof streamHelloSchema>;

export type ChangeEntity = z.infer<typeof changeEntitySchema>;

/**
 * A notice as a client reads it: the entities it knows, any others left out. A server newer than the client's bundle
 * names entities the bundle hasn't heard of, and reading the notice strictly dropped it whole, its known entities too
 * (#1351).
 *
 * @param value - The parsed message.
 * @returns The notice with its known entities, or null for one that names none, or isn't a notice.
 */
export function readChangeNotice(value: unknown): ChangeNotice | null {
  const result = z
    .object({ entities: z.array(z.string()), ids: z.array(z.string().min(1)).optional() })
    .safeParse(value);
  if (!result.success) return null;
  const known = new Set<string>(CHANGE_ENTITIES);
  const entities = result.data.entities.filter((entity): entity is ChangeEntity =>
    known.has(entity),
  );
  if (entities.length === 0) return null;
  return result.data.ids === undefined ? { entities } : { entities, ids: result.data.ids };
}
export type ChangeNotice = z.infer<typeof changeNoticeSchema>;
