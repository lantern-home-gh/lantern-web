// route.int.test.ts: POST /api/v1/setup/check through the wrapper: the wizard's token and password checks answer as
// POST /setup would, write nothing, and stop once setup has run.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
process.env.APP_SETUP_TOKEN = "check-test-token";

import { getDb } from "@app/core";
import { afterAll, describe, expect, it } from "vitest";
import { POST as setup } from "../route";
import { POST } from "./route";

const context = { params: Promise.resolve({}) };

/**
 * Sends a JSON body to a setup route.
 *
 * @param handler - The route's POST.
 * @param path - The path, for the request's URL.
 * @param payload - The body.
 * @returns The response.
 */
function post(
  handler: (request: Request, routeContext: typeof context) => Promise<Response>,
  path: string,
  payload: unknown,
): Promise<Response> {
  return handler(
    new Request(`http://localhost:3000${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
    context,
  );
}

const check = (payload: unknown) => post(POST, "/api/v1/setup/check", payload);

afterAll(async () => {
  await getDb().$disconnect();
});

describe("POST /api/v1/setup/check", () => {
  it("answers 204 for the right token, with or without an allowed password", async () => {
    const tokenOnly = await check({ token: "check-test-token" });
    expect(tokenOnly.status).toBe(204);
    expect(tokenOnly.headers.get("cache-control")).toBe("no-store");

    expect(
      (await check({ token: "check-test-token", password: "correct horse battery" })).status,
    ).toBe(204);
    expect(await getDb().user.count()).toBe(0);
  });

  it("answers 403 for a wrong token, before it looks at the password", async () => {
    const wrong = await check({ token: "wrong", password: "QwertyUIOP" });
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toMatchObject({ code: "setup_token_invalid" });
  });

  // The wizard took a common password at its own step, and the server refused it only at Create household (#1278).
  it("answers 422 for a common password, whatever its case", async () => {
    const common = await check({ token: "check-test-token", password: "QwertyUIOP" });
    expect(common.status).toBe(422);
    expect(await common.json()).toMatchObject({ code: "common_password" });
  });

  it("answers 400 for a body the schema rejects", async () => {
    expect((await check({})).status).toBe(400);
    expect((await check({ token: "check-test-token", password: "short" })).status).toBe(400);
  });

  it("answers 409 once setup has run", async () => {
    const created = await post(setup, "/api/v1/setup", {
      token: "check-test-token",
      household: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
      admin: {
        name: "Jo",
        color: "coral",
        email: "jo@example.com",
        password: "correct horse battery",
        pin: "1234",
      },
    });
    expect(created.status).toBe(201);

    const after = await check({ token: "check-test-token" });
    expect(after.status).toBe(409);
    expect(await after.json()).toMatchObject({ code: "setup_complete" });
  });
});
