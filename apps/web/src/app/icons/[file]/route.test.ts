// route.test.ts: the app icons and favicon are PNGs of the size their name says, and an unknown name is a 404.

import { describe, expect, it } from "vitest";
import { GET } from "./route";

/**
 * Requests one icon.
 *
 * @param file - Its file name.
 * @returns The response.
 */
function icon(file: string): Promise<Response> {
  return GET(new Request(`http://localhost:3000/icons/${file}`), {
    params: Promise.resolve({ file }),
  });
}

describe("GET /icons/:file", () => {
  it.each([
    ["icon-192.png", 192],
    ["icon-512.png", 512],
    ["maskable-512.png", 512],
    ["apple-touch-180.png", 180],
    ["favicon-32.png", 32],
  ])(
    "draws %s as a %i px PNG",
    async (file, size) => {
      const response = await icon(file);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      const bytes = new Uint8Array(await response.arrayBuffer());
      // The PNG signature, then the IHDR chunk's width and height (big-endian, from byte 16).
      expect([...bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
      const view = new DataView(bytes.buffer);
      expect([view.getUint32(16), view.getUint32(20)]).toEqual([size, size]);
    },
    30_000,
  );

  it("is a 404 for any other name", async () => {
    expect((await icon("other.png")).status).toBe(404);
  });
});
