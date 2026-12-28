// client.ts: Mealie's shopping lists through its REST API with a long-lived API token, as a list sync target: the
// household's shopping lists and their items, under `/api/households` from Mealie 2.0.

// Calls go through `jsonCaller` (`net/service-call.ts`): the admin's own address, a timeout, a size cap, and no redirects
// (docs/integrations/mealie.md).

import * as z from "zod";
import { serviceFetch } from "../../net/guarded-fetch";
import { jsonCaller, readAnswer } from "../../net/service-call";
import type { RemoteItem, RemoteList, SyncTarget } from "../../list-sync/target";

const SERVICE = "Mealie";

/** A Mealie server and a token from its user profile's API tokens page. */
export interface MealieConnection {
  /** Such as `http://mealie.local:9000`; Mealie's API is under `/api`. */
  readonly address: string;
  readonly token: string;
}

// Mealie answers in camelCase (its models' alias generator).
const listsSchema = z.object({ items: z.array(z.object({ id: z.string(), name: z.string() })) });

const listSchema = z.object({
  listItems: z.array(
    z.object({
      id: z.string(),
      note: z.string().nullish(),
      display: z.string().nullish(),
      checked: z.boolean(),
    }),
  ),
});

const collectionSchema = z.object({
  createdItems: z.array(z.object({ id: z.string() })).default([]),
  updatedItems: z.array(z.object({ id: z.string() })).default([]),
});

/**
 * A Mealie server as a sync target.
 *
 * @param connection - The address and token.
 * @param options - The fetch, for tests.
 * @param options.fetch - Defaults to `serviceFetch()`: guarded on a hosted instance.
 * @returns The target, whose list and item ids are Mealie's UUIDs.
 */
export function createMealieTarget(
  connection: MealieConnection,
  options: { readonly fetch?: typeof fetch } = {},
): SyncTarget {
  const call = jsonCaller(
    `${connection.address
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/api$/, "")}/api`,
    { Authorization: `Bearer ${connection.token}` },
    SERVICE,
    options.fetch ?? serviceFetch(),
  );
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => readAnswer(schema, value, SERVICE);
  // Ids are Mealie's own, encoded so none reaches another path.
  const item = (itemId: string) => `/households/shopping/items/${encodeURIComponent(itemId)}`;
  // A quantity of 0, so Mealie shows the note alone: the line's text carries Lantern's amount.
  const fields = (listId: string, summary: string, checked: boolean) => ({
    shoppingListId: listId,
    note: summary,
    quantity: 0,
    checked,
  });

  return {
    lists: async (): Promise<RemoteList[]> =>
      // `perPage=-1` answers every list on one page.
      parse(listsSchema, await call("/households/shopping/lists?perPage=-1")).items.sort((a, b) =>
        a.name.localeCompare(b.name),
      ),

    // The list with its items, in one answer; a list that's gone is a 404.
    items: async (listId): Promise<RemoteItem[]> =>
      parse(
        listSchema,
        await call(`/households/shopping/lists/${encodeURIComponent(listId)}`),
      ).listItems.map((entry) => ({
        id: entry.id,
        // Lantern writes only notes; an item for a food reads by Mealie's own words for it.
        summary: entry.note == null || entry.note === "" ? (entry.display ?? "") : entry.note,
        done: entry.checked,
      })),

    // Mealie may merge an add into an item already there with the same text, and then answers with that one.
    add: async (listId, summary) => {
      const answer = parse(
        collectionSchema,
        await call("/households/shopping/items", { body: fields(listId, summary, false) }),
      );
      return answer.createdItems[0]?.id ?? answer.updatedItems[0]?.id ?? null;
    },

    // PUT replaces the item, so it is sent whole: its list, text, quantity, and check.
    update: async (listId, itemId, change) => {
      await call(item(itemId), {
        method: "PUT",
        body: fields(listId, change.summary, change.done),
      });
    },

    remove: async (_listId, itemId) => {
      await call(item(itemId), { method: "DELETE" });
    },
  };
}
