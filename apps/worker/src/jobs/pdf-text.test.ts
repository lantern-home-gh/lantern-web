// pdf-text.test.ts: reading a PDF's text with pdf.js as the worker does, from a one-page PDF built here by hand.

import { describe, expect, it } from "vitest";
import { readPdfText } from "./pdf-text";

/**
 * A minimal PDF with one line of text on each page, its cross-reference table at the right offsets.
 *
 * @param lines - Each page's text, plain ASCII without brackets.
 * @returns The file.
 */
function pdfOf(lines: readonly string[]): Uint8Array {
  const pageIds = lines.map((_, index) => 3 + index * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(" ")}] /Count ${String(lines.length)} >>`,
  ];
  const font = 3 + lines.length * 2;
  for (const [index, line] of lines.entries()) {
    const stream = `BT /F1 18 Tf 72 720 Td (${line}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${String(4 + index * 2)} 0 R /Resources << /Font << /F1 ${String(font)} 0 R >> >> >>`,
      `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let file = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(file.length);
    file += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  }
  const xref = file.length;
  file += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  file += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  file += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new TextEncoder().encode(file);
}

describe("readPdfText", () => {
  it("AI-2: reads each page's text, in order", async () => {
    const text = await readPdfText(pdfOf(["Soccer practice Tuesday 4pm", "Swimming Saturday 9am"]));
    expect(text).toContain("Soccer practice Tuesday 4pm");
    expect(text.indexOf("Swimming")).toBeGreaterThan(text.indexOf("Soccer"));
  });

  it("AI-2: throws for a file that isn't a PDF after all", async () => {
    await expect(readPdfText(new TextEncoder().encode("%PDF-1.7\nnot really"))).rejects.toThrow();
  });
});
