// habit-list.tsx: every habit under All chores, paused ones too, each with whose it is and its target in words, and
// Add habit for those who may.
"use client";

import type { Habit } from "@app/shared";
import { PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useHabits, useMembers } from "@/lib/queries";

/**
 * The list, in the order the habits were made, under its own heading.
 *
 * @param props - What a press does.
 * @param props.onOpen - Called with a habit's id when it's pressed; none leaves the rows as text.
 * @param props.onAdd - Called by Add habit; none leaves it out.
 */
export function HabitList({
  onOpen,
  onAdd,
}: {
  readonly onOpen?: (habitId: string) => void;
  readonly onAdd?: () => void;
}) {
  const t = useTranslations("app.chores.habits");
  const habits = useHabits();
  const members = useMembers();
  const row = (habit: Habit): ReactNode => (
    <>
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xl"
      >
        {habit.emoji ?? "⭐"}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-bold">{habit.title}</span>
        <span className="text-caption text-text-muted">
          {t(`details.${habit.period}`, {
            name: members.data?.find((member) => member.id === habit.memberId)?.name ?? "",
            count: habit.target,
          })}
        </span>
      </span>
      {!habit.active && (
        <span className="rounded-pill bg-surface-muted px-2.5 py-0.5 text-caption font-bold text-text-muted">
          {t("paused")}
        </span>
      )}
    </>
  );
  const rowClass =
    "flex w-full items-center gap-3 rounded-card border border-border bg-surface p-3 text-left";
  return (
    <section aria-labelledby="habits-heading" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 id="habits-heading" className="flex-1 text-title">
          {t("title")}
        </h3>
        {onAdd !== undefined && (
          <Button variant="outline" onClick={onAdd}>
            <PlusIcon />
            {t("add")}
          </Button>
        )}
      </div>
      {habits.data?.length === 0 && <p className="text-body text-text-muted">{t("none")}</p>}
      <ul className="flex flex-col gap-2">
        {(habits.data ?? []).map((habit) => (
          <li key={habit.id}>
            {onOpen === undefined ? (
              <div className={rowClass}>{row(habit)}</div>
            ) : (
              <button
                type="button"
                className={`${rowClass} hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
                onClick={() => {
                  onOpen(habit.id);
                }}
              >
                {row(habit)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
