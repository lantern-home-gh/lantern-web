// sign-in.test.ts: /login's sign-in turns every outcome into a form message, a request that never got an answer too.

import { beforeEach, describe, expect, it, vi } from "vitest";

const email = vi.fn();
vi.mock("@/lib/auth-client", () => ({ authClient: () => ({ signIn: { email } }) }));

const { signInAs } = await import("./sign-in");

describe("signInAs", () => {
  beforeEach(() => {
    email.mockReset();
  });

  it("answers the user's id once signed in", async () => {
    email.mockResolvedValue({ data: { user: { id: "user-pat" } }, error: null });
    expect(await signInAs("pat@example.com", "secret")).toEqual({
      kind: "signedIn",
      userId: "user-pat",
    });
  });

  // The client throws when nothing answers; the form stayed on "Signing in…" and the cache owner stuck (#1352).
  it("reads a request that never got an answer as unavailable", async () => {
    email.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await signInAs("pat@example.com", "secret")).toEqual({
      kind: "failed",
      failure: "unavailable",
    });
  });

  // Better Auth answers a malformed email with a 400, which showed as "unavailable" (#1352).
  it("words each refusal: 400 and 401 as invalid, 429 as too many, an expired password, the rest unavailable", async () => {
    const outcomes: [object, string][] = [
      [{ status: 400, code: "INVALID_EMAIL" }, "invalid"],
      [{ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" }, "invalid"],
      [{ status: 429 }, "rateLimited"],
      [{ status: 401, code: "PASSWORD_EXPIRED" }, "expired"],
      [{ status: 500 }, "unavailable"],
    ];
    for (const [error, failure] of outcomes) {
      email.mockResolvedValue({ data: null, error });
      expect(await signInAs("pat@example.com", "secret")).toEqual({ kind: "failed", failure });
    }
  });
});
