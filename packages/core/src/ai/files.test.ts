// files.test.ts: what an AI import's file is, judged by its first bytes, and the names and paths files are kept under.

import { describe, expect, it } from "vitest";
import { importFileName, importFilePath, importImageType, sniffImportFile } from "./files";

const bytes = (...values: number[]) => new Uint8Array(values);
const ID = "0192f0c4-7a1e-7c3d-8f2a-1b2c3d4e5f60";

describe("sniffImportFile", () => {
  it("AI-2: knows a PDF and the photos providers read by their magic bytes", () => {
    expect(sniffImportFile(new TextEncoder().encode("%PDF-1.7\n"))).toEqual({ inputType: "pdf" });
    expect(sniffImportFile(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({
      inputType: "image",
      mediaType: "image/jpeg",
    });
    expect(sniffImportFile(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toMatchObject({
      mediaType: "image/png",
    });
    const webp = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
    expect(sniffImportFile(webp)).toMatchObject({ mediaType: "image/webp" });
    expect(sniffImportFile(new TextEncoder().encode("GIF89a"))).toMatchObject({
      mediaType: "image/gif",
    });
  });

  // A file is never trusted for what its name or type says, and no provider reads a HEIC or a Word file.
  it("AI-2: refuses anything else, whatever it claims to be", () => {
    expect(sniffImportFile(new TextEncoder().encode("Soccer practice Tuesday"))).toBeNull();
    expect(
      sniffImportFile(new TextEncoder().encode("\u0000\u0000\u0000\u0018ftypheic")),
    ).toBeNull();
    expect(sniffImportFile(bytes(0x50, 0x4b, 0x03, 0x04))).toBeNull();
    expect(sniffImportFile(bytes())).toBeNull();
  });
});

describe("import file names", () => {
  it("names a file for its import and finds a photo's type again", () => {
    expect(importFileName(ID, { inputType: "pdf" })).toBe(`${ID}.pdf`);
    const photo = importFileName(ID, { inputType: "image", mediaType: "image/webp" });
    expect(photo).toBe(`${ID}.webp`);
    expect(importImageType(photo)).toBe("image/webp");
    expect(importImageType(`${ID}.pdf`)).toBeNull();
  });

  // Every path comes from a name importFileName makes, so nothing reaches outside imports/.
  it("keeps every path under imports/", () => {
    expect(importFilePath(`${ID}.pdf`, { APP_DATA_DIR: "/data" })).toBe(`/data/imports/${ID}.pdf`);
    expect(() => importFilePath("../secrets.pdf", {})).toThrow();
    expect(() => importFilePath(`${ID}.pdf/../../x`, {})).toThrow();
  });
});
