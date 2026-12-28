// chore-progress.ts: today's chores as each member's progress, for Home's chores card and a display's Today panel:
// done against due, and the next one to do.
"use client";

import { placeAnyoneDone } from "@app/shared";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { shownMembers } from "@/app/display/meals-choice";
import { MEMBERS_PARAM, readVisible } from "@/app/app/header";
import type { MemberProgressRow } from "@/components/chores/member-progress";
import { useChoreDayView, type ChoreOccurrenceShown } from "./offline-chores";
import { useHousehold, useMembers } from "./queries";
import { useNow } from "./use-now";

/** A member's progress, with the chores it counts, for Home's card to list (#613). */
export interface ChoreProgressRow extends MemberProgressRow {
  readonly occurrences: readonly ChoreOccurrenceShown[];
}

/**
 * Each member's progress today, through the day's overlay, so a chore checked offline counts at once, with anyone's
 * chores they did among theirs (`placeAnyoneDone`). On a display the day read leaves out the chores kept off displays
 * (#535).
 *
 * @param memberIds - The members a display shows, or null for everyone; the header's chips narrow them.
 * @returns A row per member who does chores, in the household's order, or undefined before the day has loaded.
 */
export function useChoreProgress(
  memberIds: readonly string[] | null,
): readonly ChoreProgressRow[] | undefined {
  const t = useTranslations("app.home.chores");
  const household = useHousehold();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const { data } = useChoreDayView(today);
  const members = useMembers();
  const params = useSearchParams();
  const shown = shownMembers(memberIds, readVisible(params.get(MEMBERS_PARAM)));
  if (data === undefined) return undefined;
  // Anyone's chores a member did count as theirs (#1188), listed under them on Home's card.
  return placeAnyoneDone(data.columns, data.anyone).columns.flatMap((column) => {
    const member = members.data?.find((entry) => entry.id === column.memberId);
    if (member === undefined || (shown !== null && !shown.includes(member.id))) return [];
    const total = column.occurrences.length;
    const done = column.occurrences.filter((occurrence) => occurrence.completion !== null).length;
    const next = column.occurrences.find((occurrence) => occurrence.completion === null);
    return [
      {
        member,
        done,
        total,
        caption:
          total === 0
            ? t("none")
            : next === undefined
              ? t("allDone")
              : t("next", { title: next.title }),
        label: t("progress", { done, total }),
        occurrences: column.occurrences,
      },
    ];
  });
}
