// row-people.ts: who a list item can be for, and who its row shows: the household's members it names, in their order,
// and which of them show as avatars and which fold into the row's "+N".

import type { Buddy, Member, MemberColor } from "@app/shared";

/** Someone an item is for, as its row shows them. */
export interface RowPerson {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly emoji: string | null;
  /** Their photo avatar's thumbnail, if they have one (PHO-1). */
  readonly photoUrl?: string | null;
  /** Their buddy avatar, if they chose one (THM-3). */
  readonly buddy?: Buddy | null;
}

/** A row's avatars, and the people its "+N" stands for (none when everyone shows). */
export interface RowAvatars {
  readonly shown: readonly RowPerson[];
  readonly rest: readonly RowPerson[];
}

/** The most avatars a row shows; past it, the last place is a "+N" for the rest. */
const MAX_AVATARS = 3;

/**
 * The members a list item can be for, or be done by, as the pickers offer them: active ones, in the household's order,
 * leaving out the contributor, whose app is Photos alone (APP-5) and whom the server refuses on an item, as it does
 * on a chore. Someone already on an item still shows on its row ({@link rowPeople}).
 *
 * @param members - The household's members, in their order.
 * @returns Those an item can be for.
 */
export function assignable(members: readonly Member[]): Member[] {
  return members.filter((member) => member.active && member.role !== "contributor");
}

/**
 * The people a row shows for an item, in the household's order: the members it names, leaving out anyone the
 * household's members don't include (while they load, no one shows).
 *
 * @param ids - Who the item is for (`itemAssignees`).
 * @param members - The household's members, in their order, or undefined while they load.
 * @returns Each one's avatar.
 */
export function rowPeople(
  ids: readonly string[],
  members: readonly Member[] | undefined,
): RowPerson[] {
  return (members ?? [])
    .filter((member) => ids.includes(member.id))
    .map((member) => ({
      id: member.id,
      name: member.name,
      color: member.color,
      emoji: member.avatarEmoji,
      photoUrl: member.avatarUrl ?? null,
      buddy: member.buddyId ?? null,
    }));
}

/**
 * Which people a row shows as avatars: everyone up to three; past that two, so that with the "+N" the row still takes
 * three places.
 *
 * @param people - Everyone the item is for, in the order shown ({@link rowPeople}).
 * @returns The avatars, then the rest.
 */
export function rowAvatars(people: readonly RowPerson[]): RowAvatars {
  const shown = people.length > MAX_AVATARS ? people.slice(0, MAX_AVATARS - 1) : people;
  return { shown, rest: people.slice(shown.length) };
}
