// repeat-list.tsx: the Plan page's monthly repeats: each one's payee, amount, category, and day, changed in place or
// stopped after a confirmation, online only.
"use client";

import { formatMoney, type BudgetRepeat } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { AmountInput } from "@/components/budget/amount-input";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetCategories, useBudgetRepeats } from "@/lib/queries";
import { useRepeatWrites } from "./budget-writes";

/** The days of the month a repeat can fall on; a shorter month takes its last day. */
const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

/**
 * The signed-in adult's repeats (BUD-3), made with Repeat monthly in the transaction editor; nothing while there are
 * none, so the page doesn't grow an empty section for those who never repeat anything.
 */
export function RepeatList() {
  const t = useTranslations("app.budget.repeats");
  const repeats = useBudgetRepeats(true).data ?? [];
  const headingRef = useRef<HTMLHeadingElement>(null);
  if (repeats.length === 0) return null;
  return (
    <section aria-labelledby="budget-repeats" className="flex flex-col gap-2">
      <h2 id="budget-repeats" ref={headingRef} tabIndex={-1} className="text-body font-extrabold">
        {t("title")}
      </h2>
      <p className="text-caption text-text-muted">{t("hint")}</p>
      <ul className="flex flex-col divide-y divide-border">
        {repeats.map((repeat) => (
          <RepeatRow
            key={repeat.id}
            repeat={repeat}
            // A stopped repeat's row goes, so the focus goes back to the section's heading.
            onStopped={() => headingRef.current?.focus()}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * One repeat: what it is, its amount in place (a split one's fixed, since its parts add up to it), its day of the month,
 * when the next copy comes, and Stop, which asks first.
 *
 * @param props - The row.
 * @param props.repeat - The repeat.
 * @param props.onStopped - Hands the focus on once it's stopped.
 */
function RepeatRow({
  repeat,
  onStopped,
}: {
  readonly repeat: BudgetRepeat;
  readonly onStopped: () => void;
}) {
  const t = useTranslations("app.budget.repeats");
  const locale = useLocale();
  const money = useBudgetMoney();
  const writes = useRepeatWrites();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const category = useBudgetCategories(true).data?.find(
    (candidate) => candidate.id === repeat.entry.categoryId,
  );
  const name = repeat.entry.payee ?? category?.name ?? "";
  const split = (repeat.entry.split?.length ?? 0) > 1;
  const failure = () => {
    setFailed(true);
  };

  return (
    <li className="flex flex-wrap items-center gap-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold">{name}</span>
        <span className="text-caption text-text-muted">
          {t("next", {
            month: repeat.nextMonth
              .toPlainDate({ day: 1 })
              .toLocaleString(locale, { month: "long", year: "numeric" }),
          })}
          {split && ` · ${t("split")}`}
        </span>
        {failed && (
          <span role="alert" className="text-caption text-member-coral-ink">
            {t("error")}
          </span>
        )}
      </div>
      {split ? (
        <span className="tabular-nums">{formatMoney(BigInt(repeat.entry.amount), money)}</span>
      ) : (
        <AmountInput
          label={t("amountOf", { name })}
          minor={BigInt(repeat.entry.amount)}
          expression={null}
          money={money}
          onCommit={(value) => {
            // A repeat moves some money every month; clearing the field keeps the amount it had.
            if (value === null || value.minor === 0n) return;
            setFailed(false);
            writes.update.mutate(
              { id: repeat.id, patch: { entry: { ...repeat.entry, amount: Number(value.minor) } } },
              { onError: failure },
            );
          }}
        />
      )}
      <SelectField
        label={t("dayOf", { name })}
        value={String(repeat.dayOfMonth)}
        onValueChange={(day) => {
          setFailed(false);
          writes.update.mutate(
            { id: repeat.id, patch: { dayOfMonth: Number(day) } },
            { onError: failure },
          );
        }}
        options={DAYS.map((day) => ({ value: String(day), label: t("day", { day }) }))}
      />
      {confirming ? (
        <Button
          type="button"
          variant="destructive"
          pending={writes.stop.isPending}
          onClick={() => {
            writes.stop.mutate({ id: repeat.id }, { onSuccess: onStopped, onError: failure });
          }}
        >
          {t("confirmStop")}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setConfirming(true);
          }}
        >
          {t("stop")}
        </Button>
      )}
    </li>
  );
}
