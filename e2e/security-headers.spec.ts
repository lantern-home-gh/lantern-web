// security-headers.spec.ts: the headers next.config.ts gives every response, on the runtime image: pages, the API,
// and the media route.

// The fetch-only Content-Security-Policy goes on pages alone, which leaves the media route's own sandboxing policy to it
// (security-headers.test.ts).

import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin });

/** The policy pages carry (#1771), as `CONTENT_SECURITY_POLICY` in src/server/security-headers.ts. */
const PAGE_POLICY = "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'";

test("ASVS 3.4.1, 3.2.1: pages and the API carry HSTS, nosniff, the referrer policy, and no framing", async ({
  page,
}) => {
  for (const path of ["/login", "/api/v1/ping", "/app"]) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    const headers = response.headers();
    expect(headers["strict-transport-security"], path).toBe("max-age=31536000");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("same-origin");
    expect(headers["x-frame-options"], path).toBe("DENY");
  }
});

test("pages carry the fetch-only policy, and the API doesn't", async ({ page }) => {
  for (const path of ["/login", "/app"]) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.headers()["content-security-policy"], path).toBe(PAGE_POLICY);
  }
  const api = await page.request.get("/api/v1/ping");
  expect(api.headers()["content-security-policy"]).toBeUndefined();
});

test("the media route's answers carry the common headers, and never the pages' policy", async ({
  page,
}) => {
  // A key nobody has: the route answers 404 with its own headers, as for any photo it won't serve. A photo it serves
  // sends its sandbox alone (`default-src 'none'; sandbox`, media/[key]/route.int.test.ts).
  const response = await page.request.get(
    "/api/v1/media/0190f3a0-0000-7000-8000-00000000ffff.display.webp",
  );
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["strict-transport-security"]).toBe("max-age=31536000");
  expect(response.headers()["content-security-policy"] ?? "").not.toContain("img-src");
});
