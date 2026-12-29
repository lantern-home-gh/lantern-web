// merchants.tsx: Budget → Import → Merchants: the household's merchants, each with its aliases, proportions, and the
// viewer's own split; added, changed, merged, archived, and brought back, with the merges that look likely offered.

// BUD-9 (#1827's first page, finished by #1830). Names, proportions, and typed patterns are every adult's; a learned
// alias shows only to the adult who taught it, who may forget it. Nothing here counts anyone's transactions.
"use client";

import type { BudgetMerchant, BudgetMerchantAlias } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingRows } from "@/components/loading-skeletons";
import { MergeSuggestion } from "@/components/budget/merge-suggestion";
import { proportionsText } from "@/components/budget/proportions-draft";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import {
  useBudgetCategories,
  useBudgetMerchants,
  useMe,
  useMembers,
  useMerchantPairs,
} from "@/lib/queries";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { useMerchantWrites } from "./budget-writes";
import { MerchantDialog } from "./merchant-dialog";
import { suggestedMerges } from "./merge-suggestions";

/** A merge being asked for: the merchant merged away, and the one kept if already chosen. */
interface Merging {
  readonly merchant: BudgetMerchant;
  readonly into: string;
}

/**
 * The Merchants page (BUD-9). Online only, as merchants' writes are. Every adult manages the same list; each sees their
 * own split and their own learned aliases.
 *
 * @param props - Where Back goes.
 * @param props.onBack - Back to Import.
 */
export function MerchantsPage({ onBack }: { readonly onBack: () => void }) {
  const t = useTranslations("app.budget.merchants");
  const locale = useLocale();
  const merchants = useBudgetMerchants(true);
  const pairs = useMerchantPairs(true);
  const categories = useBudgetCategories(true).data ?? [];
  const meId = useMe().data?.member?.id;
  const adults = (useMembers().data ?? []).filter(
    (member) =>
      member.active && (member.role === "admin" || member.role === "adult") && member.id !== meId,
  );
  const writes = useMerchantWrites();
  const [editing, setEditing] = useState<BudgetMerchant | "new" | null>(null);
  const [archiving, setArchiving] = useState<BudgetMerchant | null>(null);
  const [merging, setMerging] = useState<Merging | null>(null);
  // Archiving or merging takes the row away, so the focus goes to the page's heading.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const all = merchants.data ?? [];
  const list = all.filter((merchant) => !merchant.archived);
  const archived = all.filter((merchant) => merchant.archived);
  const suggestions = suggestedMerges(all, pairs.data ?? []);

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? "";
  const nameOf = (id: string) => adults.find((adult) => adult.id === id)?.name ?? "";
  const merchantName = (id: string) => all.find((merchant) => merchant.id === id)?.name ?? "";
  const names = (ids: readonly string[]) =>
    new Intl.ListFormat(locale, { type: "conjunction" }).format(ids.map(nameOf));
  const aliasText = (alias: BudgetMerchantAlias) =>
    alias.kind === "contains"
      ? t("contains", { words: alias.pattern })
      : alias.kind === "regex"
        ? t("matches", { pattern: alias.pattern })
        : t("exactly", { text: alias.pattern });
  const splitText = (merchant: BudgetMerchant): string | null => {
    const { split } = merchant;
    if (split === null) return null;
    if (split.mode === "equal") {
      return t("splitEqually", { names: names(split.others.map((other) => other.memberId)) });
    }
    return t("splitPercent", {
      parts: split.others
        .map((other) => `${nameOf(other.memberId)} ${String(other.percent ?? 0)}%`)
        .join(", "),
    });
  };
  const failed = () => {
    toast(t("failures.unavailable"));
  };
  // The suggestion being marked not the same, whose button spins.
  const keptApart: readonly string[] = writes.notSame.isPending ? writes.notSame.variables.ids : [];

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 ref={headingRef} tabIndex={-1} className="flex-1 text-title">
          {t("title")}
        </h1>
        <Button variant="outline" onClick={onBack}>
          {t("back")}
        </Button>
      </div>
      <p className="text-body text-text-muted">{t("intro")}</p>
      <Button
        className="self-start"
        onClick={() => {
          setEditing("new");
        }}
      >
        {t("addMerchant")}
      </Button>
      {merchants.data === undefined ? (
        merchants.isError ? (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        ) : (
          <LoadingRows label={t("loading")} rows={5} />
        )
      ) : list.length === 0 ? (
        <p className="text-body text-text-muted">{t("none")}</p>
      ) : (
        <ul aria-label={t("title")} className="flex flex-col divide-y divide-border">
          {list.map((merchant) => {
            const typed = merchant.aliases.filter((alias) => !alias.learned);
            const learned = merchant.aliases.filter((alias) => alias.learned);
            const files = proportionsText(merchant.parts, categoryName, locale);
            return (
              <li key={merchant.id} className="flex flex-wrap items-start gap-2 py-2 text-body">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-semibold">{merchant.name}</span>
                  {typed.length > 0 && (
                    <span className="truncate text-caption text-text-muted">
                      {typed.map(aliasText).join(" · ")}
                    </span>
                  )}
                  {learned.length > 0 && (
                    <span className="flex flex-wrap items-center gap-1 text-caption text-text-muted">
                      {t("learned")}
                      {learned.map((alias) => (
                        <Button
                          key={alias.id}
                          variant="ghost"
                          size="sm"
                          className="h-auto px-1.5 py-0.5 text-caption"
                          aria-label={t("forget", { text: alias.pattern, name: merchant.name })}
                          pending={
                            writes.forget.isPending && writes.forget.variables.aliasId === alias.id
                          }
                          onClick={() => {
                            writes.forget.mutate(
                              { id: merchant.id, aliasId: alias.id },
                              { onError: failed },
                            );
                          }}
                        >
                          “{alias.pattern}” ✕
                        </Button>
                      ))}
                    </span>
                  )}
                  <span className="text-caption text-text-muted">
                    {[
                      files === "" ? t("noProportions") : t("filesAs", { parts: files }),
                      splitText(merchant),
                    ]
                      .filter((part) => part !== null)
                      .join(" · ")}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("editOf", { name: merchant.name })}
                  onClick={() => {
                    setEditing(merchant);
                  }}
                >
                  {t("edit")}
                </Button>
                {list.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("mergeOf", { name: merchant.name })}
                    onClick={() => {
                      setMerging({ merchant, into: "" });
                    }}
                  >
                    {t("mergeInto")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("archiveOf", { name: merchant.name })}
                  onClick={() => {
                    setArchiving(merchant);
                  }}
                >
                  {t("archive")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {suggestions.length > 0 && (
        <section aria-labelledby="merchants-same" className="flex flex-col gap-2">
          <h2 id="merchants-same" className="text-title">
            {t("sameTitle")}
          </h2>
          <p className="text-body text-text-muted">{t("sameHint")}</p>
          <ul className="flex flex-col divide-y divide-border">
            {suggestions.map(({ keep, merge }) => (
              <MergeSuggestion
                key={`${keep.id}/${merge.id}`}
                keep={keep.name}
                merge={merge.name}
                words={{
                  looksLike: t("looksLike", { merge: merge.name, keep: keep.name }),
                  merge: t("mergeIntoName", { name: keep.name }),
                  notSame: t("notSame"),
                  notSameLabel: t("notSameOf", { merge: merge.name, keep: keep.name }),
                }}
                pending={keptApart.includes(keep.id) && keptApart.includes(merge.id)}
                onMerge={() => {
                  const merchant = all.find((each) => each.id === merge.id);
                  if (merchant !== undefined) setMerging({ merchant, into: keep.id });
                }}
                onNotSame={() => {
                  writes.notSame.mutate({ ids: [keep.id, merge.id] }, { onError: failed });
                }}
              />
            ))}
          </ul>
        </section>
      )}
      {archived.length > 0 && (
        <section aria-labelledby="merchants-archived" className="flex flex-col gap-2">
          <h2 id="merchants-archived" className="text-title">
            {t("archivedTitle")}
          </h2>
          <ul className="flex flex-col divide-y divide-border">
            {archived.map((merchant) => (
              <li key={merchant.id} className="flex items-center gap-2 py-2 text-body">
                <span className="min-w-0 flex-1 truncate text-text-muted">{merchant.name}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("restoreOf", { name: merchant.name })}
                  pending={writes.update.isPending && writes.update.variables.id === merchant.id}
                  onClick={() => {
                    writes.update.mutate(
                      { id: merchant.id, patch: { archived: false } },
                      { onError: failed },
                    );
                  }}
                >
                  {t("restore")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <DialogPresence>
        {editing !== null && (
          <MerchantDialog
            key={editing === "new" ? "new" : editing.id}
            open
            onOpenChange={(open) => {
              if (!open) setEditing(null);
            }}
            merchant={editing === "new" ? undefined : editing}
            categories={categories.filter((category) => !category.archived)}
            adults={adults}
          />
        )}
      </DialogPresence>
      <DialogPresence>
        {merging !== null && (
          <MergeDialog
            key={merging.merchant.id}
            merging={merging}
            others={list.filter((merchant) => merchant.id !== merging.merchant.id)}
            onClose={() => {
              setMerging(null);
            }}
            nameOf={merchantName}
            focusAfterSubmit={() => headingRef.current}
          />
        )}
      </DialogPresence>
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t("archiveTitle")}
        description={t("archiveDescription", { name: archiving?.name ?? "" })}
        confirmLabel={t("archive")}
        onConfirm={async () => {
          if (archiving !== null) {
            await writes.update.mutateAsync({ id: archiving.id, patch: { archived: true } });
          }
        }}
        focusAfterConfirm={() => headingRef.current}
      />
    </section>
  );
}

/**
 * Merging a merchant into another (BUD-9, #1830): which one it goes into, and what moves. It answers no count, since
 * the transactions that move are every adult's.
 *
 * @param props - The merge.
 * @param props.merging - The merchant merged away, and the one kept if a suggestion chose it.
 * @param props.others - The live merchants it may go into.
 * @param props.onClose - Closes the dialog.
 * @param props.nameOf - A merchant's name by id.
 * @param props.focusAfterSubmit - Where the focus goes once merged, the merged one's row gone.
 */
function MergeDialog({
  merging,
  others,
  onClose,
  nameOf,
  focusAfterSubmit,
}: {
  readonly merging: Merging;
  readonly others: readonly BudgetMerchant[];
  readonly onClose: () => void;
  readonly nameOf: (id: string) => string;
  readonly focusAfterSubmit: () => HTMLElement | null;
}) {
  const t = useTranslations("app.budget.merchants");
  const writes = useMerchantWrites();
  const [into, setInto] = useState(merging.into);
  const [missing, setMissing] = useState(false);
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("mergeTitle", { name: merging.merchant.name })}
      description={
        into === ""
          ? t("mergeHint", { name: merging.merchant.name })
          : t("mergeDescription", { name: merging.merchant.name, into: nameOf(into) })
      }
      submitLabel={t("merge")}
      validate={() => {
        setMissing(into === "");
        return into !== "";
      }}
      onSubmit={async () => {
        await writes.merge.mutateAsync({ id: merging.merchant.id, into });
      }}
      failureText={() => t("failures.unavailable")}
      focusAfterSubmit={focusAfterSubmit}
    >
      <SelectField
        label={t("mergeTarget")}
        value={into}
        error={missing ? t("mergeTargetRequired") : undefined}
        onValueChange={setInto}
        options={[
          { value: "", label: t("chooseMerchant") },
          ...others.map((merchant) => ({ value: merchant.id, label: merchant.name })),
        ]}
      />
    </FormDialog>
  );
}
