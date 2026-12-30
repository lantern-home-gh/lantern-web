// balances.tsx: the budget's Balances page: who owes whom from splits, month by month, the splits and repayments behind
// each month, and Settle up for a month or everything, which counts as neither spending nor income.
"use client";

import {
  amountFieldText,
  balanceByMonth,
  formatMoney,
  newUuidv7,
  readAmount,
  type BalanceMonth,
  type BudgetBalance,
  type BudgetBalanceItem,
  type Temporal,
} from "@app/shared";
import { ChevronRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { DateField } from "@/components/date-field";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingRows } from "@/components/loading-skeletons";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useBudgetMoney } from "@/lib/budget-money";
import { useCollapse } from "@/lib/collapse";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { useBudgetBalances, useHousehold, useMembers } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { FormDialog } from "../family/dialogs";

/** What Settle up is settling: a month of a balance, or the whole of it. */
interface Settling {
  readonly balance: BudgetBalance;
  /** The month it's for, or null for the whole balance. */
  readonly month: Temporal.PlainYearMonth | null;
  /** What's owed for it, in minor units, signed as a balance is. */
  readonly amount: number;
  /** Where the focus goes once it's recorded, since the button that opened it leaves with what was owed. */
  readonly focusAfter: () => HTMLElement | null;
}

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
  const [settling, setSettling] = useState<Settling | null>(null);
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
          <BalanceCard key={balance.memberId} balance={balance} onSettle={setSettling} />
        ))
      )}
      <DialogPresence>
        {settling !== null && (
          <SettleDialog
            settling={settling}
            meId={meId}
            onClose={() => {
              setSettling(null);
            }}
          />
        )}
      </DialogPresence>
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
 * A month in words, such as "December 2026".
 *
 * @param month - The month.
 * @param locale - The household's language.
 * @returns The words.
 */
function monthName(month: Temporal.PlainYearMonth, locale: string): string {
  return month.toPlainDate({ day: 1 }).toLocaleString(locale, { month: "long", year: "numeric" });
}

/**
 * One balance: who owes whom and how much altogether, Settle everything, each month of it, and the repayments that
 * were for no one month (#2097).
 *
 * @param props - The balance.
 * @param props.balance - It.
 * @param props.onSettle - Opens Settle up for a month or the whole balance.
 */
function BalanceCard({
  balance,
  onSettle,
}: {
  readonly balance: BudgetBalance;
  readonly onSettle: (settling: Settling) => void;
}) {
  const t = useTranslations("app.budget.balances");
  const money = useBudgetMoney();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const name = useMembers("all").data?.find((member) => member.id === balance.memberId)?.name ?? "";
  const amount = formatMoney(BigInt(Math.abs(balance.amount)), money);
  const { months, whole } = balanceByMonth(balance.items);
  const open = months.filter((each) => each.amount !== 0);
  // With one month left and nothing else owed, the month's own Settle up settles everything.
  const oneMonth = open.length === 1 && open[0]?.amount === balance.amount;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 ref={headingRef} tabIndex={-1} className="text-body font-extrabold outline-none">
            {t(direction(balance.amount), { name, amount })}
          </h2>
          {balance.amount !== 0 && !oneMonth && (
            <Button
              type="button"
              onClick={() => {
                onSettle({
                  balance,
                  month: null,
                  amount: balance.amount,
                  focusAfter: () => headingRef.current,
                });
              }}
            >
              {t("settleAll")}
            </Button>
          )}
        </div>
        {months.length > 0 && (
          <ul aria-label={t("months", { name })} className="flex flex-col divide-y divide-border">
            {months.map((each) => (
              <MonthRow
                key={each.month.toString()}
                month={each}
                name={name}
                startOpen={months.length === 1}
                onSettle={(focusAfter) => {
                  onSettle({ balance, month: each.month, amount: each.amount, focusAfter });
                }}
              />
            ))}
          </ul>
        )}
        {whole.length > 0 && (
          <section className="flex flex-col gap-1">
            <h3 className="text-caption font-semibold text-text-muted">{t("wholeTitle")}</h3>
            <Items label={t("wholeTitle")} items={whole} focusAfter={() => headingRef.current} />
          </section>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * A month of a balance: who owes whom for it, or that it's settled, and its Settle up. Its name opens the splits and
 * repayments behind it.
 *
 * @param props - The month.
 * @param props.month - It.
 * @param props.name - The other adult's name.
 * @param props.startOpen - Whether what's behind it shows to start with.
 * @param props.onSettle - Opens Settle up for it, given where the focus goes once it's recorded.
 */
function MonthRow({
  month,
  name,
  startOpen,
  onSettle,
}: {
  readonly month: BalanceMonth;
  readonly name: string;
  readonly startOpen: boolean;
  readonly onSettle: (focusAfter: () => HTMLElement | null) => void;
}) {
  const t = useTranslations("app.budget.balances");
  const locale = useLocale();
  const money = useBudgetMoney();
  const nameRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(startOpen);
  // The panel stays mounted through its close, so it eases shut as it eased open.
  const phase = useCollapse(open);
  const words = monthName(month.month, locale);
  return (
    <li className="py-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 flex-1">
          <button
            ref={nameRef}
            type="button"
            aria-expanded={open}
            className="group flex w-full items-center gap-2 py-1 text-left"
            onClick={() => {
              setOpen(!open);
            }}
          >
            <ChevronRightIcon
              aria-hidden
              className={cn("size-4 shrink-0 transition-transform", open && "rotate-90")}
            />
            <span className="flex min-w-0 flex-col">
              <span className="text-body font-semibold group-hover:underline">{words}</span>
              <span className="text-caption text-text-muted tabular-nums">
                {month.amount === 0
                  ? t("monthSettled")
                  : t(direction(month.amount), {
                      name,
                      amount: formatMoney(BigInt(Math.abs(month.amount)), money),
                    })}
              </span>
            </span>
          </button>
        </h3>
        {month.amount !== 0 && (
          <Button
            type="button"
            variant="outline"
            aria-label={t("settleMonth", { month: words })}
            onClick={() => {
              onSettle(() => nameRef.current);
            }}
          >
            {t("settleUp")}
          </Button>
        )}
      </div>
      {phase !== "closed" && (
        <div
          inert={phase === "closing"}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-(--motion-slow) ease-(--motion-ease)",
            phase === "open" ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <Items
              label={t("behind", { month: words })}
              items={month.items}
              fromWhole={month.fromWhole}
              focusAfter={() => nameRef.current}
            />
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Splits and repayments, each with its day, what it was, and what it adds to what's owed or takes off it.
 *
 * @param props - The list.
 * @param props.label - Its name.
 * @param props.items - What it lists.
 * @param props.fromWhole - What repayments toward the whole balance took off, as a line of its own; zero for none.
 * @param props.focusAfter - Where the focus goes once a repayment is taken back, its row gone.
 */
function Items({
  label,
  items,
  fromWhole = 0,
  focusAfter,
}: {
  readonly label: string;
  readonly items: readonly BudgetBalanceItem[];
  readonly fromWhole?: number;
  readonly focusAfter: () => HTMLElement | null;
}) {
  const t = useTranslations("app.budget.balances");
  const locale = useLocale();
  return (
    <ul aria-label={label} className="flex flex-col gap-1 py-1 text-body">
      {items.map((item) => (
        <li key={`${item.kind}:${item.id}`} className="flex items-center gap-3">
          <span className="w-20 shrink-0 text-caption text-text-muted">
            {item.date.toLocaleString(locale, { day: "numeric", month: "short" })}
          </span>
          <span className="min-w-0 flex-1 truncate">
            {item.kind === "split"
              ? (item.label ?? t("noPayee"))
              : t("repayment", { note: item.label ?? "" })}
          </span>
          <SignedAmount amount={item.amount} />
          {item.kind === "settlement" && <TakeBack id={item.id} focusAfter={focusAfter} />}
        </li>
      ))}
      {fromWhole !== 0 && (
        <li className="flex items-center gap-3">
          <span className="min-w-0 flex-1">{t("fromWhole")}</span>
          <SignedAmount amount={fromWhole} />
        </li>
      )}
    </ul>
  );
}

/**
 * An amount with its sign, in coral below zero.
 *
 * @param props - The amount.
 * @param props.amount - It, in minor units.
 */
function SignedAmount({ amount }: { readonly amount: number }) {
  const money = useBudgetMoney();
  return (
    <span className={cn("tabular-nums", amount < 0 && "text-member-coral-ink")}>
      {formatMoney(BigInt(amount), money, { signDisplay: "exceptZero" })}
    </span>
  );
}

/**
 * A repayment's Take back, which spins until the server has taken it back or it's queued offline.
 *
 * @param props - The button.
 * @param props.id - The repayment.
 * @param props.focusAfter - Where the focus goes once it's taken back.
 */
function TakeBack({
  id,
  focusAfter,
}: {
  readonly id: string;
  readonly focusAfter: () => HTMLElement | null;
}) {
  const t = useTranslations("app.budget.balances");
  const writes = useBudgetWrites();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      pending={writes.pending}
      onClick={() => {
        writes.unsettle(id).then(
          () => focusAfter()?.focus(),
          // The queue says so itself when it gives up on a write.
          () => undefined,
        );
      }}
    >
      {t("takeBack")}
    </Button>
  );
}

/**
 * Settle up (BUD-5): the amount, what's owed for the month or altogether to start with, the day it was paid, and a
 * note, recorded from whoever owes to whoever is owed, queued offline like transactions.
 *
 * @param props - The dialog, mounted while it's open so each settling starts afresh.
 * @param props.settling - What's being settled.
 * @param props.meId - The signed-in adult.
 * @param props.onClose - Closes it.
 */
function SettleDialog({
  settling,
  meId,
  onClose,
}: {
  readonly settling: Settling;
  readonly meId: string;
  readonly onClose: () => void;
}) {
  const t = useTranslations("app.budget.balances");
  const locale = useLocale();
  const money = useBudgetMoney();
  const household = useHousehold();
  const writes = useBudgetWrites();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const { balance, month } = settling;
  const [amount, setAmount] = useState(() =>
    amountFieldText(BigInt(Math.abs(settling.amount)), money),
  );
  const [date, setDate] = useState(today.toString());
  const [note, setNote] = useState("");
  const [error, setError] = useState(false);
  const read = readAmount(amount, money);
  // Whoever owes pays: they owe me, so they paid me back; I owe them, so I paid them.
  const theyPay = settling.amount > 0;
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        month === null ? t("settleAll") : t("settleMonth", { month: monthName(month, locale) })
      }
      description={month === null ? t("oldestFirst") : undefined}
      submitLabel={t("record")}
      validate={() => {
        const ok = read.ok && read.minor > 0n;
        setError(!ok);
        return ok;
      }}
      onSubmit={async () => {
        if (!read.ok) return;
        await writes.settle({
          id: newUuidv7(),
          fromMemberId: theyPay ? balance.memberId : meId,
          toMemberId: theyPay ? meId : balance.memberId,
          amount: Number(read.minor),
          date,
          month: month?.toString() ?? null,
          note: note.trim() === "" ? null : note.trim(),
        });
      }}
      failureText={() => t("failed")}
      focusAfterSubmit={settling.focusAfter}
    >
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
    </FormDialog>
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
