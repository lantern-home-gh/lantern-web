// source-maps.test.ts: the release's source map steps (scripts/source-maps.ts): the release name matches the version
// the worker puts on its errors, and the uploaded names match the files reports' frames carry.

import { describe, expect, it } from "vitest";
import {
  answers,
  artifactName,
  checkMaps,
  mapOf,
  namesFrame,
  releaseName,
  URL_PREFIX,
} from "./source-maps.ts";

/** The worker's check on a version before naming it in a report (`reportVersion` in packages/core/src/reports). */
const REPORT_VERSION = /^[0-9A-Za-z.+-]{1,60}$/u;

describe("the release's source maps", () => {
  it("TEL-4: names the release as the image's APP_VERSION, the release every error event carries", () => {
    expect(releaseName("v1.0.0")).toBe("1.0.0");
    expect(releaseName("v1.0.0-beta.7")).toBe("1.0.0-beta.7");
    expect(REPORT_VERSION.test(releaseName("v1.0.0-beta.7"))).toBe(true);
    for (const tag of ["1.0.0", "v1.0", "v1.0.0-rc.1", "v1.0.0-beta.0", "main"]) {
      expect(() => releaseName(tag)).toThrow();
    }
  });

  // A browser's frame names the chunk at the household's own address, or the phone app's; the report drops the origin
  // and query string (stackFrames in packages/shared/src/reports/frames.ts, whose tests pin this form).
  it("TEL-4: uploads each chunk under the name a report's frame carries", () => {
    const frameFile = "/_next/static/chunks/0a1b2c.js";
    const name = artifactName("chunks/0a1b2c.js");
    expect(name).toBe(`${URL_PREFIX}/chunks/0a1b2c.js`);
    expect(namesFrame(name, frameFile)).toBe(true);
    expect(namesFrame(artifactName("chunks/other.js"), frameFile)).toBe(false);
    expect(namesFrame(artifactName("css/0a1b2c.js"), frameFile)).toBe(false);
  });

  // Turbopack names a map by its own hash, not after its chunk, as a release build showed.
  it("TEL-4: pairs each chunk with the map its comment names, and finds the ones missing", () => {
    expect(mapOf("chunks/0a1b.js", 'e.s(["f"]);\n\n//# sourceMappingURL=37mz.js.map\n')).toBe(
      "chunks/37mz.js.map",
    );
    expect(mapOf("chunks/c.css", "a{}\n/*# sourceMappingURL=2n9r.css.map */")).toBe(
      "chunks/2n9r.css.map",
    );
    // As Turbopack writes a style sheet's, with no space before the comment's end.
    expect(mapOf("chunks/f.css", "a{}\n/*# sourceMappingURL=154d.css.map*/")).toBe(
      "chunks/154d.css.map",
    );
    expect(mapOf("chunks/d.js", "e();")).toBeNull();
    expect(
      mapOf("chunks/e.js", "//# sourceMappingURL=data:application/json;base64,e30="),
    ).toBeNull();
    const chunks = [
      { path: "chunks/0a1b.js", map: "chunks/37mz.js.map" },
      { path: "chunks/d.js", map: null },
    ];
    expect(checkMaps(chunks, ["chunks/0a1b.js", "chunks/37mz.js.map", "chunks/d.js"])).toEqual({
      maps: 1,
      missing: [],
    });
    expect(checkMaps(chunks, ["chunks/0a1b.js"]).missing).toEqual(["chunks/37mz.js.map"]);
  });

  it("TEL-4: says whether GlitchTip answers, with or without the address's trailing slash", async () => {
    const asked: string[] = [];
    const ok = ((url: string) => {
      asked.push(url);
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as unknown as typeof fetch;
    expect(await answers("http://glitchtip.test:8001/", ok)).toBe(true);
    expect(asked).toEqual(["http://glitchtip.test:8001/_health/"]);
    const refused = (() =>
      Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    expect(await answers("http://glitchtip.test:8001", refused)).toBe(false);
  });
});
