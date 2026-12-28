// app-api.spec.ts: what the mobile app needs from /api/v1 on the runtime image: CORS for its own origins only, through
// Next.js's preflight, and the version route.

// Requests only, with no page: the app is a WebView at capacitor://localhost or https://localhost, and next.config.ts's
// headers are what's checked, which no unit test can run.

import { expect, test } from "@playwright/test";

test("APP-6: a preflight from the app's origin is allowed, and one from any other site isn't", async ({
  request,
}) => {
  const preflight = (origin: string) =>
    request.fetch("/api/v1/me", {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization",
      },
    });
  for (const origin of ["capacitor://localhost", "https://localhost"]) {
    const answer = await preflight(origin);
    expect(answer.status()).toBeLessThan(300);
    expect(answer.headers()["access-control-allow-origin"]).toBe(origin);
    expect(answer.headers()["access-control-allow-headers"]).toMatch(/Authorization/);
    expect(answer.headers()["access-control-allow-credentials"]).toBeUndefined();
  }
  const other = await preflight("https://evil.example");
  expect(other.headers()["access-control-allow-origin"]).toBeUndefined();
});

test("APP-6: GET /api/v1/version names the API version, with the app's origin allowed to read it", async ({
  request,
}) => {
  const answer = await request.get("/api/v1/version", {
    headers: { origin: "capacitor://localhost" },
  });
  expect(answer.status()).toBe(200);
  expect(answer.headers()["access-control-allow-origin"]).toBe("capacitor://localhost");
  const body = (await answer.json()) as { api: { major: number; minor: number } };
  expect(body.api.major).toBe(1);
});
