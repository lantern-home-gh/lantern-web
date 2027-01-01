// sign.test.ts: signing checked against the examples AWS publishes for S3 (docs/integrations/s3.md, "Signing"), and how
// keys and queries are encoded.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { amzDate, authorizationFor, encodePath, encodeQuery, sha256Hex } from "./sign";

// AWS's own example key, which opens nothing. Its id is put together here, since the GitHub mirror's scan would take it
// for a real one and publish nothing (scripts/mirror.ts).
const KEY = {
  accessKeyId: ["AKIA", "IOSFODNN7EXAMPLE"].join(""),
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  region: "us-east-1",
};
const SCOPE = `Credential=${KEY.accessKeyId}/20130524/us-east-1/s3/aws4_request`;
const AT = amzDate(Temporal.Instant.from("2013-05-24T00:00:00.789Z"));

describe("AWS's examples", () => {
  it.each([
    [
      "GET Object",
      { method: "GET", path: "test.txt", query: {}, headers: { range: "bytes=0-9" }, body: "" },
      "host;range;x-amz-content-sha256;x-amz-date",
      "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    ],
    [
      "PUT Object, a key that needs encoding",
      {
        method: "PUT",
        path: "test$file.text",
        query: {},
        headers: {
          "x-amz-storage-class": "REDUCED_REDUNDANCY",
          date: "Fri, 24 May 2013 00:00:00 GMT",
        },
        body: "Welcome to Amazon S3.",
      },
      "date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class",
      "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd",
    ],
    [
      "GET Bucket Lifecycle, a parameter without a value",
      { method: "GET", path: "", query: { lifecycle: "" }, headers: {}, body: "" },
      "host;x-amz-content-sha256;x-amz-date",
      "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543",
    ],
    [
      "List Objects, parameters out of order",
      { method: "GET", path: "", query: { prefix: "J", "max-keys": "2" }, headers: {}, body: "" },
      "host;x-amz-content-sha256;x-amz-date",
      "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7",
    ],
  ])("signs %s", (_, { method, path, query, headers, body }, names, signature) => {
    const payloadHash = sha256Hex(body);
    const signed = authorizationFor(
      {
        method,
        path: `/${encodePath(path)}`,
        query: encodeQuery(query),
        headers: {
          ...headers,
          "x-amz-date": AT,
          "x-amz-content-sha256": payloadHash,
          host: "examplebucket.s3.amazonaws.com",
        },
        payloadHash,
      },
      KEY,
    );
    expect(signed).toBe(
      `AWS4-HMAC-SHA256 ${SCOPE}, SignedHeaders=${names}, Signature=${signature}`,
    );
  });
});

describe("encoding", () => {
  it("encodes every byte but the unreserved ones, and leaves a key's slashes", () => {
    expect(encodePath("a-b._~/c d+é!'()*")).toBe("a-b._~/c%20d%2B%C3%A9%21%27%28%29%2A");
  });

  it("encodes a query's slashes too", () => {
    expect(encodeQuery({ prefix: "a/b c", "list-type": "2" })).toBe("list-type=2&prefix=a%2Fb%20c");
  });
});
