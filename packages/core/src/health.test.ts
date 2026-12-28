// health.test.ts: how the readiness check judges the database's migrations against the ones in this build.

import { describe, expect, it } from "vitest";
import { compareMigrations, type AppliedMigration } from "./health";

const at = new Date("2026-10-12T00:00:00Z");

/**
 * Builds a `_prisma_migrations` row.
 *
 * @param name - The migration name.
 * @param state - How the row records it.
 * @returns The row.
 */
function row(name: string, state: "finished" | "failed" | "rolled back"): AppliedMigration {
  return {
    migration_name: name,
    finished_at: state === "finished" ? at : null,
    rolled_back_at: state === "rolled back" ? at : null,
  };
}

describe("compareMigrations", () => {
  it("is ok when every migration in the build is finished", () => {
    expect(compareMigrations(["a", "b"], [row("a", "finished"), row("b", "finished")])).toEqual({
      status: "ok",
      pending: [],
    });
  });

  it("lists the migrations the database doesn't have yet, in order", () => {
    expect(compareMigrations(["a", "b", "c"], [row("a", "finished")])).toEqual({
      status: "pending",
      pending: ["b", "c"],
    });
  });

  it("treats a database that was never migrated as having everything pending", () => {
    expect(compareMigrations(["a"], [])).toEqual({ status: "pending", pending: ["a"] });
  });

  // `prisma migrate deploy` stops at a failed migration until someone resolves it, so nothing after it can apply.
  it("reports a failed or unfinished migration as failed", () => {
    expect(compareMigrations(["a", "b"], [row("a", "finished"), row("b", "failed")])).toEqual({
      status: "failed",
      pending: [],
    });
  });

  it("counts a migration that was rolled back and then applied again as applied", () => {
    expect(compareMigrations(["a"], [row("a", "rolled back"), row("a", "finished")])).toEqual({
      status: "ok",
      pending: [],
    });
  });

  it("counts a rolled-back migration that wasn't applied again as pending", () => {
    expect(compareMigrations(["a"], [row("a", "rolled back")])).toEqual({
      status: "pending",
      pending: ["a"],
    });
  });

  // An older image running against a database a newer one migrated; the rollback runbook handles that case.
  it("ignores migrations the database has that this build doesn't", () => {
    expect(compareMigrations(["a"], [row("a", "finished"), row("z", "finished")])).toEqual({
      status: "ok",
      pending: [],
    });
  });
});
