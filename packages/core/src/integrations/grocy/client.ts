// client.ts: Grocy's shopping lists through its REST API with an API key, as a list sync target: the shopping_lists
// entity, and the shopping_list entity's rows as free-text items.

// Calls go through `jsonCaller` (`net/service-call.ts`): the admin's own address, a timeout, a size cap, and no redirects
// (docs/integrations/grocy.md).

import * as z from "zod";
import { serviceFetch } from "../../net/guarded-fetch";
import { jsonCaller, readAnswer } from "../../net/service-call";
import type { RemoteItem, RemoteList, SyncTarget } from "../../list-sync/target";

const SERVICE = "Grocy";

/** A Grocy server and an API key from its Manage API keys page. */
export interface GrocyConnection {
  /** Such as `http://grocy.local`; Grocy's API is under `/api`. */
  readonly address: string;
  readonly token: string;
}

// Grocy's ids are integers, sent as numbers or, from some databases, as strings.
const id = z.union([z.int(), z.string().regex(/^\d+$/)]).transform(String);

const listsSchema = z.array(z.object({ id, name: z.string() }));

// A row with a product has its own name in Grocy; Lantern writes only notes, so a product's row reads by its note.
const rowsSchema = z.array(
  z.object({
    id,
    note: z.string().nullish(),
    done: z.union([z.int(), z.string(), z.boolean()]).nullish(),
  }),
);

const createdSchema = z.object({ created_object_id: id });

/**
 * A Grocy server as a sync target.
 *
 * @param connection - The address and API key.
 * @param options - The fetch, for tests.
 * @param options.fetch - Defaults to `serviceFetch()`: guarded on a hosted instance.
 * @returns The target, whose list ids are shopping lists' ids and item ids the rows' ids.
 */
export function createGrocyTarget(
  connection: GrocyConnection,
  options: { readonly fetch?: typeof fetch } = {},
): SyncTarget {
  const call = jsonCaller(
    `${connection.address
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/api$/, "")}/api`,
    { "GROCY-API-KEY": connection.token },
    SERVICE,
    options.fetch ?? serviceFetch(),
  );
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => readAnswer(schema, value, SERVICE);
  // Path parts are ids Lantern chose from Grocy's answers, encoded so none reaches another path.
  const row = (itemId: string) => `/objects/shopping_list/${encodeURIComponent(itemId)}`;

  return {
    lists: async (): Promise<RemoteList[]> =>
      parse(listsSchema, await call("/objects/shopping_lists")).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),

    items: async (listId): Promise<RemoteItem[]> => {
      // A filter on a list that's gone answers nothing at all; the list itself answers 404.
      await call(`/objects/shopping_lists/${encodeURIComponent(listId)}`);
      const query = new URLSearchParams({ "query[]": `shopping_list_id=${listId}` });
      return parse(rowsSchema, await call(`/objects/shopping_list?${query.toString()}`)).map(
        (item) => ({
          id: item.id,
          summary: item.note ?? "",
          // A column of 0 and 1, read as Grocy's own screens read it (`IFNULL(done, 0) = 1`).
          done: item.done === 1 || item.done === "1" || item.done === true,
        }),
      );
    },

    // An amount of 1, as Grocy's own form starts with; the line's text carries Lantern's amount.
    add: async (listId, summary) =>
      parse(
        createdSchema,
        await call("/objects/shopping_list", {
          body: { shopping_list_id: Number(listId), note: summary, amount: 1 },
        }),
      ).created_object_id,

    // PUT edits only the fields it is sent.
    update: async (_listId, itemId, change) => {
      await call(row(itemId), {
        method: "PUT",
        body: { note: change.summary, done: change.done ? 1 : 0 },
      });
    },

    remove: async (_listId, itemId) => {
      await call(row(itemId), { method: "DELETE" });
    },
  };
}
