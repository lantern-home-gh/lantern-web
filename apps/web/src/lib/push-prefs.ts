// push-prefs.ts: which kinds of notification More → Notifications offers whom, as plain choices the page renders.

import type { MemberRole, PushPrefs } from "@app/shared";

/** A kind of notification: a prefs field that turns one on. */
export type PushKind = Exclude<keyof PushPrefs, "eventLeadMinutes" | "showDetails">;

/**
 * The switches a member sees, in the page's order. Reward requests and the household's chore reminders are for those
 * who decide requests and look after the household (admins and adults, as MEM-1's approval row has it); everyone
 * gets their own decisions, events, and chores.
 *
 * @param role - The signed-in member's role.
 * @returns The kinds to offer.
 */
export function kindsFor(role: MemberRole): readonly PushKind[] {
  const deciding = role === "admin" || role === "adult";
  return [
    ...(deciding ? (["rewardRequests"] as const) : []),
    "rewardDecisions",
    "eventReminders",
    "choreReminders",
    ...(deciding ? (["householdChoreReminders"] as const) : []),
  ];
}

/**
 * Prefs with one field changed, for sending whole: the server replaces a browser's prefs with what it's sent.
 *
 * @param prefs - The prefs as they stand.
 * @param key - The field.
 * @param value - Its new value.
 * @returns New prefs.
 */
export function withPref<Key extends keyof PushPrefs>(
  prefs: PushPrefs,
  key: Key,
  value: PushPrefs[Key],
): PushPrefs {
  return { ...prefs, [key]: value };
}
