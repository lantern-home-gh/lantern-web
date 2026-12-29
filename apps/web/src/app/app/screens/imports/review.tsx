// review.tsx: an AI import's review: each proposal as a card to edit or leave out, then Add, which writes only the chosen
// ones. Nothing an import proposes is written before this.
"use client";

import {
  amountFieldText,
  formatMoney,
  MEAL_PROPOSAL_MAX,
  readAmount,
  Temporal,
  type AiImport,
  type EventProposal,
  type ListItemProposal,
  type MealProposal,
  type MealSlot,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { XIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  SplitControl,
  splitOf,
  type SplitAdult,
  type SplitValue,
  type SplitWords,
} from "@/components/budget/split-control";
import { proportionsText } from "@/components/budget/proportions-draft";
import { DateField } from "@/components/date-field";
import { IconButton } from "@/components/icon-button";
import { MemberPicker } from "@/components/member-picker";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useBudgetMoney } from "@/lib/budget-money";
import { useListBoardView } from "@/lib/offline-lists";
import { focusRowProps, useFocusHandoff } from "@/lib/use-focus-handoff";
import {
  useBudgetCategories,
  useBudgetMerchants,
  useHousehold,
  useMe,
  useMealSlots,
  useMembers,
} from "@/lib/queries";
import { cn } from "@/lib/utils";
import { reportEvent } from "@/lib/reports";
import { budgetEntryEvent } from "@/lib/report-events";
import { appPath, navigate } from "../../router";
import { shownSlots, slotName } from "../meals/week";
import { useApplyImport } from "./import-writes";
import {
  applyBodyOf,
  draftOf,
  partsLeft,
  type Draft,
  type Reviewed,
  type ReviewedPart,
  type ReviewedSpending,
} from "./review-draft";

/**
 * The review screen (AI-4) for a ready import.
 *
 * @param props - The import.
 * @param props.id - The import's id.
 * @param props.proposals - What it proposes.
 */
export function ImportReview({
  id,
  proposals,
}: {
  readonly id: string;
  readonly proposals: NonNullable<AiImport["proposals"]>;
}) {
  const t = useTranslations("app.imports.review");
  const [draft, setDraft] = useState<Draft>(() => draftOf(proposals));
  const apply = useApplyImport();
  const body = applyBodyOf(draft);
  const count =
    body === null
      ? 0
      : body.events.length + body.listItems.length + body.meals.length + body.spending.length;
  const edit = <Key extends keyof Draft>(
    key: Key,
    index: number,
    change: Partial<Draft[Key][number]>,
  ) => {
    setDraft((before) => ({
      ...before,
      [key]: before[key].map((entry) => (entry.index === index ? { ...entry, ...change } : entry)),
    }));
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="text-body text-text-muted">{t("intro")}</p>
      {draft.events.length > 0 && (
        <Group title={t("events")}>
          {draft.events.map((entry) => (
            <EventCard
              key={entry.index}
              entry={entry}
              onChange={(change) => {
                edit("events", entry.index, change);
              }}
            />
          ))}
        </Group>
      )}
      {draft.listItems.length > 0 && (
        <Group title={t("listItems")}>
          {draft.listItems.map((entry) => (
            <ItemCard
              key={entry.index}
              entry={entry}
              onChange={(change) => {
                edit("listItems", entry.index, change);
              }}
            />
          ))}
        </Group>
      )}
      {draft.meals.length > 0 && (
        <Group title={t("meals")}>
          {draft.meals.map((entry) => (
            <MealProposalCard
              key={entry.index}
              entry={entry}
              onChange={(change) => {
                edit("meals", entry.index, change);
              }}
            />
          ))}
        </Group>
      )}
      {draft.spending.length > 0 && (
        <Group title={t("spending")}>
          {draft.spending.map((entry) => (
            <SpendingCard
              key={entry.index}
              entry={entry}
              onChange={(change) => {
                edit("spending", entry.index, change);
              }}
            />
          ))}
        </Group>
      )}
      {body === null && (
        <p role="status" className="text-body text-member-coral-ink">
          {t("missing")}
        </p>
      )}
      <Button
        className="self-start"
        pending={apply.isPending}
        disabled={body === null || count === 0}
        onClick={() => {
          if (body === null) return;
          apply.mutate(
            { id, body },
            {
              onSuccess: ({ created }) => {
                for (const spending of body.spending) {
                  reportEvent(budgetEntryEvent("receipt", spending));
                }
                toast.success(
                  t("added", {
                    events: created.events,
                    items: created.listItems,
                    meals: created.meals,
                    spending: created.spending,
                  }),
                );
                navigate(appPath("imports"));
              },
              onError: () => {
                toast.error(t("failed"));
              },
            },
          );
        }}
      >
        {apply.isPending ? t("adding") : t("add", { count })}
      </Button>
    </div>
  );
}

/** A group of cards under its heading. */
function Group({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-body font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

/** A proposal's card: its fields, under a switch that chooses it, set back while left out. */
function ProposalCard({
  label,
  chosen,
  onChosen,
  children,
}: {
  readonly label: string;
  readonly chosen: boolean;
  readonly onChosen: (chosen: boolean) => void;
  readonly children: ReactNode;
}) {
  const labelId = useId();
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-card border border-border p-4",
        // Left out, the card sinks to the muted surface and its label to the muted ink, rather than fading: its
        // fields can still be edited, and faded text would fall below contrast.
        chosen ? "bg-surface" : "border-dashed bg-surface-muted",
      )}
    >
      <div className="flex items-center justify-between gap-4">
        <span id={labelId} className={cn("text-body font-semibold", !chosen && "text-text-muted")}>
          {label}
        </span>
        <Switch aria-labelledby={labelId} checked={chosen} onCheckedChange={onChosen} />
      </div>
      {chosen && children}
    </div>
  );
}

/** The household's week start, clock, and locale, for the date and time fields. */
function useFieldSettings() {
  const household = useHousehold();
  return {
    locale: useLocale(),
    weekStart: household.data?.weekStart ?? 0,
    hourCycle: household.data?.timeFormat === "h24" ? ("h24" as const) : ("h12" as const),
  };
}

// An event's card: its title, day, all day or its times, and who it's for; its repeat, place, and notes as proposed.
function EventCard({
  entry,
  onChange,
}: {
  readonly entry: Reviewed<EventProposal>;
  readonly onChange: (change: Partial<Reviewed<EventProposal>>) => void;
}) {
  const t = useTranslations("app.imports.review");
  const settings = useFieldSettings();
  const members = useMembers();
  const allDayId = useId();
  const event = entry.proposal;
  const change = (patch: Partial<EventProposal>) => {
    onChange({ proposal: { ...event, ...patch } });
  };
  return (
    <ProposalCard
      label={event.title}
      chosen={entry.chosen}
      onChosen={(chosen) => {
        onChange({ chosen });
      }}
    >
      <TextField
        label={t("title")}
        value={event.title}
        onChange={(input) => {
          change({ title: input.target.value });
        }}
      />
      <DateField
        label={t("date")}
        value={event.date.toString()}
        onValueChange={(value) => {
          const date = asDate(value);
          if (date !== null) change({ date });
        }}
        pickLabel={t("pickDate")}
        weekStart={settings.weekStart}
        locale={settings.locale}
      />
      <div className="flex items-center justify-between gap-4">
        <span id={allDayId} className="text-body">
          {t("allDay")}
        </span>
        <Switch
          aria-labelledby={allDayId}
          checked={event.startTime === null}
          onCheckedChange={(allDay) => {
            change(
              allDay
                ? { startTime: null, endTime: null }
                : { startTime: "09:00", endTime: "10:00" },
            );
          }}
        />
      </div>
      {event.startTime !== null && (
        <div className="flex flex-wrap gap-3">
          <TimeField
            label={t("start")}
            value={event.startTime}
            onValueChange={(value) => {
              change({ startTime: value });
            }}
            pickLabel={t("pickStart")}
            locale={settings.locale}
            hourCycle={settings.hourCycle}
          />
          <TimeField
            label={t("end")}
            value={event.endTime ?? ""}
            onValueChange={(value) => {
              change({ endTime: value === "" ? null : value });
            }}
            pickLabel={t("pickEnd")}
            locale={settings.locale}
            hourCycle={settings.hourCycle}
          />
        </div>
      )}
      {members.data !== undefined && members.data.length > 0 && (
        <MemberPicker
          label={t("members")}
          members={members.data}
          selected={event.memberIds}
          onChange={(memberIds) => {
            change({ memberIds });
          }}
        />
      )}
      {[event.rrule === null ? null : t("repeats"), event.location, event.notes]
        .filter((line) => line !== null)
        .map((line) => (
          <p key={line} className="text-caption text-text-muted">
            {line}
          </p>
        ))}
    </ProposalCard>
  );
}

/**
 * A date field's value as a day, or null while it's empty or not a day yet: reading an empty field threw, so clearing a
 * date lost the edit and the field snapped back (#1365).
 *
 * @param value - The field's text.
 * @returns The day, or null.
 */
function asDate(value: string): Temporal.PlainDate | null {
  try {
    return Temporal.PlainDate.from(value);
  } catch {
    return null;
  }
}

// A list item's card: its text, and the list it goes on, which the reviewer chooses where the model couldn't.
function ItemCard({
  entry,
  onChange,
}: {
  readonly entry: Reviewed<ListItemProposal>;
  readonly onChange: (change: Partial<Reviewed<ListItemProposal>>) => void;
}) {
  const t = useTranslations("app.imports.review");
  const { lists } = useListBoardView();
  const item = entry.proposal;
  return (
    <ProposalCard
      label={item.text}
      chosen={entry.chosen}
      onChosen={(chosen) => {
        onChange({ chosen });
      }}
    >
      <TextField
        label={t("item")}
        value={item.text}
        onChange={(input) => {
          onChange({ proposal: { ...item, text: input.target.value } });
        }}
      />
      <SelectField
        label={t("list")}
        value={item.listId ?? ""}
        options={[
          { value: "", label: t("chooseList") },
          ...(lists ?? []).map((list) => ({ value: list.id, label: list.name })),
        ]}
        onValueChange={(listId) => {
          onChange({ proposal: { ...item, listId: listId === "" ? null : listId } });
        }}
      />
    </ProposalCard>
  );
}

// A meal's card: its day, its slot, which the reviewer chooses where the model couldn't, and what it is.
function MealProposalCard({
  entry,
  onChange,
}: {
  readonly entry: Reviewed<MealProposal>;
  readonly onChange: (change: Partial<Reviewed<MealProposal>>) => void;
}) {
  const t = useTranslations("app.imports.review");
  const kinds = useTranslations("meals.slots");
  const settings = useFieldSettings();
  const slots = useMealSlots();
  const meal = entry.proposal;
  const change = (patch: Partial<MealProposal>) => {
    onChange({ proposal: { ...meal, ...patch } });
  };
  return (
    <ProposalCard
      label={meal.text}
      chosen={entry.chosen}
      onChosen={(chosen) => {
        onChange({ chosen });
      }}
    >
      <TextField
        label={t("meal")}
        value={meal.text}
        maxLength={MEAL_PROPOSAL_MAX}
        onChange={(input) => {
          change({ text: input.target.value });
        }}
      />
      <DateField
        label={t("date")}
        value={meal.date.toString()}
        onValueChange={(value) => {
          const date = asDate(value);
          if (date !== null) change({ date });
        }}
        pickLabel={t("pickDate")}
        weekStart={settings.weekStart}
        locale={settings.locale}
      />
      <SelectField
        label={t("slot")}
        value={meal.slotId ?? ""}
        options={[
          { value: "", label: t("chooseSlot") },
          ...shownSlots(slots.data ?? []).map((slot: MealSlot) => ({
            value: slot.id,
            label: slotName(slot, (kind) => kinds(kind)),
          })),
        ]}
        onValueChange={(slotId) => {
          change({ slotId: slotId === "" ? null : slotId });
        }}
      />
    </ProposalCard>
  );
}

/**
 * A receipt's spending card (BUD-8): who was paid, the day, the amount, the spending category, and a split with other
 * adults, as a typed transaction's editor has them. Added, it becomes a transaction in the reviewer's budget with the
 * receipt kept on it. Split across categories (#1775), it has a row per part instead, each with its category, amount,
 * and split, and Add waits until they come to the total; each part becomes a transaction of its own.
 *
 * @param props - The proposal and how it changes.
 * @param props.entry - The spending as reviewed.
 * @param props.onChange - Takes a change to it.
 */
function SpendingCard({
  entry,
  onChange,
}: {
  readonly entry: ReviewedSpending;
  readonly onChange: (change: Partial<ReviewedSpending>) => void;
}) {
  const t = useTranslations("app.imports.review");
  const words = useTranslations("app.budget.editor");
  const settings = useFieldSettings();
  const money = useBudgetMoney();
  const meId = useMe().data?.member?.id ?? "";
  const categories = (useBudgetCategories(true).data ?? []).filter(
    (category) => !category.archived && category.kind === "expense",
  );
  const adults = (useMembers().data ?? []).filter(
    (member) =>
      member.active && member.id !== meId && (member.role === "admin" || member.role === "adult"),
  );
  const spent = entry.proposal;
  // The merchant the payee matched as the receipt was read (#1829), whose proportions started its parts.
  const merchant = (useBudgetMerchants(true).data ?? []).find(
    (candidate) => candidate.id === spent.merchantId,
  );
  const [amount, setAmount] = useState(() => amountFieldText(BigInt(spent.amount), money));
  const [split, setSplit] = useState<SplitValue>({ with: [], mode: "equal", entered: {} });
  // Each part's row keeps a key of its own, so removing one keeps the others' typing and splits (#1775).
  const nextKeyRef = useRef(entry.parts?.length ?? 0);
  const [partKeys, setPartKeys] = useState(() => (entry.parts ?? []).map((_part, key) => key));
  const parts = entry.parts !== undefined && entry.parts.length > 1 ? entry.parts : undefined;
  const splitWords = {
    splitWith: words("splitWith"),
    modeLabel: words("splitMode"),
    modes: { equal: words("equally"), amounts: words("amounts"), percent: words("percent") },
    shareOf: (name: string) => words("shareOf", { name }),
    payer: words("you"),
    invalid: words("splitError"),
  };
  const adultChoices = adults.map((adult) => ({
    id: adult.id,
    name: adult.name,
    color: adult.color,
  }));
  const categoryOptions = [
    { value: "", label: t("chooseCategory") },
    ...categories.map((category) => ({ value: category.id, label: category.name })),
  ];
  const addKey = () => {
    const key = nextKeyRef.current;
    nextKeyRef.current += 1;
    return key;
  };
  const splitIntoParts = () => {
    setPartKeys([addKey(), addKey()]);
    onChange({
      parts: [
        { categoryId: spent.categoryId, amount: spent.amount },
        { categoryId: null, amount: null },
      ],
    });
  };
  const changePart = (index: number, part: ReviewedPart) => {
    onChange({ parts: (parts ?? []).map((each, at) => (at === index ? part : each)) });
  };
  const removePart = (index: number) => {
    const rest = (parts ?? []).filter((_part, at) => at !== index);
    setPartKeys((keys) => keys.filter((_key, at) => at !== index));
    // Down to one, it's a receipt in one category again, with that part's category and no split.
    if (rest.length > 1) {
      onChange({ parts: rest });
      return;
    }
    onChange({
      parts: undefined,
      split: undefined,
      proposal: { ...spent, categoryId: rest[0]?.categoryId ?? null },
    });
  };
  const left = parts === undefined ? 0 : partsLeft(entry);
  // Each part with its row's key; a part without one (none should be) gets a key no other row has.
  const keyedParts = (parts ?? []).map((part, at) => ({ part, key: partKeys[at] ?? -1 - at }));
  // A removed part's Remove goes with it, so the focus moves to the part in its place, or to Add a category, or once
  // down to one category to Split across categories.
  const addRef = useRef<HTMLButtonElement>(null);
  const splitRef = useRef<HTMLButtonElement>(null);
  const handoffRef = useFocusHandoff(() => addRef.current ?? splitRef.current);
  const read = readAmount(amount, money);
  const total = read.ok && read.minor > 0n ? read.minor : null;
  // The amount and the split are worked out together, so the parts always add up to the amount sent.
  const update = (nextAmount: string, nextSplit: SplitValue) => {
    const next = readAmount(nextAmount, money);
    const minor = next.ok && next.minor > 0n ? next.minor : null;
    const worked = splitOf(minor, meId, nextSplit, money);
    onChange({
      proposal: { ...spent, amount: minor === null ? spent.amount : Number(minor) },
      split: worked?.parts.map((part) => ({
        memberId: part.memberId,
        amount: Number(part.amount),
      })),
      invalid: minor === null || worked?.valid === false,
    });
  };
  return (
    <ProposalCard
      label={spent.payee ?? t("receipt")}
      chosen={entry.chosen}
      onChosen={(chosen) => {
        onChange({ chosen });
      }}
    >
      <TextField
        label={t("payee")}
        value={spent.payee ?? ""}
        maxLength={200}
        onChange={(input) => {
          const payee = input.target.value;
          onChange({ proposal: { ...spent, payee: payee.trim() === "" ? null : payee } });
        }}
      />
      {merchant !== undefined && (
        <p className="text-caption text-text-muted">
          {merchant.parts.length > 1
            ? t("merchantParts", {
                name: merchant.name,
                parts: proportionsText(
                  merchant.parts,
                  (id) => categories.find((category) => category.id === id)?.name ?? "",
                  settings.locale,
                ),
              })
            : t("merchant", { name: merchant.name })}
        </p>
      )}
      <DateField
        label={t("date")}
        value={spent.date.toString()}
        onValueChange={(value) => {
          const date = asDate(value);
          if (date !== null) onChange({ proposal: { ...spent, date } });
        }}
        pickLabel={t("pickDate")}
        weekStart={settings.weekStart}
        locale={settings.locale}
      />
      <TextField
        label={t("amount")}
        inputMode="decimal"
        value={amount}
        error={total === null ? t("amountInvalid") : undefined}
        onChange={(input) => {
          setAmount(input.target.value);
          update(input.target.value, split);
        }}
      />
      {parts === undefined ? (
        <>
          <SelectField
            label={t("category")}
            value={spent.categoryId ?? ""}
            options={categoryOptions}
            onValueChange={(categoryId) => {
              onChange({
                proposal: { ...spent, categoryId: categoryId === "" ? null : categoryId },
              });
            }}
          />
          {adults.length > 0 && (
            <SplitControl
              total={total}
              payerId={meId}
              adults={adultChoices}
              value={split}
              onChange={(next) => {
                setSplit(next);
                update(amount, next);
              }}
              money={money}
              words={splitWords}
            />
          )}
          <Button
            ref={splitRef}
            className="self-start"
            variant="outline"
            size="sm"
            onClick={splitIntoParts}
          >
            {t("splitCategories")}
          </Button>
        </>
      ) : (
        <>
          <div ref={handoffRef} className="flex flex-col gap-3">
            {keyedParts.map(({ part, key }, index) => (
              <PartRow
                key={key}
                rowKey={String(key)}
                number={index + 1}
                part={part}
                categoryOptions={categoryOptions}
                adults={adultChoices}
                meId={meId}
                splitWords={splitWords}
                onChange={(next) => {
                  changePart(index, next);
                }}
                onRemove={() => {
                  removePart(index);
                }}
              />
            ))}
          </div>
          <Button
            ref={addRef}
            className="self-start"
            variant="outline"
            size="sm"
            onClick={() => {
              setPartKeys((keys) => [...keys, addKey()]);
              onChange({
                parts: [...parts, { categoryId: null, amount: left > 0 ? left : null }],
              });
            }}
          >
            {t("addPart")}
          </Button>
          {left !== 0 && (
            <p role="status" className="text-body text-member-coral-ink">
              {left > 0
                ? t("partsLeft", { amount: formatMoney(BigInt(left), money) })
                : t("partsOver", { amount: formatMoney(BigInt(-left), money) })}
            </p>
          )}
        </>
      )}
    </ProposalCard>
  );
}

/**
 * One category's part of a split receipt (#1775): its category, its amount, and its own split with other adults,
 * with Remove.
 *
 * @param props - The part.
 * @param props.rowKey - Its row's key, which the focus is handed on by when a part is removed.
 * @param props.number - Its place, from 1, for its name.
 * @param props.part - The part as reviewed.
 * @param props.categoryOptions - The spending categories, with Choose a category first.
 * @param props.adults - The other adults it can be split with.
 * @param props.meId - The reviewer, who pays.
 * @param props.splitWords - The split control's words.
 * @param props.onChange - Takes the part as changed.
 * @param props.onRemove - Removes it.
 */
function PartRow({
  rowKey,
  number,
  part,
  categoryOptions,
  adults,
  meId,
  splitWords,
  onChange,
  onRemove,
}: {
  readonly rowKey: string;
  readonly number: number;
  readonly part: ReviewedPart;
  readonly categoryOptions: readonly { value: string; label: string }[];
  readonly adults: readonly SplitAdult[];
  readonly meId: string;
  readonly splitWords: SplitWords;
  readonly onChange: (part: ReviewedPart) => void;
  readonly onRemove: () => void;
}) {
  const t = useTranslations("app.imports.review");
  const money = useBudgetMoney();
  const labelId = useId();
  const [amount, setAmount] = useState(() =>
    part.amount === null ? "" : amountFieldText(BigInt(part.amount), money),
  );
  const [split, setSplit] = useState<SplitValue>({ with: [], mode: "equal", entered: {} });
  const read = readAmount(amount, money);
  const minor = read.ok && read.minor > 0n ? read.minor : null;
  // The amount and its split are worked out together, as the receipt's own are, so a split always adds up to its part.
  const update = (nextAmount: string, nextSplit: SplitValue, categoryId = part.categoryId) => {
    const next = readAmount(nextAmount, money);
    const value = next.ok && next.minor > 0n ? next.minor : null;
    const worked = splitOf(value, meId, nextSplit, money);
    onChange({
      categoryId,
      amount: value === null ? null : Number(value),
      split: worked?.parts.map((share) => ({
        memberId: share.memberId,
        amount: Number(share.amount),
      })),
      invalid: worked?.valid === false,
    });
  };
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="flex flex-col gap-3 rounded-card border border-border p-3"
      {...focusRowProps(rowKey)}
    >
      <div className="flex items-center justify-between gap-2">
        <p id={labelId} className="text-label">
          {t("part", { number })}
        </p>
        <IconButton
          label={t("removePart", { number })}
          variant="ghost"
          size="sm"
          onClick={onRemove}
        >
          <XIcon />
        </IconButton>
      </div>
      <SelectField
        label={t("category")}
        value={part.categoryId ?? ""}
        options={categoryOptions}
        onValueChange={(categoryId) => {
          update(amount, split, categoryId === "" ? null : categoryId);
        }}
      />
      <TextField
        label={t("amount")}
        inputMode="decimal"
        value={amount}
        error={minor === null ? t("amountInvalid") : undefined}
        onChange={(input) => {
          setAmount(input.target.value);
          update(input.target.value, split);
        }}
      />
      {adults.length > 0 && (
        <SplitControl
          total={minor}
          payerId={meId}
          adults={adults}
          value={split}
          onChange={(next) => {
            setSplit(next);
            update(amount, next);
          }}
          money={money}
          words={splitWords}
        />
      )}
    </div>
  );
}
