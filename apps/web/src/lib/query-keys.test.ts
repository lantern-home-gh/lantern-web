// query-keys.test.ts: every key starts with its entity name, so a change notice can invalidate by prefix.

import { describe, expect, it } from "vitest";
import { entityKey, queryKeys } from "./query-keys";

describe("queryKeys", () => {
  it("prefixes every member key with the entity name", () => {
    expect(queryKeys.members.all).toEqual(["member"]);
    expect(queryKeys.members.list(true)).toEqual(["member", "list", { active: true }]);
    expect(queryKeys.members.list(undefined)[0]).toBe(entityKey("member")[0]);
  });

  it("keeps the person and household keys to their entity names", () => {
    expect(queryKeys.me).toEqual(["me"]);
    expect(queryKeys.household).toEqual(["household"]);
  });

  it("keeps the first steps under the person, so a member notice refreshes them", () => {
    expect(queryKeys.onboarding.slice(0, queryKeys.me.length)).toEqual(queryKeys.me);
  });
});
