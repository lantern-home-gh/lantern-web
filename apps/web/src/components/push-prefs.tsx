// push-prefs.tsx: the kinds of notification this device gets, as More → Notifications shows them: a switch for each
// kind offered, the lead time for event reminders, and whether notifications may name what they're about.

"use client";

import { EVENT_REMINDER_LEADS, type MemberRole, type PushPrefs } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { SelectField } from "@/components/select-field";
import { Switch } from "@/components/ui/switch";
import { kindsFor, withPref } from "@/lib/push-prefs";

export interface PushPrefsFormProps {
  readonly prefs: PushPrefs;
  /** The signed-in member's role, which decides the kinds offered (`kindsFor`). */
  readonly memberRole: MemberRole;
  /** A change is being saved, so the controls wait. */
  readonly disabled: boolean;
  /** Called with the whole prefs after each change. */
  readonly onChange: (prefs: PushPrefs) => void;
}

/**
 * The switches, sent as each one changes.
 *
 * @param props - The prefs, the role, whether a save is under way, and the change handler.
 * @param props.prefs - What this device is told of.
 * @param props.memberRole - The member's role.
 * @param props.disabled - Whether the controls wait.
 * @param props.onChange - Takes the whole prefs after a change.
 */
export function PushPrefsForm({ prefs, memberRole, disabled, onChange }: PushPrefsFormProps) {
  const t = useTranslations("app.notifications.kinds");
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col divide-y divide-border">
        {kindsFor(memberRole).map((kind) => (
          <SwitchRow
            key={kind}
            title={t(`${kind}.title`)}
            description={t(`${kind}.description`)}
            checked={prefs[kind]}
            disabled={disabled}
            onChange={(checked) => {
              onChange(withPref(prefs, kind, checked));
            }}
          />
        ))}
        <SwitchRow
          title={t("showDetails.title")}
          description={t("showDetails.description")}
          checked={prefs.showDetails}
          disabled={disabled}
          onChange={(checked) => {
            onChange(withPref(prefs, "showDetails", checked));
          }}
        />
      </ul>
      {prefs.eventReminders && (
        <div className="pt-3">
          <SelectField
            label={t("eventLead")}
            value={String(prefs.eventLeadMinutes)}
            disabled={disabled}
            options={EVENT_REMINDER_LEADS.map((minutes) => ({
              value: String(minutes),
              label: t("leadMinutes", { minutes }),
            }))}
            onValueChange={(value) => {
              const minutes = EVENT_REMINDER_LEADS.find((lead) => String(lead) === value);
              if (minutes !== undefined) onChange(withPref(prefs, "eventLeadMinutes", minutes));
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * One kind's row: its name and what it's for, beside its switch.
 *
 * @param props - The words, the state, and the change handler.
 * @param props.title - The kind's name, which labels the switch.
 * @param props.description - What it sends.
 * @param props.checked - Whether it's on.
 * @param props.disabled - Whether the switch waits.
 * @param props.onChange - Takes the new state.
 */
function SwitchRow({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  readonly title: string;
  readonly description: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex min-h-12 items-center justify-between gap-4 py-2">
      <div className="flex min-w-0 flex-col">
        <span id={`${id}-title`} className="text-body font-semibold">
          {title}
        </span>
        <span id={`${id}-description`} className="text-caption text-text-muted">
          {description}
        </span>
      </div>
      <Switch
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </li>
  );
}
