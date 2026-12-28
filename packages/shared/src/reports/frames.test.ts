// frames.test.ts: reading V8's, Firefox's, and Safari's stacks into report frames, without query strings or web
// addresses.

import { describe, expect, it } from "vitest";
import { stackFrames } from "./frames";

describe("stackFrames", () => {
  it("TEL-3: reads V8's frames, named or not", () => {
    const stack = [
      "TypeError: Cannot read <text>",
      "    at load (/app/web/.next/server/chunks/12.js:4:17)",
      "    at async Promise.all (index 0)",
      "    at /app/web/server.js:9:3",
    ].join("\n");
    expect(stackFrames(stack)).toEqual([
      { file: "/app/web/.next/server/chunks/12.js", function: "load", line: 4, column: 17 },
      { file: "/app/web/server.js", function: null, line: 9, column: 3 },
    ]);
  });

  it("TEL-3: reads Firefox's and Safari's frames, without the origin or a query string, which can hold a token", () => {
    const stack =
      "save@https://lantern.test/_next/static/chunks/app.js?v=abc:1:20\n@https://lantern.test/x.js#t:2:1";
    expect(stackFrames(stack)).toEqual([
      {
        file: "/_next/static/chunks/app.js",
        function: "save",
        line: 1,
        column: 20,
      },
      { file: "/x.js", function: null, line: 2, column: 1 },
    ]);
  });

  // #1924: the origin was dropped only at a file's start, so these frames kept the household's own address.
  it("TEL-3: keeps no web address anywhere in a frame: an eval frame's script, or a blob", () => {
    const stack = [
      "TypeError: Cannot read <text>",
      "    at eval (eval at compile (https://lantern.test:8443/_next/static/chunks/zod.js:1:2345), <anonymous>:3:4)",
      "    at blob:https://lantern.test/0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a:5:6",
      "fn@https://lantern.test/_next/static/chunks/app.js line 2 > eval:7:8",
    ].join("\n");
    const frames = stackFrames(stack);
    expect(frames).toEqual([
      {
        file: "evalatcompile(/_next/static/chunks/zod.js:1:2345),<anonymous>",
        function: "eval",
        line: 3,
        column: 4,
      },
      { file: "blob:/0192f0e1-7b3c-7d2e-8a41-3f2b1c0d9e8a", function: null, line: 5, column: 6 },
      { file: "/_next/static/chunks/app.jsline2>eval", function: "fn", line: 7, column: 8 },
    ]);
    expect(JSON.stringify(frames)).not.toContain("lantern.test");
  });

  it("TEL-3: reads nothing from no stack, and at most 50 frames", () => {
    expect(stackFrames(undefined)).toEqual([]);
    expect(
      stackFrames(Array.from({ length: 60 }, () => "    at f (/a.js:1:1)").join("\n")),
    ).toHaveLength(50);
  });
});
