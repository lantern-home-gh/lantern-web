// share-dialog.tsx: a share someone else added to one's budget: the transaction as one may see it, "Split by Sam",
// and Refile and Send back.
"use client";

import { entryParts, formatMoney, type BudgetEntry } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ComponentProps } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { useBudgetMoney } from "@/lib/budget-money";
import { useBudgetCategories, useMembers } from "@/lib/queries";
import { useBudgetWrites } from "@/lib/offline-writes-budget";

/**
 * The share's dialog (BUD-4, SPEC Section 8.14): the total, payee, and day, who split it, one's own share, its
 * category (Refile, saved as it changes), and Send back after a confirmation, which returns it onto the payer's share.
 * Both queue offline (DSP-8).
 *
 * @param props - The dialog.
 * @param props.entry - The transaction, as one's own budget sees it; null closes the dialog.
 * @param props.onClose - Closes it.
 * @param props.finalFocus - Where the focus goes as it closes, for an opener Send back takes away; its opener by
 *   default.
 */
export function ShareDialog({
  entry,
  onClose,
  finalFocus,
}: {
  readonly entry: BudgetEntry | null;
  readonly onClose: () => void;
  readonly finalFocus?: ComponentProps<typeof ResponsiveDialog>["finalFocus"];
}) {
  const t = useTranslations("app.budget.share");
  return (
    <ResponsiveDialog
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      finalFocus={finalFocus}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{entry?.payee ?? t("noPayee")}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      {entry !== null && <ShareBody entry={entry} onClose={onClose} />}
    </ResponsiveDialog>
  );
}

/**
 * The dialog's body, for one share.
 *
 * @param props - The share.
 * @param props.entry - The transaction, with one's own share.
 * @param props.onClose - Closes the dialog once the share is sent back.
 */
function ShareBody({
  entry,
  onClose,
}: {
  readonly entry: BudgetEntry;
  readonly onClose: () => void;
}) {
  const t = useTranslations("app.budget.share");
  const locale = useLocale();
  const money = useBudgetMoney();
  // One's shares of the bill's parts (BUD-9): most bills have one; each is filed on its own.
  const mine = entryParts(entry).flatMap((part) =>
    part.share === null ? [] : [{ part, share: part.share }],
  );
  const categories = (useBudgetCategories(true).data ?? []).filter(
    (category) =>
      category.kind === "expense" &&
      (!category.archived || mine.some(({ share }) => share.categoryId === category.id)),
  );
  const nameOf = (id: string) => categories.find((category) => category.id === id)?.name ?? "";
  const payer =
    useMembers().data?.find((member) => member.id === entry.share.addedByMemberId)?.name ?? "";
  const writes = useBudgetWrites();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const share = formatMoney(BigInt(entry.share.amount), money);

  return (
    <>
      <ResponsiveDialogBody className="flex flex-col gap-4 text-body">
        <p>
          {t("summary", {
            total: formatMoney(BigInt(entry.amount), money),
            day: entry.date.toLocaleString(locale, { day: "numeric", month: "long" }),
          })}
        </p>
        <p className="font-semibold">{t("splitBy", { name: payer })}</p>
        <p>{t("yours", { amount: share })}</p>
        {mine.map(({ part, share: each }) => (
          <SelectField
            key={each.id}
            label={
              mine.length > 1
                ? t("partCategory", {
                    part: nameOf(part.categoryId),
                    amount: formatMoney(BigInt(each.amount), money),
                  })
                : t("category")
            }
            value={each.categoryId}
            onValueChange={(categoryId) => {
              writes.refile(each.id, categoryId).catch(() => {
                setFailed(true);
              });
            }}
            options={categories.map((category) => ({
              value: category.id,
              label: category.name,
            }))}
          />
        ))}
        {confirming && <p role="alert">{t("confirm", { amount: share, name: payer })}</p>}
        {failed && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {t("failed")}
          </p>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        {confirming ? (
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setConfirming(false);
              }}
            >
              {t("keep")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={writes.pending}
              onClick={() => {
                // Every part's share goes back, so the whole of one's share returns to the payer.
                Promise.all(mine.map(({ share: each }) => writes.sendBack(each.id))).then(
                  onClose,
                  () => {
                    setFailed(true);
                  },
                );
              }}
            >
              {t("sendBack")}
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("close")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t("sendBack")}
            </Button>
          </>
        )}
      </ResponsiveDialogFooter>
    </>
  );
}
