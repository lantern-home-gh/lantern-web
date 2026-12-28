// route.int.test.ts: POST /api/v1/setup through the wrapper: a bad body is 400, a wrong token 403, success is 201
// with the admin signed in (session cookie set, /me answers with their member), and setup again is 409.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
process.env.APP_SETUP_TOKEN = "route-test-token";

import { getDb } from "@app/core";
import { meResponseSchema, setupResponseSchema } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import { GET as me } from "../me/route";
import { POST } from "./route";

const context = { params: Promise.resolve({}) };
const body = {
  token: "route-test-token",
  household: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
  admin: {
    name: "Jo",
    color: "coral",
    email: "jo@example.com",
    password: "correct horse battery",
    pin: "1234",
  },
  members: [{ name: "Kit", color: "sky", role: "child" }],
  // The setup step's answer (TEL-1), stored with when it was given.
  reports: false,
};

/**
 * Sends a setup request.
 *
 * @param payload - The JSON body, or a string to send as is.
 * @returns The response.
 */
function post(payload: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost:3000/api/v1/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    }),
    context,
  );
}

afterAll(async () => {
  await getDb().$disconnect();
});

describe("POST /api/v1/setup", () => {
  it("answers 400 with the issues for a body the schema rejects", async () => {
    const response = await post({ ...body, admin: { ...body.admin, pin: "12" } });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "validation",
      issues: [{ path: "body.admin.pin" }],
    });
    expect(await getDb().user.count()).toBe(0);
  });

  it("answers 403 for a wrong token and 400 for a missing one", async () => {
    const wrong = await post({ ...body, token: "wrong" });
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toMatchObject({ code: "setup_token_invalid" });

    const withoutToken: Partial<typeof body> = { ...body };
    delete withoutToken.token;
    expect((await post(withoutToken)).status).toBe(400);
  });

  it("creates everything, signs the admin in, and refuses to run again", async () => {
    const response = await post(body);

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = setupResponseSchema.parse(await response.json());
    expect(result.household.name).toBe("The Does");
    expect(result.member.role).toBe("admin");
    expect(result.household.reports).toMatchObject({ on: false, answered: true });
    expect(result.user.email).toBe("jo@example.com");

    const cookies = response.headers.getSetCookie();
    const session = cookies.find((c) => c.startsWith("lantern.session_token="));
    expect(session).toBeDefined();
    expect(session).toContain("HttpOnly");

    const meResponse = await me(
      new Request("http://localhost:3000/api/v1/me", {
        headers: { cookie: cookies.map((c) => c.split(";")[0]).join("; ") },
      }),
      context,
    );
    expect(meResponse.status).toBe(200);
    const parsed = meResponseSchema.parse(await meResponse.json());
    expect(parsed.user.id).toBe(result.user.id);
    expect(parsed.member?.id).toBe(result.member.id);

    const again = await post({ ...body, admin: { ...body.admin, email: "other@example.com" } });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "setup_complete" });
  });
});
