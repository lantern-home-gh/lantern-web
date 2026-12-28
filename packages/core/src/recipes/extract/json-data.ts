// json-data.ts: going through a page's JSON data without knowing its whole shape, for the sites that keep a post
// somewhere deep in theirs (instagram.ts, facebook.ts).

/**
 * Parses JSON leniently.
 *
 * @param text - A script's text.
 * @returns The value, or undefined for text that isn't JSON.
 */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Every value in a JSON value, itself first, depth first in document order.
 *
 * Iterative rather than recursive: these pages nest their data dozens deep, and the walk shouldn't depend on the stack.
 *
 * @param root - The parsed value.
 * @yields Each object, array, string, number, boolean, and null in it.
 */
export function* jsonValues(root: unknown): Generator {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    yield value;
    if (value !== null && typeof value === "object") {
      const children = Object.values(value);
      for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]);
    }
  }
}
