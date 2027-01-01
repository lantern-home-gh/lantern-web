// picture-upload.test.ts: the size a photo is sent at, and which refusal an upload's error is worded by.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import { fitWithin, pictureUploadFailure, UPLOAD_EDGE } from "./picture-upload";

describe("fitWithin", () => {
  it("PHO-1: shrinks a phone's photo to the longest edge, keeping its shape", () => {
    expect(fitWithin(4032, 3024, UPLOAD_EDGE)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, UPLOAD_EDGE)).toEqual({ width: 1200, height: 1600 });
  });

  it("PHO-1: never enlarges a small picture, and keeps a sliver at least a pixel wide", () => {
    expect(fitWithin(320, 240, UPLOAD_EDGE)).toEqual({ width: 320, height: 240 });
    expect(fitWithin(20_000, 4, UPLOAD_EDGE)).toEqual({ width: 1600, height: 1 });
  });
});

describe("pictureUploadFailure", () => {
  it("PHO-1: names the server's refusals it has words for, and anything else as failed", () => {
    const refusal = (code: string) =>
      new ApiError({ type: "about:blank", title: "", status: 422, code });
    expect(pictureUploadFailure(refusal("unsupported_file"))).toBe("unsupported_file");
    expect(pictureUploadFailure(refusal("too_many_uploads"))).toBe("too_many_uploads");
    // HOST-1: past the storage limit, trying again doesn't help, which `failed` would suggest.
    expect(pictureUploadFailure(refusal("storage_full"))).toBe("storage_full");
    expect(pictureUploadFailure(refusal("forbidden"))).toBe("failed");
    expect(pictureUploadFailure(new TypeError("Failed to fetch"))).toBe("failed");
  });
});
