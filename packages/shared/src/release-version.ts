// release-version.ts: Lantern's release versions, `X.Y.Z` or a beta's `X.Y.Z-beta.N`, and their order, so the update
// check and the app tell a newer release the same way.

// A beta's N counts from 1, as the release workflow's tag check does. The capture groups are X, Y, Z, and N.
const RELEASE_VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.([1-9]\d*))?$/;

/**
 * Whether a version is a release's: `X.Y.Z`, or `X.Y.Z-beta.N` with N from 1. A build from a branch (`dev`,
 * `<branch>-<sha>`, a dry run's `0.0.0-dryrun`) isn't.
 *
 * @param version - `APP_VERSION`, or a release's tag without its `v`.
 * @returns True for a release's version.
 */
export function isReleaseVersion(version: string): boolean {
  return RELEASE_VERSION.test(version);
}

/**
 * Orders two release versions: by X, Y, and Z as numbers, then a beta before its release, and a release's betas by N,
 * so 1.0.0-beta.1 < 1.0.0-beta.2 < 1.0.0 < 1.0.1. A build that isn't a release compares with nothing, since it was
 * built from a branch and has no place in that order.
 *
 * @param a - A version, without the tag's `v`.
 * @param b - The version to compare it with.
 * @returns -1 when `a` comes before `b`, 1 when after, 0 for the same release, and null when either isn't a release's
 *   version ({@link isReleaseVersion}).
 */
export function compareReleases(a: string, b: string): -1 | 0 | 1 | null {
  const left = orderOf(a);
  const right = orderOf(b);
  if (left === null || right === null) return null;
  const difference = left.map((part, index) => part - (right[index] ?? 0)).find((d) => d !== 0);
  if (difference === undefined) return 0;
  return difference < 0 ? -1 : 1;
}

// X, Y, Z, and the beta's N as numbers. A release has no N, so it takes the largest, and follows all its betas.
function orderOf(version: string): number[] | null {
  const match = RELEASE_VERSION.exec(version);
  if (match === null) return null;
  const [, x = "", y = "", z = "", beta] = match;
  return [x, y, z].map(Number).concat(beta === undefined ? Number.MAX_SAFE_INTEGER : Number(beta));
}
