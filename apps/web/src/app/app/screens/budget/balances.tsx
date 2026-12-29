// balances.tsx: the budget's Balances page: who owes whom from splits, the splits and repayments behind each balance,
// and Settle up, which records a repayment that counts as neither spending nor income.
"use client";

import {
  amountFieldText,
  formatMoney,
  newUuidv7,
  readAmount,
  type BudgetBalance,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { DateField } from "@/components/date-field";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { useBudgetBalances, useHousehold, useMembers } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

/**
 * The Balances page (BUD-5): the signed-in adult's own balances, whichever budget the top bar shows, since only the two
 * adults in a balance see it.
 *
 * @param props - Who is signed in.
 * @param props.meId - The signed-in adult.
 */
export function BalancesPage({ meId }: { readonly meId: string }) {
  const t = useTranslations("app.budget.balances");
  const balances = useBudgetBalances(true);
  const [settling, setSettling] = useState<BudgetBalance | null>(null);
  if (balances.data === undefined) {
    return balances.isPending ? (
      <LoadingRows label={t("loading")} rows={3} circle />
    ) : (
      <p role="status" className="text-body text-text-muted">
        {t("unavailable")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {balances.data.length === 0 ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        balances.data.map((balance) => (
          <BalanceCard
            key={balance.memberId}
            balance={balance}
            onSettle={() => {
              setSettling(balance);
            }}
          />
        ))
      )}
      <SettleDialog
        balance={settling}
        meId={meId}
        onClose={() => {
          setSettling(null);
        }}
      />
    </div>
  );
}

/**
 * The words for a balance: who owes whom, or settled.
 *
 * @param amount - The balance, above zero when the other owes the reader.
 * @returns Which phrase applies.
 */
function direction(amount: number): "theyOwe" | "youOwe" | "settled" {
  return amount > 0 ? "theyOwe" : amount < 0 ? "youOwe" : "settled";
}

/**
 * One balance: who owes whom and how much, Settle up, and the splits and repayments behind it, newest first.
 *
 * @param props - The balance.
 * @param props.balance - It.
 * @param props.onSettle - Opens Settle up.
 */
function BalanceCard({
  balance,
  onSettle,
}: {
  readonly balance: BudgetBalance;
  readonly onSettle: () => void;
}) {
  const t = useTranslations("app.budget.balances");
  const locale = useLocale();
  const money = useBudgetMoney();
  const name = useMembers("all").data?.find((member) => member.id === balance.memberId)?.name ?? "";
  const amount = formatMoney(BigInt(Math.abs(balance.amount)), money);
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-body font-extrabold">
            {t(direction(balance.amount), { name, amount })}
          </h2>
          {balance.amount !== 0 && (
            <Button type="button" onClick={onSettle}>
              {t("settleUp")}
            </Button>
          )}
        </div>
        <ul aria-label={t("behind", { name })} className="flex flex-col gap-1 text-body">
          {balance.items.map((item) => (
            <li key={`${item.kind}:${item.id}`} className="flex items-center gap-3">
              <span className="w-20 shrink-0 text-caption text-text-muted">
                {item.date.toLocaleString(locale, { day: "numeric", month: "short" })}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {item.kind === "split"
                  ? (item.label ?? t("noPayee"))
                  : t("repayment", { note: item.label ?? "" })}
              </span>
              <span className={cn("tabular-nums", item.amount < 0 && "text-member-coral-ink")}>
                {formatMoney(BigInt(item.amount), money, { signDisplay: "exceptZero" })}
              </span>
              {item.kind === "settlement" && <TakeBack id={item.id} />}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * A repayment's Take back, which spins until the server has taken it back or it's queued offline.
 *
 * @param props - The button.
 * @param props.id - The repayment.
 */
function TakeBack({ id }: { readonly id: string }) {
  const t = useTranslations("app.budget.balances");
  const writes = useBudgetWrites();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      pending={writes.pending}
      onClick={() => {
        void writes.unsettle(id);
      }}
    >
      {t("takeBack")}
    </Button>
  );
}

/**
 * Settle up (BUD-5): the amount, the whole balance to start with, the day, and a note, recorded from whoever owes to
 * whoever is owed, queued offline like transactions.
 *
 * @param props - The dialog.
 * @param props.balance - The balance being settled, or null for closed.
 * @param props.meId - The signed-in adult.
 * @param props.onClose - Closes it.
 */
function SettleDialog({
  balance,
  meId,
  onClose,
}: {
  readonly balance: BudgetBalance | null;
  readonly meId: string;
  readonly onClose: () => void;
}) {
  const t = useTranslations("app.budget.balances");
  return (
    <ResponsiveDialog
      open={balance !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{t("settleUp")}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      {balance !== null && <SettleForm balance={balance} meId={meId} onDone={onClose} />}
    </ResponsiveDialog>
  );
}

/**
 * Settle up's form, seeded with the whole balance.
 *
 * @param props - The form.
 * @param props.balance - The balance.
 * @param props.meId - The signed-in adult.
 * @param props.onDone - Closes the dialog once recorded or queued.
 */
function SettleForm({
  balance,
  meId,
  onDone,
}: {
  readonly balance: BudgetBalance;
  readonly meId: string;
  readonly onDone: () => void;
}) {
  const t = useTranslations("app.budget.balances");
  const locale = useLocale();
  const money = useBudgetMoney();
  const household = useHousehold();
  const writes = useBudgetWrites();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const [amount, setAmount] = useState(() =>
    amountFieldText(BigInt(Math.abs(balance.amount)), money),
  );
  const [date, setDate] = useState(today.toString());
  const [note, setNote] = useState("");
  const [error, setError] = useState(false);
  const read = readAmount(amount, money);
  // Whoever owes pays: they owe me, so they paid me back; I owe them, so I paid them.
  const theyPay = balance.amount > 0;

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (!read.ok || read.minor <= 0n) {
          setError(true);
          return;
        }
        writes
          .settle({
            id: newUuidv7(),
            fromMemberId: theyPay ? balance.memberId : meId,
            toMemberId: theyPay ? meId : balance.memberId,
            amount: Number(read.minor),
            date,
            note: note.trim() === "" ? null : note.trim(),
          })
          .then(onDone, () => {
            setError(true);
          });
      }}
    >
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <TextField
          label={t("amount")}
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
          error={error ? t("amountError") : undefined}
        />
        <DateField
          label={t("date")}
          value={date}
          onValueChange={setDate}
          weekStart={household.data?.weekStart ?? 1}
          locale={locale}
          pickLabel={t("pickDate")}
        />
        <TextField
          label={t("note")}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
        <p className="text-caption text-text-muted">{t("neither")}</p>
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" pending={writes.pending}>
          {t("record")}
        </Button>
      </ResponsiveDialogFooter>
    </form>
  );
}

/**
 * The Month page's line under At a glance, and Home's This month card's: each balance in a few words, or nothing with
 * none.
 *
 * @param props - The line.
 * @param props.className - Its type size, body unless given: Home's card writes it as a caption (#2094).
 */
export function BalancesLine({ className }: { readonly className?: string } = {}) {
  const t = useTranslations("app.budget.balances");
  const money = useBudgetMoney();
  const balances = (useBudgetBalances(true).data ?? []).filter((balance) => balance.amount !== 0);
  const members = useMembers("all").data ?? [];
  if (balances.length === 0) return null;
  return (
    <p className={cn("text-body text-text-muted", className)}>
      {balances
        .map((balance) =>
          t(direction(balance.amount), {
            name: members.find((member) => member.id === balance.memberId)?.name ?? "",
            amount: formatMoney(BigInt(Math.abs(balance.amount)), money),
          }),
        )
        .join(" · ")}
    </p>
  );
}
