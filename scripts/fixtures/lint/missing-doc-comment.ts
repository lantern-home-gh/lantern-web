// missing-doc-comment.ts: exports without TSDoc; lint must report each one.

export function add(a: number, b: number): number {
  return a + b;
}

export const subtract = (a: number, b: number): number => a - b;

export class Counter {
  count = 0;
}

export default function main(): void {
  // Default exports, such as Next.js pages and route modules, need TSDoc too.
}
