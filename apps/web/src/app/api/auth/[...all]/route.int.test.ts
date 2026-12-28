// route.int.test.ts: /api/auth/* reaches Better Auth: get-session answers null without a cookie, and a sign-in with
// an unknown account is refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { afterAll, describe, expect, it } from "vitest";
import { GET, POST } from "./route";

afterAll(async () => {
  await getDb().$disconnect();
});

describe("/api/auth", () => {
  it("answers get-session with null when there is no cookie", async () => {
    const response = await GET(new Request("http://localhost:3000/api/auth/get-session"));

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
  });

  it("refuses a sign-in for an account that doesn't exist", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "nobody@example.com", password: "whatever!" }),
      }),
    );

    expect(response.status).toBe(401);
  });
});
