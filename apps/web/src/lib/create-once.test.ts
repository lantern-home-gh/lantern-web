// create-once.test.ts: an editor's create tried again after a lost answer: the server's 409 `exists` for its own id
// counts as saved, anything else still fails, and the retry leaves exactly one record.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import { createOnce, isAlreadyMade } from "./create-once";

const ID = "019a0000-de30-7000-8019-000000000001";

const problem = (status: number, code: string) =>
  new ApiError({ type: "about:blank", title: "Problem", status, code });

describe("isAlreadyMade", () => {
  it("is the server's 409 exists, and nothing else", () => {
    expect(isAlreadyMade(problem(409, "exists"))).toBe(true);
    expect(isAlreadyMade(problem(409, "retry"))).toBe(false);
    expect(isAlreadyMade(problem(422, "exists"))).toBe(false);
    expect(isAlreadyMade(new TypeError("Failed to fetch"))).toBe(false);
  });
});

describe("createOnce", () => {
  it("answers the record the server made", async () => {
    await expect(createOnce(Promise.resolve({ id: ID }))).resolves.toEqual({ id: ID });
  });

  it("answers null for an id already taken, and fails for anything else", async () => {
    await expect(createOnce(Promise.reject(problem(409, "exists")))).resolves.toBeNull();
    await expect(createOnce(Promise.reject(problem(422, "unknown_member")))).rejects.toThrow(
      ApiError,
    );
    await expect(createOnce(Promise.reject(new TypeError("Failed to fetch")))).rejects.toThrow(
      TypeError,
    );
  });

  // #1344: each try is a new body under a new Idempotency-Key, so the server can't replay the first; its 409 used to
  // read as "check the connection" on every try, and a recipe's new id per press made a second recipe.
  it("makes exactly one record when a save is tried again after its answer was lost", async () => {
    const stored = new Map<string, { readonly id: string; readonly title: string }>();
    let dropAnswer = true;
    // The server as the create routes behave: an id already used is 409 `exists`.
    const post = async (body: { readonly id: string; readonly title: string }) => {
      await Promise.resolve();
      if (stored.has(body.id)) throw problem(409, "exists");
      stored.set(body.id, body);
      if (dropAnswer) {
        dropAnswer = false;
        throw new TypeError("Failed to fetch");
      }
      return body;
    };

    await expect(createOnce(post({ id: ID, title: "Movie night" }))).rejects.toThrow(TypeError);
    await expect(createOnce(post({ id: ID, title: "Movie night" }))).resolves.toBeNull();
    expect([...stored.keys()]).toEqual([ID]);
  });
});
