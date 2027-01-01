// listing.test.ts: reading a page of a listing: what each service may write, and that anything but a whole page is
// refused, so a sweep never takes a broken answer for an empty bucket.

import { describe, expect, it } from "vitest";
import { dateOf, readPage } from "./listing";

const ROOT =
  '<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">';
const ENTRY =
  "<Contents><Key>a/1</Key><LastModified>2031-05-24T00:00:00.000Z</LastModified><Size>12</Size></Contents>";

/**
 * A page around some XML.
 *
 * @param inside - What's in it.
 * @returns The answer's body.
 */
const page = (inside: string) => `${ROOT}${inside}</ListBucketResult>`;

describe("readPage", () => {
  it("reads keys with entities, and the next page's token before or after them", () => {
    const odd = ENTRY.replace("a/1", "a/&lt;x&gt; &amp;amp; &#39;&#x1F600;");
    const token =
      "<IsTruncated>true</IsTruncated><NextContinuationToken>t&amp;1</NextContinuationToken>";
    for (const xml of [page(token + ENTRY + odd), page(ENTRY + odd + token)]) {
      const read = readPage(xml, "a/");
      expect(read?.entries.map(({ key, size }) => [key, size])).toEqual([
        ["a/1", 12],
        ["a/<x> &amp; '\u{1F600}", 12],
      ]);
      expect(read?.entries[0]?.lastModified.toString()).toBe("2031-05-24T00:00:00Z");
      expect(read?.next).toBe("t&1");
    }
  });

  it("reads an empty page", () => {
    expect(readPage(page("<IsTruncated>false</IsTruncated>"), "a/")).toEqual({
      entries: [],
      next: null,
    });
  });

  it.each([
    ["nothing", ""],
    ["another document", "<html></html>"],
    ["a page cut short", `${ROOT}<IsTruncated>false</IsTruncated>${ENTRY}`],
    ["a page that doesn't say whether it's the last", page(ENTRY)],
    ["more to come without a token", page(`<IsTruncated>true</IsTruncated>${ENTRY}`)],
    [
      "an object without a size",
      page(`<IsTruncated>false</IsTruncated>${ENTRY.replace("12", "")}`),
    ],
    [
      "an object without a time",
      page(`<IsTruncated>false</IsTruncated>${ENTRY.replace("2031", "x")}`),
    ],
    [
      "a key outside the prefix",
      page(`<IsTruncated>false</IsTruncated>${ENTRY.replace("a/1", "b/1")}`),
    ],
    [
      "the token it was asked with",
      page("<IsTruncated>true</IsTruncated><NextContinuationToken>before</NextContinuationToken>"),
    ],
  ])("refuses %s", (_, xml) => {
    expect(readPage(xml, "a/", "before")).toBeNull();
  });
});

it("dateOf reads an answer's Date, and makes none up", () => {
  expect(dateOf("Sat, 24 May 2031 08:30:00 GMT")?.toString()).toBe("2031-05-24T08:30:00Z");
  expect(dateOf(null)).toBeNull();
  expect(dateOf("yesterday")).toBeNull();
});
