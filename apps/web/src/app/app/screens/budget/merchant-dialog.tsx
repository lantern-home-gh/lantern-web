// merchant-dialog.tsx: adding or changing a merchant in a dialog: its name, the words or pattern that name it, the
// category it files under, and the viewer's own split with other adults.
"use client";

import { ApiError, type BudgetCategory, type BudgetMerchant, type Member } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ProportionsEditor } from "@/components/budget/proportions-editor";
import { MemberPicker } from "@/components/member-picker";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FormDialog } from "../family/dialogs";
import { patternRefusal } from "../rules/preview";
import { useMerchantWrites } from "./budget-writes";
import {
  draftOf,
  merchantPatch,
  merchantProblems,
  newMerchantBody,
  splitOf,
  type MerchantDraft,
  type MerchantProblems,
  type MerchantSplitMode,
  type TypedKind,
} from "./merchant-draft";

const MATCH_TYPES: readonly TypedKind[] = ["contains", "regex"];
const SPLIT_MODES: readonly MerchantSplitMode[] = ["none", "equal", "percent"];

/** A refusal the dialog words itself. */
type Refusal = "invalid_pattern" | "unsupported_pattern" | "merchant_exists" | "alias_exists";

/**
 * The merchant dialog (BUD-9, #1827, #1830). Keyed by its merchant by whoever opens it, so it starts from that
 * merchant's fields: its name, one typed pattern, its proportions across categories (adding up to 100%, all one kind),
 * and the viewer's split. Its other typed texts and its learned aliases stay as they are.
 *
 * @param props - The merchant and what it can be filed under.
 * @param props.open - Whether it's open.
 * @param props.onOpenChange - Called as it opens or closes.
 * @param props.merchant - The merchant, or undefined for a new one.
 * @param props.words - A new merchant's starting words.
 * @param props.categories - The household's categories still in use.
 * @param props.adults - The other active adults a merchant can be split with.
 * @param props.focusAfterSubmit - Where the focus goes once saved.
 */
export function MerchantDialog({
  open,
  onOpenChange,
  merchant,
  words,
  categories,
  adults,
  focusAfterSubmit,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly merchant: BudgetMerchant | undefined;
  readonly words?: string;
  readonly categories: readonly BudgetCategory[];
  readonly adults: readonly Member[];
  readonly focusAfterSubmit?: () => HTMLElement | null;
}) {
  const t = useTranslations("app.budget.merchants");
  const refusals = useTranslations("app.rules.failures");
  const [draft, setDraft] = useState<MerchantDraft>(() => draftOf(merchant, words));
  const [problems, setProblems] = useState<MerchantProblems | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const writes = useMerchantWrites();
  const set = (patch: Partial<MerchantDraft>) => {
    setDraft({ ...draft, ...patch });
  };
  const locale = useLocale();
  const kindOf = (id: string) => categories.find((category) => category.id === id)?.kind;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={merchant === undefined ? t("addTitle") : t("editTitle")}
      description={t("dialogHint")}
      submitLabel={merchant === undefined ? t("add") : t("save")}
      validate={() => {
        const found = merchantProblems(draft, kindOf);
        setProblems(found);
        return !Object.values(found).some(Boolean);
      }}
      onSubmit={async () => {
        setRefusal(null);
        try {
          if (merchant === undefined) {
            await writes.add.mutateAsync(newMerchantBody(draft));
            return;
          }
          await writes.update.mutateAsync({
            id: merchant.id,
            patch: merchantPatch(draft, merchant),
          });
          const split = splitOf(draft);
          if (JSON.stringify(split) !== JSON.stringify(merchant.split)) {
            await writes.setSplit.mutateAsync({ id: merchant.id, split });
          }
        } catch (error) {
          if (error instanceof ApiError) {
            const { code } = error.problem;
            if (code === "invalid_pattern") setRefusal(patternRefusal(draft.pattern));
            else if (code === "merchant_exists" || code === "alias_exists") setRefusal(code);
          }
          throw error;
        }
      }}
      failureText={(failure) =>
        refusal === "merchant_exists" || refusal === "alias_exists"
          ? t(`failures.${refusal}`)
          : refusal !== null
            ? refusals(refusal)
            : failure === "unavailable"
              ? t("failures.unavailable")
              : t("failures.invalid")
      }
      focusAfterSubmit={focusAfterSubmit}
    >
      <TextField
        label={t("name")}
        value={draft.name}
        autoComplete="off"
        error={problems?.name === true ? t("nameRequired") : undefined}
        onChange={(event) => {
          set({ name: event.target.value });
        }}
      />
      <div className="flex flex-col gap-2">
        <p id="merchant-match" className="text-body font-medium">
          {t("match")}
        </p>
        <ToggleGroup
          variant="outline"
          aria-labelledby="merchant-match"
          value={[draft.matchType]}
          onValueChange={(values: unknown[]) => {
            // Base UI reports the pressed items; a tap on the pressed one sends an empty list, which changes nothing.
            const next = MATCH_TYPES.find((value) => value === values[0]);
            if (next !== undefined) set({ matchType: next });
          }}
        >
          {MATCH_TYPES.map((value) => (
            <ToggleGroupItem key={value} value={value}>
              {t(`matchTypes.${value}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <TextField
        label={draft.matchType === "contains" ? t("words") : t("pattern")}
        description={draft.matchType === "contains" ? t("wordsHint") : t("patternHint")}
        value={draft.pattern}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          set({ pattern: event.target.value });
        }}
      />
      <ProportionsEditor
        rows={draft.rows}
        categories={categories}
        onChange={(rows) => {
          set({ rows });
        }}
        locale={locale}
        words={{
          legend: t("proportions.legend"),
          none: t("proportions.none"),
          category: (row) => t("proportions.category", { row }),
          chooseCategory: t("proportions.chooseCategory"),
          percent: (row) => t("proportions.percent", { row }),
          remove: (row) => t("proportions.remove", { row }),
          add: t("proportions.add"),
          total: (percent) => t("proportions.total", { percent }),
        }}
        error={
          problems?.proportions == null
            ? undefined
            : t(`proportions.problems.${problems.proportions}`)
        }
      />
      {adults.length > 0 && (
        <SelectField
          label={t("split")}
          description={t("splitHint")}
          value={draft.splitMode}
          onValueChange={(splitMode) => {
            set({ splitMode });
          }}
          options={SPLIT_MODES.map((mode) => ({ value: mode, label: t(`splitModes.${mode}`) }))}
        />
      )}
      {draft.splitMode !== "none" && (
        <div className="flex flex-col gap-2">
          <MemberPicker
            label={t("splitWith")}
            members={adults}
            selected={draft.others}
            onChange={(others) => {
              set({ others });
            }}
          />
          {problems?.others === true && (
            <p className="text-caption text-member-coral-ink">{t("othersRequired")}</p>
          )}
        </div>
      )}
      {draft.splitMode === "percent" &&
        adults
          .filter((adult) => draft.others.includes(adult.id))
          .map((adult) => (
            <TextField
              key={adult.id}
              label={t("percentOf", { name: adult.name })}
              inputMode="decimal"
              value={draft.percents[adult.id] ?? ""}
              error={problems?.percents === true ? t("percentsInvalid") : undefined}
              onChange={(event) => {
                set({ percents: { ...draft.percents, [adult.id]: event.target.value } });
              }}
            />
          ))}
    </FormDialog>
  );
}
