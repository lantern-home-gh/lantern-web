// libheif-js.d.ts: types for the part of libheif-js Lantern uses. The package's own declarations describe the raw
// Emscripten module, not the HeifDecoder wrapper that its README documents.

declare module "libheif-js/wasm-bundle" {
  /** One top-level image of a HEIF file. Its size is the size after the file's rotation, mirroring, and crop. */
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary(): boolean;
    /**
     * Decodes the image into `target.data` as RGBA, with the file's transformations applied, then calls back with the
     * target, or null when decoding failed.
     */
    display(
      target: { data: Uint8ClampedArray; width: number; height: number },
      callback: (result: unknown) => void,
    ): void;
    free(): void;
  }

  /** Parses HEIF files. */
  interface HeifDecoder {
    /** The file's top-level images, or none when it can't be parsed (libheif logs why to the console). */
    decode(bytes: Uint8Array): HeifImage[];
  }

  const libheif: { readonly HeifDecoder: new () => HeifDecoder };
  export default libheif;
}
