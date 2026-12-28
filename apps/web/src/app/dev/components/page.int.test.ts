// page.int.test.ts: the gallery is a 404 in production and renders elsewhere, decided from APP_ENV on the server.

import { afterEach, describe, expect, it } from "vitest";
import ComponentsGalleryPage from "./page";

const original = process.env.APP_ENV;

afterEach(() => {
  if (original === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = original;
});

describe("GET /dev/components", () => {
  it("is not found in prod", () => {
    process.env.APP_ENV = "prod";

    let thrown: unknown;
    try {
      ComponentsGalleryPage();
    } catch (error) {
      thrown = error;
    }

    // notFound() throws Next.js's HTTP fallback signal, whose digest names the status.
    expect((thrown as { digest?: string }).digest).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/);
  });

  it.each(["local", "dev"])("renders in %s", (env) => {
    process.env.APP_ENV = env;

    expect(ComponentsGalleryPage()).toBeTruthy();
  });
});
