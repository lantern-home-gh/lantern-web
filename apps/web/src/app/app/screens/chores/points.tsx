// points.tsx: the adults' Points page (the canvas's Points board): each member's balance and recent entries, each with
// its reason, and a bonus or penalty with a note.
"use client";

import { apiFetch, pointEntrySchema, type Member, type PointsAdjustment } from "@app/shared";
import { ChevronLeftIcon, MinusIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { MemberAvatar } from "@/components/member-avatar";
import { NumberStepper } from "@/components/number-stepper";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { useApiMutation } from "@/lib/api-mutation";
import { recheckedError } from "@/lib/draft-error";
import { goBack } from "@/lib/back-navigation";
import { screenPath } from "@/lib/navigation";
import {
  useBalance,
  useChores,
  useHabits,
  useHousehold,
  useLedger,
  useMembers,
  useRedemptions,
  useRoutines,
} from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useDocumentTitle } from "@/lib/document-title";
import { entryReason, type LedgerNames } from "./ledger-words";

/** How many entries a card shows at first, and how many more each Show more adds, up to the ledger's page size. */
const FIRST_ENTRIES = 5;
const MORE_ENTRIES = 20;
const MOST_ENTRIES = 100;

/** A bonus or penalty being given: to whom, and which. */
interface Adjusting {
  readonly member: Member;
  readonly sign: 1 | -1;
}

/**
 * What's wrong with a bonus's or penalty's note before it's given.
 *
 * @param note - The note as typed.
 * @returns "note" while it's blank, or null.
 */
function noteError(note: string): "note" | null {
  return note.trim() === "" ? "note" : null;
}

/**
 * One member's card: their balance in their colours, below zero in coral, their latest entries, and Bonus and Penalty.
 *
 * @param props - The member.
 * @param props.member - Whose points.
 * @param props.onAdjust - Called with +1 for a bonus or -1 for a penalty.
 */
function MemberPoints({
  member,
  onAdjust,
}: {
  readonly member: Member;
  readonly onAdjust: (sign: 1 | -1) => void;
}) {
  const t = useTranslations("app.chores.points");
  const locale = useLocale();
  const household = useHousehold();
  const [limit, setLimit] = useState(FIRST_ENTRIES);
  const balance = useBalance(member.id);
  const ledger = useLedger(member.id, limit);
  // Entries are named by what they were for, from the records already read (#1403); one deleted since by its kind.
  const chores = useChores();
  const habits = useHabits();
  const routines = useRoutines();
  const redemptions = useRedemptions();
  const names: LedgerNames = {
    chores: chores.data ?? [],
    habits: habits.data ?? [],
    routines: routines.data ?? [],
    redemptions: redemptions.data ?? [],
  };
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: household.data?.timeFormat === "h24" ? "h23" : "h12",
    timeZone: household.data?.timezone ?? "UTC",
  });
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
  const total = balance.data?.balance;
  const entries = ledger.data?.entries ?? [];
  return (
    <section
      aria-label={member.name}
      className="flex flex-col overflow-hidden rounded-card border border-border bg-surface"
    >
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{
          backgroundColor: `var(--member-${member.color}-fill)`,
          color: `var(--member-${member.color}-ink)`,
        }}
      >
        <MemberAvatar
          name={member.name}
          color={member.color}
          emoji={member.avatarEmoji}
          buddy={member.buddyId ?? null}
          photoUrl={member.avatarUrl}
          decorative
        />
        <span className="flex-1 text-title">{member.name}</span>
        {total !== undefined && (
          <span className={cn("text-date tabular-nums", total < 0 && "text-member-coral-ink")}>
            {t("balance", { count: total })}
          </span>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-border px-4">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-baseline gap-3 py-2">
            <span
              className={cn(
                "min-w-11 shrink-0 text-body font-extrabold tabular-nums",
                entry.delta > 0 ? "text-member-lime-ink" : "text-member-coral-ink",
              )}
            >
              {signed.format(entry.delta)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-body font-semibold">
                {entryReason(entry, names, (key, values) => t(key, values))}
              </span>
              <span className="text-caption text-text-muted">
                {when.format(entry.createdAt.epochMilliseconds)}
              </span>
            </span>
          </li>
        ))}
        {ledger.data !== undefined && entries.length === 0 && (
          <li className="py-3 text-body text-text-muted">{t("none")}</li>
        )}
      </ul>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-2 pb-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onAdjust(1);
          }}
        >
          <PlusIcon />
          {t("giveBonus")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onAdjust(-1);
          }}
        >
          <MinusIcon />
          {t("givePenalty")}
        </Button>
        {ledger.data?.nextBefore != null && limit < MOST_ENTRIES && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => {
              setLimit(Math.min(limit + MORE_ENTRIES, MOST_ENTRIES));
            }}
          >
            {t("more")}
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * The bonus or penalty: how many stars, in a stepper, and what for, which the ledger keeps. Online, and audited.
 *
 * @param props - What's being given.
 * @param props.adjusting - To whom, and which.
 * @param props.onClose - Called when it's given or cancelled.
 */
function AdjustDialog({
  adjusting,
  onClose,
}: {
  readonly adjusting: Adjusting;
  readonly onClose: () => void;
}) {
  const t = useTranslations("app.chores.points");
  const [amount, setAmount] = useState(5);
  const [note, setNote] = useState("");
  const [error, setError] = useState<"note" | "failed" | null>(null);
  const adjust = useApiMutation(
    (body: PointsAdjustment, headers) =>
      apiFetch(pointEntrySchema, "/points/adjustments", { method: "POST", body, headers }),
    ["points", "chore"],
  );
  const { member, sign } = adjusting;
  const give = async () => {
    if (noteError(note) !== null) {
      setError("note");
      return;
    }
    try {
      await adjust.mutateAsync({ memberId: member.id, delta: sign * amount, note: note.trim() });
      onClose();
    } catch {
      setError("failed");
    }
  };
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className="sm:max-w-md"
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">
          {sign > 0 ? t("bonusFor", { name: member.name }) : t("penaltyFor", { name: member.name })}
        </ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-body font-semibold">{t("stars")}</span>
          <NumberStepper
            value={amount}
            onChange={setAmount}
            min={1}
            max={1000}
            label={t("stars")}
            valueText={t("starCount", { count: amount })}
            fewerLabel={t("fewer")}
            moreLabel={t("moreStars")}
          />
        </div>
        <TextField
          label={t("note")}
          value={note}
          maxLength={200}
          autoComplete="off"
          error={error === "note" ? t("noteRequired") : undefined}
          onChange={(event) => {
            setNote(event.target.value);
            // A note asked for stops being marked once one is typed; a failed save keeps its message.
            if (error === "note") setError(recheckedError(error, event.target.value, noteError));
          }}
        />
        {error === "failed" && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("failed")}
          </p>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button
          disabled={adjust.isPending}
          onClick={() => {
            // Its failures are shown in the dialog.
            give().catch(() => undefined);
          }}
        >
          {sign > 0 ? t("give", { count: amount }) : t("take", { count: amount })}
        </Button>
      </ResponsiveDialogFooter>
    </ResponsiveDialog>
  );
}

/** The page: a card per member who does chores, two across from `md` up. App only, for adults and admins. */
export function PointsPage() {
  const t = useTranslations("app.chores.points");
  useDocumentTitle(t("title"));
  const members = useMembers();
  const [adjusting, setAdjusting] = useState<Adjusting | null>(null);
  const people = (members.data ?? []).filter(
    (member) => member.active && member.role !== "contributor",
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            goBack(screenPath("app", "chores"));
          }}
        >
          <ChevronLeftIcon />
          {t("back")}
        </Button>
        <h2 className="text-title">{t("title")}</h2>
      </div>
      <p className="text-body text-text-muted">{t("intro")}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {people.map((member) => (
          <MemberPoints
            key={member.id}
            member={member}
            onAdjust={(sign) => {
              setAdjusting({ member, sign });
            }}
          />
        ))}
      </div>
      <DialogPresence>
        {adjusting !== null && (
          <AdjustDialog
            key={`${adjusting.member.id}/${String(adjusting.sign)}`}
            adjusting={adjusting}
            onClose={() => {
              setAdjusting(null);
            }}
          />
        )}
      </DialogPresence>
    </div>
  );
}
