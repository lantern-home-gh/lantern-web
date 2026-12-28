// test-support.ts: a fake Home Assistant for tests: its states and the todo actions on in-memory to-do lists, answered
// as Home Assistant's REST API documents them; nothing reaches a real server.

/** An item in a fake to-do list. */
export interface FakeTodoItem {
  readonly uid: string;
  summary: string;
  status: "needs_action" | "completed";
}

/** What the fake holds and what it was asked. */
export interface FakeHomeAssistantState {
  token: string;
  /** To-do lists by entity id, with their names. */
  lists: Record<string, { name: string; items: FakeTodoItem[] }>;
  /** Other entities, which a list of to-do lists leaves out. */
  others: string[];
  /** Answers every request with this status while set. */
  failWith: number | null;
  readonly requests: { method: string; path: string; body: unknown }[];
}

/**
 * The fake, as a request handler and a fetch.
 *
 * @param initial - Its token, lists, and other entities.
 * @returns Its state, handler, and fetch.
 */
export function fakeHomeAssistant(
  initial: Partial<Omit<FakeHomeAssistantState, "requests">> = {},
): {
  readonly state: FakeHomeAssistantState;
  readonly handle: (request: Request) => Promise<Response>;
  readonly fetch: typeof fetch;
} {
  const state: FakeHomeAssistantState = {
    token: "ha-token",
    lists: {},
    others: ["light.kitchen"],
    failWith: null,
    ...initial,
    requests: [],
  };
  let next = 1;
  const handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const body: unknown = request.method === "POST" ? await request.json() : undefined;
    state.requests.push({ method: request.method, path: `${url.pathname}${url.search}`, body });
    if (state.failWith !== null) return new Response("Failing", { status: state.failWith });
    if (request.headers.get("authorization") !== `Bearer ${state.token}`) {
      return new Response("401: Unauthorized", { status: 401 });
    }
    if (url.pathname === "/api/states") {
      return Response.json([
        ...Object.entries(state.lists).map(([entity, list]) => ({
          entity_id: entity,
          state: String(list.items.filter((item) => item.status === "needs_action").length),
          attributes: { friendly_name: list.name, supported_features: 15 },
        })),
        ...state.others.map((entity) => ({ entity_id: entity, state: "on", attributes: {} })),
      ]);
    }
    const entity = /^\/api\/states\/(.+)$/.exec(url.pathname)?.[1];
    if (entity !== undefined) {
      const list = state.lists[decodeURIComponent(entity)];
      if (list === undefined) {
        return Response.json({ message: "Entity not found." }, { status: 404 });
      }
      return Response.json({
        entity_id: entity,
        state: "0",
        attributes: { friendly_name: list.name },
      });
    }
    const action = /^\/api\/services\/todo\/(\w+)$/.exec(url.pathname)?.[1];
    const data = (body ?? {}) as {
      entity_id?: string;
      item?: string;
      rename?: string;
      status?: string;
    };
    const list = state.lists[data.entity_id ?? ""];
    // A service that returns data answers 400 without return_response, and one that doesn't, 400 with it.
    if ((action === "get_items") !== url.searchParams.has("return_response")) {
      return Response.json({ message: "return_response mismatch" }, { status: 400 });
    }
    if (action === undefined || list === undefined) {
      return Response.json({ message: "Referenced entities are missing" }, { status: 400 });
    }
    // An item named by its uid or its summary, as the actions take either.
    const find = () =>
      list.items.find((item) => item.uid === data.item) ??
      list.items.find((item) => item.summary === data.item);
    switch (action) {
      case "get_items":
        return Response.json({
          changed_states: [],
          service_response: { [data.entity_id ?? ""]: { items: list.items } },
        });
      case "add_item":
        next += 1;
        list.items.push({
          uid: `uid-${String(next - 1)}`,
          summary: data.item ?? "",
          status: "needs_action",
        });
        return Response.json([]);
      case "update_item": {
        const item = find();
        if (item === undefined) {
          return Response.json({ message: "Unable to find item" }, { status: 400 });
        }
        if (data.rename !== undefined) item.summary = data.rename;
        if (data.status === "completed" || data.status === "needs_action") {
          item.status = data.status;
        }
        return Response.json([]);
      }
      case "remove_item": {
        const item = find();
        if (item === undefined) {
          return Response.json({ message: "Unable to find item" }, { status: 400 });
        }
        list.items = list.items.filter((candidate) => candidate !== item);
        return Response.json([]);
      }
      default:
        return Response.json({ message: "Service not found." }, { status: 400 });
    }
  };
  return { state, handle, fetch: (input, init) => handle(new Request(input, init)) };
}
