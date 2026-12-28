// test-support.ts: a fake Grocy for tests: its shopping lists and their rows through the generic entity endpoints, as
// Grocy's OpenAPI document gives them; nothing reaches a real server.

/** A row of a fake shopping list. */
export interface FakeGrocyRow {
  readonly id: number;
  shopping_list_id: number;
  product_id: number | null;
  note: string | null;
  amount: number;
  done: number;
}

/** What the fake holds and what it was asked. */
export interface FakeGrocyState {
  apiKey: string;
  lists: { id: number; name: string }[];
  rows: FakeGrocyRow[];
  /** Answers every request with this status while set. */
  failWith: number | null;
  readonly requests: { method: string; path: string; body: unknown }[];
}

/**
 * The fake, as a fetch.
 *
 * @param initial - Its key, lists, and rows.
 * @returns Its state and fetch.
 */
export function fakeGrocy(initial: Partial<Omit<FakeGrocyState, "requests">> = {}): {
  readonly state: FakeGrocyState;
  readonly fetch: typeof fetch;
} {
  const state: FakeGrocyState = {
    apiKey: "grocy-key",
    lists: [{ id: 1, name: "Shopping list" }],
    rows: [],
    failWith: null,
    ...initial,
    requests: [],
  };
  let next = 100;
  const handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const body: unknown = ["POST", "PUT"].includes(request.method)
      ? await request.json()
      : undefined;
    state.requests.push({ method: request.method, path: `${url.pathname}${url.search}`, body });
    if (state.failWith !== null) {
      return Response.json({ error_message: "Failing" }, { status: state.failWith });
    }
    if (request.headers.get("grocy-api-key") !== state.apiKey) {
      return Response.json({ error_message: "Unauthorized" }, { status: 401 });
    }
    const path = url.pathname.replace(/^\/api/, "");
    if (path === "/objects/shopping_lists") return Response.json(state.lists);
    const list = /^\/objects\/shopping_lists\/(\d+)$/.exec(path)?.[1];
    if (list !== undefined) {
      const found = state.lists.find((candidate) => candidate.id === Number(list));
      return found === undefined
        ? Response.json({ error_message: "Object not found" }, { status: 404 })
        : Response.json(found);
    }
    if (path === "/objects/shopping_list" && request.method === "GET") {
      // Only the one filter Lantern sends: `shopping_list_id=<id>`.
      const filter = /^shopping_list_id=(\d+)$/.exec(url.searchParams.get("query[]") ?? "")?.[1];
      return Response.json(
        state.rows.filter((row) => filter === undefined || row.shopping_list_id === Number(filter)),
      );
    }
    if (path === "/objects/shopping_list" && request.method === "POST") {
      const data = body as Partial<FakeGrocyRow>;
      next += 1;
      state.rows.push({
        id: next,
        shopping_list_id: data.shopping_list_id ?? 1,
        product_id: data.product_id ?? null,
        note: data.note ?? null,
        amount: data.amount ?? 0,
        done: data.done ?? 0,
      });
      return Response.json({ created_object_id: next });
    }
    const rowId = /^\/objects\/shopping_list\/(\d+)$/.exec(path)?.[1];
    const row = state.rows.find((candidate) => candidate.id === Number(rowId));
    if (rowId === undefined) return Response.json({ error_message: "Not found" }, { status: 404 });
    if (row === undefined) {
      return Response.json({ error_message: "Object not found" }, { status: 404 });
    }
    if (request.method === "PUT") {
      Object.assign(row, body);
      return new Response(null, { status: 204 });
    }
    if (request.method === "DELETE") {
      state.rows = state.rows.filter((candidate) => candidate !== row);
      return new Response(null, { status: 204 });
    }
    return Response.json({ error_message: "Bad request" }, { status: 400 });
  };
  return { state, fetch: (input, init) => handle(new Request(input, init)) };
}
