// goal-progress.tsx: how close a member is to the reward they're saving for: a bar, and the stars in words.

"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { goalProgress } from "./reward-state";

export interface GoalProgressProps {
  /** The reward saved for. */
  readonly title: string;
  readonly balance: number;
  readonly cost: number;
  readonly className?: string;
}

/**
 * The goal: its title, a progress bar, and "12 of 40 stars", or that it can be asked for now.
 *
 * @param props - The goal and the balance.
 * @param props.title - The reward's title.
 * @param props.balance - The member's points.
 * @param props.cost - The reward's cost.
 * @param props.className - Extra classes.
 */
export function GoalProgress({ title, balance, cost, className }: GoalProgressProps) {
  const t = useTranslations("rewards.goal");
  const { saved, percent, reached } = goalProgress(balance, cost);
  const words = reached ? t("reached") : t("progress", { saved, cost });
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span className="flex items-baseline justify-between gap-2 text-caption font-semibold">
        <span className="truncate">{t("savingFor", { title })}</span>
        <span className="shrink-0 text-text-muted">{words}</span>
      </span>
      <div
        role="progressbar"
        aria-label={t("savingFor", { title })}
        aria-valuemin={0}
        aria-valuemax={cost}
        aria-valuenow={saved}
        aria-valuetext={words}
        className="h-2.5 overflow-hidden rounded-pill bg-surface-muted"
      >
        <div
          className={cn(
            "h-full rounded-pill",
            reached ? "bg-member-mint-accent" : "bg-member-sunflower-accent",
          )}
          style={{ width: `${String(percent)}%` }}
        />
      </div>
    </div>
  );
}
