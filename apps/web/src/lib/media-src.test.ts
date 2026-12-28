// media-src.test.ts: where a media address loads from: unchanged on the web, the server's with a ticket in the app.

import { describe, expect, it } from "vitest";
import { mediaSrc } from "./media-src";

const ENDPOINT = { baseUrl: "https://lantern.example.com", token: () => "lantern_app_x" };

describe("mediaSrc", () => {
  it("leaves a browser's addresses alone, and none stays none", () => {
    expect(mediaSrc("/api/v1/media/abc.thumb.webp", null, null)).toBe(
      "/api/v1/media/abc.thumb.webp",
    );
    expect(mediaSrc(null, ENDPOINT, "t")).toBeUndefined();
    expect(mediaSrc("", ENDPOINT, "t")).toBeUndefined();
  });

  it("APP-6: in the app, asks the household's server with the ticket, encoded", () => {
    expect(mediaSrc("/api/v1/media/abc.thumb.webp", ENDPOINT, "id.123.sig+/=")).toBe(
      "https://lantern.example.com/api/v1/media/abc.thumb.webp?ticket=id.123.sig%2B%2F%3D",
    );
    expect(mediaSrc("/api/v1/media/abc.clip.mp4?v=2", ENDPOINT, "t")).toBe(
      "https://lantern.example.com/api/v1/media/abc.clip.mp4?v=2&ticket=t",
    );
  });
});
