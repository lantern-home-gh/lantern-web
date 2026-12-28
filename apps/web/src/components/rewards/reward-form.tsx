// reward-form.tsx: a reward's fields as its editor shows them: title, emoji or picture, cost, who it's for, a limit on
// how many, and, for a stored reward, whether it can be asked for.

"use client";

import type { Member } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { MemberPicker } from "@/components/member-picker";
import { PicturePicker } from "@/components/photos/picture-picker";
import { TextField } from "@/components/text-field";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { RewardDraft, RewardDraftError } from "./reward-draft";

/** A dozen emoji for the usual rewards, one tap each; a reward without one, or a picture, shows a gift. */
const EMOJI = ["🍨", "🍕", "🍿", "🎬", "🎮", "📱", "🎨", "📚", "🧸", "⚽", "🛝", "🌙"] as const;

export interface RewardFormProps {
  readonly draft: RewardDraft;
  readonly onChange: (draft: RewardDraft) => void;
  /** Who can have rewards: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** The field the check before saving found wrong, if any. */
  readonly error: RewardDraftError | null;
  /** Whether the reward is stored, which offers taking it out of reach. */
  readonly stored: boolean;
}

/**
 * The form. Numbers are typed, since a reward can cost a hundred stars or more; who it's for starts as everyone.
 *
 * @param props - The draft, its handler, the members, the error, and whether it's stored.
 * @param props.draft - The reward being written.
 * @param props.onChange - Called with the whole draft after each change.
 * @param props.members - Who can have rewards.
 * @param props.error - The field to mark wrong.
 * @param props.stored - Whether Available shows.
 */
export function RewardForm({ draft, onChange, members, error, stored }: RewardFormProps) {
  const t = useTranslations("rewards.form");
  const emojiId = useId();
  const set = (patch: Partial<RewardDraft>) => {
    onChange({ ...draft, ...patch });
  };
  const choices: readonly string[] =
    draft.emoji === null || (EMOJI as readonly string[]).includes(draft.emoji)
      ? EMOJI
      : [draft.emoji, ...EMOJI];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <TextField
          label={t("title")}
          value={draft.title}
          autoComplete="off"
          error={error === "title" ? t("errors.title") : undefined}
          onChange={(event) => {
            set({ title: event.target.value });
          }}
        />
        <p id={emojiId} className="text-body font-medium">
          {t("emoji")}
        </p>
        <ToggleGroup
          variant="outline"
          aria-labelledby={emojiId}
          className="flex-wrap"
          value={draft.emoji === null ? [] : [draft.emoji]}
          onValueChange={(values: unknown[]) => {
            // A tap on the pressed one clears it.
            set({ emoji: choices.find((value) => value === values[0]) ?? null });
          }}
        >
          {choices.map((value) => (
            <ToggleGroupItem key={value} value={value} aria-label={value}>
              {value}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <PicturePicker
          label={t("picture")}
          value={{ id: draft.photoId, url: draft.photoUrl }}
          onChange={(picture) => {
            set({ photoId: picture.id, photoUrl: picture.url });
          }}
        />
      </div>

      <TextField
        label={t("cost")}
        description={t("costHint")}
        inputMode="numeric"
        value={draft.cost}
        error={error === "cost" ? t("errors.cost") : undefined}
        onChange={(event) => {
          set({ cost: event.target.value });
        }}
      />

      <div className="flex flex-col gap-2">
        {/* Shown as the other fields' labels are, and hidden from assistive tech: the picker's group has the name. */}
        <p aria-hidden className="text-body font-medium">
          {t("who")}
        </p>
        <MemberPicker
          label={t("who")}
          members={members}
          selected={draft.memberIds}
          onChange={(memberIds) => {
            set({ memberIds });
          }}
        />
        {draft.memberIds.length === 0 && (
          <p className="text-caption text-text-muted">{t("everyone")}</p>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-card bg-surface-muted px-3.5 py-3">
        <SwitchRow
          label={t("limited")}
          description={t("limitedHint")}
          checked={draft.limited}
          onCheckedChange={(limited) => {
            set({ limited });
          }}
        />
        {draft.limited && (
          <TextField
            label={t("quantity")}
            inputMode="numeric"
            value={draft.quantity}
            error={error === "quantity" ? t("errors.quantity") : undefined}
            onChange={(event) => {
              set({ quantity: event.target.value });
            }}
          />
        )}
        {stored && (
          <SwitchRow
            label={t("active")}
            description={t("activeHint")}
            checked={draft.active}
            onCheckedChange={(active) => {
              set({ active });
            }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * A switch with its name and what it does.
 *
 * @param props - The words and the switch's state.
 * @param props.label - The switch's name.
 * @param props.description - What it does.
 * @param props.checked - Whether it's on.
 * @param props.onCheckedChange - Called with the new state.
 */
function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <span className="flex flex-1 flex-col">
        <span id={id} className="text-body font-semibold">
          {label}
        </span>
        <span className="text-caption text-text-muted">{description}</span>
      </span>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
