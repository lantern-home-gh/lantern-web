// client.ts: Home Assistant's to-do lists through its REST API with a long-lived token, as a list sync target:
// the `todo.*` entities, and the todo actions get_items, add_item, update_item, and remove_item.

// Calls go through `jsonCaller` (`net/service-call.ts`): the admin's own address, a timeout, a size cap, and no redirects
// (docs/integrations/home-assistant.md).

import * as z from "zod";
import { UnavailableError } from "../../errors";
import { serviceFetch } from "../../net/guarded-fetch";
import { jsonCaller, readAnswer } from "../../net/service-call";
import type { RemoteItem, RemoteList, SyncTarget } from "../../list-sync/target";

const SERVICE = "Home Assistant";

/** A Home Assistant server and a long-lived access token from a user's profile. */
export interface HomeAssistantConnection {
  /** Such as `http://homeassistant.local:8123`; Home Assistant's API is under `/api`. */
  readonly address: string;
  readonly token: string;
}

const statesSchema = z.array(
  z.object({
    entity_id: z.string(),
    attributes: z.object({ friendly_name: z.string().nullish() }).loose().nullish(),
  }),
);

const itemsSchema = z.object({
  service_response: z.record(
    z.string(),
    z.object({
      items: z.array(z.object({ uid: z.string().min(1), summary: z.string(), status: z.string() })),
    }),
  ),
});

/**
 * A Home Assistant server as a sync target.
 *
 * @param connection - The address and token.
 * @param options - The fetch, for tests.
 * @param options.fetch - Defaults to `serviceFetch()`: guarded on a hosted instance.
 * @returns The target, whose list ids are `todo.*` entity ids and item ids the items' uids.
 */
export function createHomeAssistantTarget(
  connection: HomeAssistantConnection,
  options: { readonly fetch?: typeof fetch } = {},
): SyncTarget {
  // Every path below starts with /api, so an address entered with it (as Grocy's and Mealie's may be) loses it rather
  // than calling /api/api/states.
  const call = jsonCaller(
    connection.address
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/api$/, ""),
    { Authorization: `Bearer ${connection.token}` },
    SERVICE,
    options.fetch ?? serviceFetch(),
  );
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => readAnswer(schema, value, SERVICE);

  // A todo action, which answers with the states it changed.
  const action = (name: string, data: Record<string, unknown>) =>
    call(`/api/services/todo/${name}`, { body: data });

  return {
    lists: async (): Promise<RemoteList[]> =>
      parse(statesSchema, await call("/api/states"))
        .filter((state) => state.entity_id.startsWith("todo."))
        .map((state) => ({
          id: state.entity_id,
          name: state.attributes?.friendly_name ?? state.entity_id,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),

    items: async (listId): Promise<RemoteItem[]> => {
      // A list removed from Home Assistant: its state answers 404, plainly, where the action's answer for it is a
      // validation error. Encoded, so an entity id can't reach another path.
      await call(`/api/states/${encodeURIComponent(listId)}`);
      // `return_response` for an action that returns data, which get_items must have or it answers 400.
      const answer = parse(
        itemsSchema,
        await call("/api/services/todo/get_items?return_response", {
          body: { entity_id: listId, status: ["needs_action", "completed"] },
        }),
      );
      const list = answer.service_response[listId];
      if (list === undefined) {
        throw new UnavailableError("Home Assistant has no such list.", "sync_not_found");
      }
      return list.items.map((item) => ({
        id: item.uid,
        summary: item.summary,
        done: item.status === "completed",
      }));
    },

    // add_item answers with the changed states, not the new item, so its uid is read back from the list.
    add: async (listId, summary) => {
      await action("add_item", { entity_id: listId, item: summary });
      return null;
    },

    // `item` takes a uid or a name; a uid, since two items may share a name.
    update: async (listId, id, change) => {
      await action("update_item", {
        entity_id: listId,
        item: id,
        rename: change.summary,
        status: change.done ? "completed" : "needs_action",
      });
    },

    remove: async (listId, id) => {
      await action("remove_item", { entity_id: listId, item: id });
    },
  };
}
