// settings-shapes.ts: settings schemas for clients of different versions: read field by field, each falling back to
// its default, and written as only the fields sent, so a field an older client doesn't know keeps its stored value.

import * as z from "zod";

/** Each field of a schema's shape, falling back to its own default when it doesn't read. */
export type Lenient<Shape extends Record<string, z.ZodType>> = {
  [Key in keyof Shape]: z.ZodCatch<Shape[Key]>;
};

/**
 * Settings as written: every field of every nested object optional, or null to put it back to its default; lists and
 * other values whole.
 */
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [Key in keyof T]?: DeepPartial<T[Key]> | null }
    : T;

/**
 * A shape whose every field falls back to its default rather than failing: settings written by a later version (a new
 * theme, after a rollback) or read by an older bundle (an open tab, a pinned app) lost every setting when one field
 * didn't read (#1351).
 *
 * @param shape - The shape; every field has a default or is optional.
 * @returns The lenient shape.
 */
export function lenientShape<Shape extends Record<string, z.ZodType>>(
  shape: Shape,
): Lenient<Shape> {
  return Object.fromEntries(
    Object.entries(shape).map(([key, field]) => [
      key,
      field.catch(() => {
        const fallback = field.safeParse(undefined);
        return fallback.success ? fallback.data : undefined;
      }),
    ]),
  ) as Lenient<Shape>;
}

/**
 * A field as written: its default taken off, and a nested object's fields made writable in turn.
 *
 * @param field - The field.
 * @returns The field without defaults.
 */
function writable(field: z.ZodType): z.ZodType {
  let inner: z.ZodType = field;
  while (inner instanceof z.ZodDefault || inner instanceof z.ZodPrefault) {
    inner = inner.unwrap() as z.ZodType;
  }
  return inner instanceof z.ZodObject ? writableObject(inner) : inner;
}

/**
 * An object schema for writes: every field optional and without its default, nested objects too, so a body holds only
 * what its client sent, and null puts a field back to its default (a display's own Home arrangement dropped for the
 * household's, say). Defaulting a field the client left out (one added after its bundle was built) overwrote the
 * stored value with the default (#1351). The server merges what was sent over what's stored ({@link mergeSettings}) and
 * checks the result against the full schema, whose refinements this one leaves out.
 *
 * @param schema - The settings schema, with defaults.
 * @returns The schema for writes.
 */
export function writableObject<Schema extends z.ZodObject>(
  schema: Schema,
): z.ZodType<DeepPartial<z.output<Schema>>, DeepPartial<z.input<Schema>>> {
  return z.object(
    Object.fromEntries(
      Object.entries(schema.shape).map(([key, field]) => [
        key,
        writable(field as z.ZodType)
          .nullable()
          .optional(),
      ]),
    ),
  ) as unknown as z.ZodType<DeepPartial<z.output<Schema>>, DeepPartial<z.input<Schema>>>;
}

/**
 * Settings sent merged over the stored: each field sent replaces the stored one, a nested object merged field by field,
 * a list or any other value whole, and null removes it, so it reads as its default; fields not sent, and keys another
 * module keeps in the blob, stay.
 *
 * @param stored - The stored settings, as an object.
 * @param sent - What the client sent.
 * @returns The merged settings.
 */
export function mergeSettings(
  stored: Readonly<Record<string, unknown>>,
  sent: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...stored };
  for (const [key, value] of Object.entries(sent)) {
    if (value === undefined) continue;
    if (value === null) {
      // Removed, so it reads as its default.
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the blob is a plain record keyed by setting
      delete merged[key];
      continue;
    }
    const before = merged[key];
    merged[key] =
      isPlainObject(value) && isPlainObject(before) ? mergeSettings(before, value) : value;
  }
  return merged;
}

/**
 * Whether a value is a plain object, not a list or null.
 *
 * @param value - The value.
 * @returns True for an object that isn't a list.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
