// test-support.ts: a fake Mealie for tests: a household's shopping lists and their items, and its recipes, answered in
// camelCase as Mealie 2's API answers them; nothing reaches a real server.

// An add merges into an item with the same note, as Mealie's does.

/** An item of a fake shopping list. */
export interface FakeMealieItem {
  readonly id: string;
  shoppingListId: string;
  note: string;
  quantity: number;
  checked: boolean;
  /** A food's item, which Mealie shows by its own words. */
  display?: string;
}

/** A recipe of the fake, as GET /recipes/<slug> answers it: any of Mealie's camelCase fields. */
export type FakeMealieRecipe = {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
} & Record<string, unknown>;

/** What the fake holds and what it was asked. */
export interface FakeMealieState {
  token: string;
  lists: { id: string; name: string }[];
  items: FakeMealieItem[];
  recipes: FakeMealieRecipe[];
  /** Each recipe's photo by recipe id: its bytes. */
  photos: Record<string, Uint8Array>;
  /** Answers every request with this status while set. */
  failWith: number | null;
  readonly requests: { method: string; path: string; body: unknown }[];
}

/**
 * The fake, as a fetch.
 *
 * @param initial - Its token, lists, and items.
 * @returns Its state and fetch.
 */
export function fakeMealie(initial: Partial<Omit<FakeMealieState, "requests">> = {}): {
  readonly state: FakeMealieState;
  readonly fetch: typeof fetch;
} {
  const state: FakeMealieState = {
    token: "mealie-token",
    lists: [{ id: "list-1", name: "Groceries" }],
    items: [],
    recipes: [],
    photos: {},
    failWith: null,
    ...initial,
    requests: [],
  };
  let next = 0;
  const handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const body: unknown = ["POST", "PUT"].includes(request.method)
      ? await request.json()
      : undefined;
    state.requests.push({ method: request.method, path: `${url.pathname}${url.search}`, body });
    if (state.failWith !== null) {
      return Response.json({ detail: "Failing" }, { status: state.failWith });
    }
    if (request.headers.get("authorization") !== `Bearer ${state.token}`) {
      return Response.json({ detail: "Not authenticated" }, { status: 401 });
    }
    const path = url.pathname.replace(/^\/api/, "");
    if (path === "/recipes") {
      const items = state.recipes.map(({ id, slug, name }) => ({ id, slug, name }));
      return Response.json({ page: 1, perPage: -1, total: items.length, items });
    }
    const slug = /^\/recipes\/([^/]+)$/.exec(path)?.[1];
    if (slug !== undefined) {
      const recipe = state.recipes.find((candidate) => candidate.slug === decodeURIComponent(slug));
      return recipe === undefined
        ? Response.json({ detail: "Not found" }, { status: 404 })
        : Response.json(recipe);
    }
    const photo = /^\/media\/recipes\/([^/]+)\/images\/original\.webp$/.exec(path)?.[1];
    if (photo !== undefined) {
      const bytes = state.photos[decodeURIComponent(photo)];
      return bytes === undefined
        ? Response.json({ detail: "Not found" }, { status: 404 })
        : new Response(new Uint8Array(bytes), { headers: { "content-type": "image/webp" } });
    }
    if (path === "/households/shopping/lists") {
      return Response.json({ page: 1, perPage: -1, total: state.lists.length, items: state.lists });
    }
    const listId = /^\/households\/shopping\/lists\/([^/]+)$/.exec(path)?.[1];
    if (listId !== undefined) {
      const list = state.lists.find((candidate) => candidate.id === decodeURIComponent(listId));
      if (list === undefined) return Response.json({ detail: "Not found" }, { status: 404 });
      return Response.json({
        ...list,
        listItems: state.items.filter((entry) => entry.shoppingListId === list.id),
      });
    }
    const data = body as Partial<FakeMealieItem>;
    if (path === "/households/shopping/items" && request.method === "POST") {
      // Mealie merges an item into one with the same note, rather than making a second.
      const same = state.items.find(
        (entry) => entry.shoppingListId === data.shoppingListId && entry.note === data.note,
      );
      if (same !== undefined) {
        same.quantity += data.quantity ?? 0;
        return Response.json({ createdItems: [], updatedItems: [same], deletedItems: [] });
      }
      next += 1;
      const created: FakeMealieItem = {
        id: `item-${String(next)}`,
        shoppingListId: data.shoppingListId ?? "",
        note: data.note ?? "",
        quantity: data.quantity ?? 1,
        checked: data.checked ?? false,
      };
      state.items.push(created);
      return Response.json({ createdItems: [created], updatedItems: [], deletedItems: [] });
    }
    const itemId = /^\/households\/shopping\/items\/([^/]+)$/.exec(path)?.[1];
    const entry = state.items.find((candidate) => candidate.id === itemId);
    if (itemId === undefined || entry === undefined) {
      return Response.json({ detail: "Not found" }, { status: 404 });
    }
    if (request.method === "PUT") {
      Object.assign(entry, data);
      return Response.json({ createdItems: [], updatedItems: [entry], deletedItems: [] });
    }
    if (request.method === "DELETE") {
      state.items = state.items.filter((candidate) => candidate !== entry);
      return Response.json({ message: "Deleted", error: false });
    }
    return Response.json({ detail: "Method not allowed" }, { status: 405 });
  };
  return { state, fetch: (input, init) => handle(new Request(input, init)) };
}
