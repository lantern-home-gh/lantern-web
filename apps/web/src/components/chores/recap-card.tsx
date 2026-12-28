// recap-card.tsx: one member's week, as the Recap page shows it: stars earned and spent, chores done of due, routines
// finished, and each habit's streak.
"use client";

import type { Member, MemberRecap } from "@app/shared";
import { useTranslations } from "next-intl";
import { MemberAvatar } from "@/components/member-avatar";

export interface RecapCardProps {
  readonly member: Member;
  readonly recap: MemberRecap;
  /** Whether points are on; off, the stars are left out (RWD-8). */
  readonly showPoints: boolean;
}

/**
 * The card: a region named by the member, their header in their colours with the week's stars, then a line for each
 * thing the week held, and a quiet line when it held nothing.
 *
 * @param props - The member, their week, and whether stars show.
 * @param props.member - Whose.
 * @param props.recap - Their week.
 * @param props.showPoints - Whether the stars show.
 */
export function RecapCard({ member, recap, showPoints }: RecapCardProps) {
  const t = useTranslations("chores.recap");
  const lines = [
    recap.choresDue > 0 ? t("chores", { done: recap.choresDone, due: recap.choresDue }) : null,
    recap.anyone > 0 ? t("anyone", { count: recap.anyone }) : null,
    recap.routinesFinished > 0 ? t("routines", { count: recap.routinesFinished }) : null,
  ].filter((line) => line !== null);
  const stars = showPoints
    ? [
        t("earned", { count: recap.earned }),
        recap.spent > 0 ? t("spent", { count: recap.spent }) : null,
      ]
        .filter((part) => part !== null)
        .join(" · ")
    : null;
  return (
    <section
      aria-label={member.name}
      className="flex flex-col overflow-hidden rounded-card border border-border bg-surface"
    >
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{
          backgroundColor: `var(--member-${member.color}-fill)`,
          color: `var(--member-${member.color}-ink)`,
        }}
      >
        <MemberAvatar
          name={member.name}
          color={member.color}
          emoji={member.avatarEmoji}
          buddy={member.buddyId ?? null}
          photoUrl={member.avatarUrl}
          decorative
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-title">{member.name}</span>
          {stars !== null && <span className="text-caption font-bold">{stars}</span>}
        </span>
      </div>
      <ul className="flex flex-col gap-1.5 px-4 py-3 text-body">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {recap.habits.map((habit) => (
          <li key={habit.habitId} className="flex items-center gap-2">
            <span aria-hidden>{habit.emoji ?? "⭐"}</span>
            <span className="min-w-0 flex-1 truncate">{habit.title}</span>
            <span className="text-caption font-semibold text-text-muted">
              {habit.streak.current === 0
                ? t("noStreak")
                : t(`streak.${habit.period}`, { count: habit.streak.current })}
            </span>
          </li>
        ))}
        {lines.length === 0 && recap.habits.length === 0 && (
          <li className="text-text-muted">{t("quiet")}</li>
        )}
      </ul>
    </section>
  );
}
