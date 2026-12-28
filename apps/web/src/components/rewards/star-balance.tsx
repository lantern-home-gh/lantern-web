// star-balance.tsx: a member's points, large, as the top of their Rewards column shows them; below zero says so
// plainly.

"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export interface StarBalanceProps {
  /** The balance, which may be below zero. */
  readonly balance: number;
  readonly className?: string;
}

/**
 * The balance: a star and the number, in coral with a minus sign below zero, and in words for screen readers.
 *
 * @param props - The balance.
 * @param props.balance - The member's points.
 * @param props.className - Extra classes.
 */
export function StarBalance({ balance, className }: StarBalanceProps) {
  const t = useTranslations("rewards.balance");
  const below = balance < 0;
  return (
    <p
      className={cn(
        "flex items-baseline gap-1.5 text-wordmark tabular-nums",
        below ? "text-member-coral-ink" : "text-text",
        className,
      )}
    >
      <span aria-hidden className="text-member-sunflower-accent">
        ★
      </span>
      <span aria-hidden>{below ? `−${String(-balance)}` : balance}</span>
      <span className="sr-only">
        {below ? t("below", { count: -balance }) : t("stars", { count: balance })}
      </span>
    </p>
  );
}
