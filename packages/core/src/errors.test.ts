// errors.test.ts: domain errors carry their kind, a code the wrapper can map, and a name that survives bundling.

import { describe, expect, it } from "vitest";
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  UnavailableError,
  ValidationFailedError,
} from "./errors";

describe("domain errors", () => {
  it.each([
    [new UnauthenticatedError("Sign in first."), "unauthenticated", "UnauthenticatedError"],
    [new ForbiddenError("Admins only."), "forbidden", "ForbiddenError"],
    [new NotFoundError("No such event."), "not_found", "NotFoundError"],
    [new ConflictError("Already set up."), "conflict", "ConflictError"],
    [
      new ValidationFailedError("Ends before it starts."),
      "validation_failed",
      "ValidationFailedError",
    ],
    [new UnavailableError("Place search is down."), "unavailable", "UnavailableError"],
  ])("%s has kind %s and name %s", (error, kind, name) => {
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(Error);
    expect(error.kind).toBe(kind);
    expect(error.name).toBe(name);
    expect(error.code).toBeUndefined();
  });

  it("carries a specific code when given one", () => {
    expect(new ConflictError("A household already exists.", "household_exists").code).toBe(
      "household_exists",
    );
  });
});
