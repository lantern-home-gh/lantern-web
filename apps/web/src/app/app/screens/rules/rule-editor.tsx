// rule-editor.tsx: Settings → Member rules → a rule: words or a pattern, the members its events are for, its place in
// the order, and deleting it; with a preview of the coming events it would match.

"use client";

import {
  ApiError,
  nowInstant,
  type Member,
  type MemberRule,
  type MemberRuleMatch,
} from "@app/shared";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toDate, toJsDate } from "@/components/calendar/time-grid";
import { IconButton } from "@/components/icon-button";
import { MemberPicker } from "@/components/member-picker";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useOccurrences } from "@/lib/queries";
import { usePressed } from "@/lib/use-pressed";
import { appPath, navigate } from "../../router";
import { ConfirmDialog, failureOf } from "../family/dialogs";
import { useCreateMemberRule, useDeleteMemberRule, useUpdateMemberRule } from "./mutations";
import { patternRefusal, previewMatches } from "./preview";

export interface RuleEditorProps {
  /** The rule, or `undefined` for a new one. */
  readonly rule: MemberRule | undefined;
  /** Every rule, for its place in the order. */
  readonly rules: readonly MemberRule[];
  readonly members: readonly Member[];
}

const LIST = appPath("more", "settings", "rules");
const MATCH_TYPES = ["contains", "regex"] as const;

/** How long ahead the preview looks. */
const PREVIEW_DAYS = 30;

/** The editor. */
export function RuleEditor({ rule, rules, members }: RuleEditorProps) {
  const t = useTranslations("app.rules");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const [matchType, setMatchType] = useState<MemberRuleMatch>(rule?.matchType ?? "contains");
  const [pattern, setPattern] = useState(rule?.pattern ?? "");
  const [memberIds, setMemberIds] = useState<string[]>([...(rule?.memberIds ?? [])]);
  const [missing, setMissing] = useState({ pattern: false, members: false });
  const [failure, setFailure] = useState<
    "invalid_pattern" | "unsupported_pattern" | "invalid" | "unavailable" | null
  >(null);
  const [confirming, setConfirming] = useState(false);
  const create = useCreateMemberRule();
  const update = useUpdateMemberRule();
  const remove = useDeleteMemberRule();
  const press = usePressed(create.isPending || update.isPending);
  const saving = press("save");
  const position = rule === undefined ? -1 : rules.findIndex((r) => r.id === rule.id);

  // The next 30 days from now, as the preview's window; fixed for the editor's life so the query key is stable.
  const window = useMemo(() => {
    const now = nowInstant();
    return { start: now.toString(), end: now.add({ hours: 24 * PREVIEW_DAYS }).toString() };
  }, []);
  const coming = useOccurrences(window);
  const matches = previewMatches({ pattern, matchType }, coming.data ?? []);

  /**
   * Records why a write failed: a refused pattern as malformed or as something RE2 leaves out, told apart here.
   *
   * @param error - What the write threw.
   */
  function failed(error: unknown) {
    setFailure(
      error instanceof ApiError && error.problem.code === "invalid_pattern"
        ? patternRefusal(pattern)
        : failureOf(error) === "unavailable"
          ? "unavailable"
          : "invalid",
    );
  }

  /** Saves the form, then returns to the list. */
  async function save() {
    const found = { pattern: pattern.trim() === "", members: memberIds.length === 0 };
    setMissing(found);
    if (found.pattern || found.members) return;
    setFailure(null);
    try {
      const body = { pattern: pattern.trim(), matchType, memberIds };
      if (rule === undefined) await create.mutateAsync(body);
      else await update.mutateAsync({ id: rule.id, body });
      navigate(LIST);
    } catch (error) {
      failed(error);
    }
  }

  /**
   * Moves the rule one place.
   *
   * @param delta - -1 up, +1 down.
   */
  async function move(delta: -1 | 1) {
    if (rule === undefined) return;
    setFailure(null);
    try {
      await update.mutateAsync({ id: rule.id, body: { priority: position + delta } });
    } catch (error) {
      failed(error);
    }
  }

  const day = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  });

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-col gap-2">
          <p id="rule-match" className="text-body font-medium">
            {t("editor.match")}
          </p>
          <ToggleGroup
            variant="outline"
            aria-labelledby="rule-match"
            value={[matchType]}
            onValueChange={(values: unknown[]) => {
              // Base UI reports the pressed items; a tap on the pressed one sends an empty list, which changes nothing.
              const next = MATCH_TYPES.find((value) => value === values[0]);
              if (next !== undefined) setMatchType(next);
            }}
          >
            {MATCH_TYPES.map((value) => (
              <ToggleGroupItem key={value} value={value}>
                {t(`editor.matchTypes.${value}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <TextField
          label={matchType === "contains" ? t("editor.words") : t("editor.pattern")}
          description={matchType === "contains" ? t("editor.wordsHint") : t("editor.patternHint")}
          value={pattern}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setPattern(event.target.value);
          }}
          error={missing.pattern ? t("editor.patternRequired") : undefined}
        />
        <div className="flex flex-col gap-2">
          <p className="text-body font-medium">{t("editor.members")}</p>
          <MemberPicker
            label={t("editor.members")}
            members={members}
            selected={memberIds}
            onChange={setMemberIds}
          />
          {missing.members && (
            <p className="text-caption text-member-coral-ink">{t("editor.membersRequired")}</p>
          )}
        </div>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <Button type="submit" className="self-start" {...saving}>
          {saving.pending
            ? t("editor.saving")
            : rule === undefined
              ? t("editor.create")
              : t("editor.save")}
        </Button>
      </form>

      <SettingsSection title={t("preview.title")} description={t("preview.manualNote")}>
        {matches === null ? (
          <p className="text-body text-text-muted">{t("preview.unreadable")}</p>
        ) : matches.length === 0 ? (
          <p className="text-body text-text-muted">{t("preview.none")}</p>
        ) : (
          <ul aria-label={t("preview.title")} className="flex flex-col gap-1 text-body">
            {matches.map((match) => (
              <li key={match.title} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{match.title}</span>
                <span className="shrink-0 text-text-muted">
                  {day.format(
                    match.first.when.allDay
                      ? toDate(match.first.when.startDate, timeZone, 12)
                      : toJsDate(match.first.when.start),
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>

      {rule !== undefined && (
        <>
          <SettingsSection title={t("editor.orderTitle")} description={t("editor.orderHint")}>
            <p className="text-caption text-text-muted">
              {t("editor.orderPosition", { position: position + 1, count: rules.length })}
            </p>
            <div className="flex gap-3">
              <IconButton
                label={t("editor.moveUp")}
                variant="secondary"
                {...press("up", () => {
                  void move(-1);
                })}
                disabled={position <= 0 || update.isPending}
              >
                <ArrowUpIcon />
              </IconButton>
              <IconButton
                label={t("editor.moveDown")}
                variant="secondary"
                {...press("down", () => {
                  void move(1);
                })}
                disabled={position >= rules.length - 1 || update.isPending}
              >
                <ArrowDownIcon />
              </IconButton>
            </div>
          </SettingsSection>
          <SettingsSection title={t("editor.deleteTitle")}>
            <Button
              type="button"
              variant="destructive"
              className="self-start"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t("editor.delete")}
            </Button>
          </SettingsSection>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t("deleteDialog.title")}
            description={t("deleteDialog.description", { pattern: rule.pattern })}
            confirmLabel={t("editor.delete")}
            onConfirm={async () => {
              await remove.mutateAsync({ id: rule.id });
              navigate(LIST);
            }}
          />
        </>
      )}
    </div>
  );
}
