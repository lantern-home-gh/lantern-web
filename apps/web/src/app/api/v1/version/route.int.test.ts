// route.int.test.ts: GET /api/v1/version: public, with the release and the API version the app compares.

import { API_VERSION, versionResponseSchema } from "@app/shared";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

describe("GET /api/v1/version", () => {
  it("APP-6: answers anyone with the build's release and the API's version", async () => {
    const response = await call(GET, "GET", "/api/v1/version");
    expect(response.status).toBe(200);
    const body = versionResponseSchema.parse(await response.json());
    expect(body.api).toEqual(API_VERSION);
    expect(body.version).toBe(process.env.APP_VERSION ?? "dev");
  });
});
