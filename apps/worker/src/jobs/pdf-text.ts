// pdf-text.ts: a PDF's text for AI imports, read with pdf.js in the worker, so pdf.js stays out of the web's bundle.

// The legacy build runs without a DOM. Its worker module is imported here and handed over on globalThis, which pdf.js
// looks for before trying to load `pdf.worker.mjs` beside itself, a file the worker's single bundle doesn't have.

/** The most pages read: a term's schedule fits, and a huge PDF can't keep the worker busy. */
const MAX_PAGES = 30;

// NOTE: the parts of pdf.js used here, typed by hand: its worker module ships no types, and these few calls are
// all the reader needs.
interface PdfText {
  readonly items: readonly ({ readonly str: string; readonly hasEOL: boolean } | object)[];
}
interface PdfDocument {
  readonly numPages: number;
  getPage: (number: number) => Promise<{ getTextContent: () => Promise<PdfText> }>;
}
interface PdfJs {
  getDocument: (source: {
    readonly data: Uint8Array;
    readonly isEvalSupported: boolean;
    readonly useSystemFonts: boolean;
    readonly disableFontFace: boolean;
    readonly verbosity: number;
  }) => { readonly promise: Promise<PdfDocument>; destroy: () => Promise<void> };
}

/**
 * Reads a PDF's text, page by page, a line between pages. Fonts aren't loaded: only the text is wanted, so no font
 * data is fetched or bundled, and nothing leaves the server.
 *
 * @param bytes - The PDF.
 * @returns Its text; empty for a scan, whose pages are only pictures.
 * @throws Error for a file pdf.js can't open.
 */
export async function readPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJs;
  const worker: unknown = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
  // pdf.js keeps the buffer, so it gets a copy.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    const pages: string[] = [];
    for (let number = 1; number <= Math.min(document.numPages, MAX_PAGES); number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : ""))
          .join(""),
      );
    }
    return pages.join("\n\n");
  } finally {
    // The loading task owns the document and its fake worker; destroying it frees both, opened or not.
    await task.destroy();
  }
}
