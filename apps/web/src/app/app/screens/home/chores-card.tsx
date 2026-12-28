// chores-card.tsx: Home's chores card: each member's day under a heading with their progress ring, each chore checked
// off or undone with a tap, then anyone's; on a display, the members on screen and the chores shown on displays.
"use client";

import { placeAnyoneDone, type MemberRole } from "@app/shared";
import { UsersIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
import { CELEBRATIONS, Celebration, type CelebrationKind } from "@/components/celebration";
import { LoadingLines } from "@/components/loading-skeletons";
import { ChoreCard } from "@/components/chores/chore-card";
import { MemberHeading } from "@/components/chores/member-heading";
import { DashboardCard } from "@/components/dashboard";
import { MovingRow } from "@/components/moving-row";
import { useCelebrationSound } from "@/lib/celebrate";
import { useChoreChecks } from "@/lib/chore-checks";
import { useChoreRows } from "@/lib/chore-rows";
import { useChoreProgress } from "@/lib/chore-progress";
import type { Surface } from "@/lib/navigation";
import { useChoreDayView, type ChoreOccurrenceShown } from "@/lib/offline-chores";
import { useFocusHandoff } from "@/lib/use-focus-handoff";
import { useHousehold } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { cardPath } from "./cards";

/**
 * A column's chores as the card lists them: the open ones first, then the done ones, kept so an undo is one tap; a
 * chore done or undone stays where it was for a moment, then slides to its place, never leaving the list to come back
 * (`useChoreRows`, #693, #2045).
 *
 * @param props - The chores and how to show one.
 * @param props.occurrences - The column's chores today.
 * @param props.card - A chore's card, given whether it is the column's last one open.
 */
function ChoreList({
  occurrences,
  card,
}: {
  readonly occurrences: readonly ChoreOccurrenceShown[];
  readonly card: (occurrence: ChoreOccurrenceShown, lastOpen: boolean) => ReactNode;
}) {
  const { open, done, openCount, listRef } = useChoreRows(occurrences);
  if (open.length === 0 && done.length === 0) return null;
  return (
    <ul ref={listRef} className="flex flex-col">
      {[...open, ...done].map((row) => (
        <li key={row.key}>
          <MovingRow motion={row.motion} focusKey={row.key} moveKey={row.key}>
            {card(row.occurrence, openCount === 1 && row.occurrence.completion === null)}
          </MovingRow>
        </li>
      ))}
    </ul>
  );
}

/**
 * The chores card (DASH-1): today's chores, checked off here as on the Chores screen, through the same rules
 * (`useChoreChecks`; docs/decisions/613-chores-on-home.md).
 *
 * @param props - The surface, the members it shows, and who is looking.
 * @param props.surface - The app or a display.
 * @param props.memberIds - The members a display shows, or null for everyone; a display's header chips narrow them.
 * @param props.role - In the app, the signed-in member's role: a child checks their own and anyone's, the contributor
 *   none. None on a display, which checks anyone's.
 * @param props.selfId - In the app, the signed-in member, credited with anyone's chores.
 */
export function ChoresCard({
  surface,
  memberIds,
  role,
  selfId,
}: {
  readonly surface: Surface;
  readonly memberIds: readonly string[] | null;
  readonly role?: MemberRole | null;
  readonly selfId?: string | null;
}) {
  const t = useTranslations("app.home.chores");
  const chores = useTranslations("app.chores");
  const cards = useTranslations("app.home.cards");
  const household = useHousehold();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const rows = useChoreProgress(memberIds);
  // Anyone's chores still to do, from the day read the rows come from: one someone did shows under them (#1188).
  const day = useChoreDayView(today).data;
  const anyone = day === undefined ? [] : placeAnyoneDone(day.columns, day.anyone).anyone;
  const checks = useChoreChecks({
    surface,
    from: "home",
    role,
    selfId,
    day: today,
    today,
    whoIds: (rows ?? []).map((row) => row.member.id),
  });
  // A member's last chore done here celebrates over the card, as over their column on the Chores screen (THM-2).
  const [celebrating, setCelebrating] = useState<CelebrationKind | null>(null);
  const [turn, setTurn] = useState(0);
  const chime = useCelebrationSound();
  const celebrate = () => {
    setCelebrating(CELEBRATIONS[turn % CELEBRATIONS.length] ?? "confetti");
    setTurn(turn + 1);
    chime();
  };
  // A chore checked off leaves the open ones for the done ones: the focus follows it, or else the card's title takes it,
  // rather than the page (#1397).
  const headingRef = useRef<HTMLHeadingElement>(null);
  const handoffRef = useFocusHandoff(() => headingRef.current);
  const list = (occurrences: readonly ChoreOccurrenceShown[], columnId: string | null) => (
    <ChoreList
      occurrences={occurrences}
      card={(occurrence, lastOpen) => (
        <ChoreCard
          compact
          {...checks.cardProps(
            occurrence,
            columnId,
            columnId !== null && lastOpen ? celebrate : undefined,
          )}
        />
      )}
    />
  );
  return (
    <DashboardCard
      title={cards("chores")}
      href={cardPath(surface, "chores")}
      headingRef={headingRef}
    >
      <div ref={handoffRef} className="relative flex flex-col gap-3">
        {rows === undefined ? (
          <LoadingLines label={t("loading")} />
        ) : rows.length === 0 && anyone.length === 0 ? (
          <p className="text-body text-text-muted">{t("empty")}</p>
        ) : (
          <>
            {/* Each member's chores under a heading laid out as anyone's is, so neither reads as a chore. */}
            {rows.map((row) => (
              <section
                key={row.member.id}
                aria-label={row.member.name}
                className="flex flex-col gap-1"
              >
                <MemberHeading row={row} />
                {list(row.occurrences, row.member.id)}
              </section>
            ))}
            {anyone.length > 0 && (
              <section aria-label={chores("anyone")} className="flex flex-col gap-1">
                {/* An icon in the avatars' slot, so ANYONE starts where the members' names do (#715). */}
                <h3 className="flex min-h-10 items-center gap-3 text-caption font-bold tracking-wide text-text-muted uppercase">
                  <span aria-hidden className="flex w-8 shrink-0 justify-center">
                    <UsersIcon className="size-5" />
                  </span>
                  {chores("anyone")}
                </h3>
                {list(anyone, null)}
              </section>
            )}
          </>
        )}
        {celebrating !== null && (
          <Celebration
            kind={celebrating}
            onDone={() => {
              setCelebrating(null);
            }}
          />
        )}
      </div>
      {checks.whoDialog}
    </DashboardCard>
  );
}
