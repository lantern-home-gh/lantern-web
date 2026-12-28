// os.ts: the demo's node:os: a temporary directory in the demo's in-memory file system.

/**
 * The temporary directory.
 *
 * @returns `/tmp`.
 */
export function tmpdir(): string {
  return "/tmp";
}

/**
 * The machine's name, for loggers.
 *
 * @returns `demo`.
 */
export function hostname(): string {
  return "demo";
}
