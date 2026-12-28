// stream.ts: the demo's node:stream: what the media route calls of it. The demo's file reads are web streams already
// (fs.ts), so turning one into a web stream passes it through.

export const Readable = {
  /**
   * A stream as a web stream.
   *
   * @param stream - A web stream from the demo's `createReadStream`.
   * @returns The same stream.
   */
  toWeb<T>(stream: ReadableStream<T>): ReadableStream<T> {
    return stream;
  },
};
