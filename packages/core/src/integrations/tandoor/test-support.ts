// test-support.ts: a fake Tandoor for tests: its recipes, a page of them at a time, each whole, and their photos,
// answered as Tandoor's REST API answers them; nothing reaches a real server.

/** A recipe of the fake, as GET /api/recipe/<id>/ answers it: any of Tandoor's fields. */
export type FakeTandoorRecipe = { readonly id: number; readonly name: string } & Record<
  string,
  unknown
>;

/** What the fake holds and what it was asked. */
export interface FakeTandoorState {
  token: string;
  recipes: FakeTandoorRecipe[];
  /** Photos by path under the sub-path, such as `/media/recipes/soup.jpg`. */
  photos: Record<string, Uint8Array>;
  /** The host it writes its `next` pages and photos with: behind a proxy, not the one it was asked on. */
  host: string;
  /**
   * The sub-path it's served under (Tandoor's `SCRIPT_NAME`), such as `/recipes`, or empty at the root: every request
   * must start with it, and its `next` pages are written with it.
   */
  prefix: string;
  /** Answers every request with this status while set. */
  failWith: number | null;
  readonly requests: { method: string; path: string }[];
}

/**
 * The fake, as a fetch.
 *
 * @param initial - Its token, recipes, and photos.
 * @returns Its state and fetch.
 */
export function fakeTandoor(initial: Partial<Omit<FakeTandoorState, "requests">> = {}): {
  readonly state: FakeTandoorState;
  readonly fetch: typeof fetch;
} {
  const state: FakeTandoorState = {
    token: "tda_token",
    recipes: [],
    photos: {},
    host: "http://web_recipes:8080",
    prefix: "",
    failWith: null,
    ...initial,
    requests: [],
  };
  const handle = (request: Request): Response => {
    const url = new URL(request.url);
    state.requests.push({ method: request.method, path: `${url.pathname}${url.search}` });
    if (state.failWith !== null) {
      return Response.json({ detail: "Failing" }, { status: state.failWith });
    }
    if (!url.pathname.startsWith(`${state.prefix}/`)) {
      return Response.json({ detail: "Not found." }, { status: 404 });
    }
    // Routed by the path under its sub-path, as Django sees it.
    const pathname = url.pathname.slice(state.prefix.length);
    if (request.headers.get("authorization") !== `Bearer ${state.token}`) {
      return Response.json(
        { detail: "Authentication credentials were not provided." },
        { status: 401 },
      );
    }
    if (pathname === "/api/recipe/") {
      const size = Number(url.searchParams.get("page_size") ?? "25");
      const page = Number(url.searchParams.get("page") ?? "1");
      const results = state.recipes.slice((page - 1) * size, page * size);
      const more = page * size < state.recipes.length;
      return Response.json({
        count: state.recipes.length,
        // Written with the host Tandoor was asked on behind its proxy.
        next: more
          ? `${state.host}${state.prefix}/api/recipe/?page=${String(page + 1)}&page_size=${String(size)}`
          : null,
        previous: null,
        results: results.map(({ id, name }) => ({ id, name })),
      });
    }
    const recipeId = /^\/api\/recipe\/(\d+)\/$/.exec(pathname)?.[1];
    if (recipeId !== undefined) {
      const recipe = state.recipes.find((candidate) => candidate.id === Number(recipeId));
      return recipe === undefined
        ? Response.json({ detail: "No Recipe matches the given query." }, { status: 404 })
        : Response.json(recipe);
    }
    const photo = state.photos[pathname];
    if (photo !== undefined) {
      return new Response(new Uint8Array(photo), { headers: { "content-type": "image/jpeg" } });
    }
    return Response.json({ detail: "Not found." }, { status: 404 });
  };
  return { state, fetch: (input, init) => Promise.resolve(handle(new Request(input, init))) };
}
