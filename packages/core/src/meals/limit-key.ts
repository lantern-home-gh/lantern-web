// limit-key.ts: who an hour's limit on recipe imports and import reports counts against: each person, or each display.

import type { Principal } from "../principal";

/**
 * Who a limit counts against, for imports and import reports (FB-5).
 *
 * @param principal - Who is importing.
 * @returns A key per person, or per display for a display.
 */
export function importLimitKey(principal: Principal): string {
  switch (principal.kind) {
    case "user":
      return `user:${principal.userId}`;
    case "device":
    case "device-elevated":
      return `device:${principal.deviceId}`;
    default:
      return "anonymous";
  }
}
