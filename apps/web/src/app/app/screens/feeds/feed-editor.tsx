// feed-editor.tsx: a calendar feed's editor: its name, whose events (the whole family or chosen members), whether
// subscribed calendars and notes go out; and, for an existing feed, a new link or revoking it.

"use client";

import type { Member, OutboundFeed } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { MemberPicker } from "@/components/member-picker";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { appPath, navigate } from "../../router";
import { ConfirmDialog, failureOf } from "../family/dialogs";
import { useCreateFeed, useRevokeFeed, useRotateFeed, useUpdateFeed } from "./mutations";

export interface FeedEditorProps {
  /** The feed, or `undefined` for a new one. */
  readonly feed: OutboundFeed | undefined;
  readonly members: readonly Member[];
  /** Shows a link just made or rotated. */
  readonly onLink: (url: string) => void;
}

const SCOPES = ["family", "members"] as const;

/** The editor. */
export function FeedEditor({ feed, members, onLink }: FeedEditorProps) {
  const t = useTranslations("app.feeds.editor");
  const [name, setName] = useState(feed?.name ?? "");
  const [scope, setScope] = useState<(typeof SCOPES)[number]>(
    feed?.memberIds == null ? "family" : "members",
  );
  const [memberIds, setMemberIds] = useState<string[]>([...(feed?.memberIds ?? [])]);
  const [includeImported, setIncludeImported] = useState(feed?.includeImported ?? false);
  const [includeNotes, setIncludeNotes] = useState(feed?.includeNotes ?? false);
  const [missing, setMissing] = useState({ name: false, members: false });
  const [failure, setFailure] = useState<"invalid" | "unavailable" | null>(null);
  const [confirming, setConfirming] = useState<"rotate" | "revoke" | null>(null);
  const create = useCreateFeed();
  const update = useUpdateFeed();
  const rotate = useRotateFeed();
  const revoke = useRevokeFeed();
  const importedId = useId();
  const notesId = useId();
  const pending = create.isPending || update.isPending;

  async function save() {
    const found = {
      name: name.trim() === "",
      members: scope === "members" && memberIds.length === 0,
    };
    setMissing(found);
    if (found.name || found.members) return;
    setFailure(null);
    const body = {
      name: name.trim(),
      memberIds: scope === "family" ? null : memberIds,
      includeImported,
      includeNotes,
    };
    try {
      if (feed === undefined) onLink((await create.mutateAsync(body)).url);
      else {
        await update.mutateAsync({ id: feed.id, body });
        navigate(appPath("feeds"));
      }
    } catch (error) {
      setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label={t("name")}
          description={t("nameHint")}
          value={name}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
          }}
          error={missing.name ? t("nameRequired") : undefined}
        />
        <div className="flex flex-col gap-2">
          <p id="feed-scope" className="text-body font-medium">
            {t("whose")}
          </p>
          <ToggleGroup
            variant="outline"
            aria-labelledby="feed-scope"
            value={[scope]}
            onValueChange={(values: unknown[]) => {
              const next = SCOPES.find((value) => value === values[0]);
              if (next !== undefined) setScope(next);
            }}
          >
            {SCOPES.map((value) => (
              <ToggleGroupItem key={value} value={value}>
                {t(`scopes.${value}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {scope === "members" && (
            <>
              <MemberPicker
                label={t("members")}
                members={members}
                selected={memberIds}
                onChange={setMemberIds}
              />
              {missing.members && (
                <p className="text-caption text-member-coral-ink">{t("membersRequired")}</p>
              )}
            </>
          )}
        </div>
        <div className="flex min-h-8 items-center justify-between gap-4">
          <div className="flex flex-col">
            <span id={importedId} className="text-body font-semibold">
              {t("imported")}
            </span>
            <span className="text-caption text-text-muted">{t("importedHint")}</span>
          </div>
          <Switch
            aria-labelledby={importedId}
            checked={includeImported}
            onCheckedChange={setIncludeImported}
          />
        </div>
        <div className="flex min-h-8 items-center justify-between gap-4">
          <div className="flex flex-col">
            <span id={notesId} className="text-body font-semibold">
              {t("notes")}
            </span>
            <span className="text-caption text-text-muted">{t("notesHint")}</span>
          </div>
          <Switch
            aria-labelledby={notesId}
            checked={includeNotes}
            onCheckedChange={setIncludeNotes}
          />
        </div>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? t("saving") : feed === undefined ? t("create") : t("save")}
        </Button>
      </form>
      {feed !== undefined && (
        <>
          <SettingsSection title={t("rotateTitle")} description={t("rotateHint")}>
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() => {
                setConfirming("rotate");
              }}
            >
              {t("rotate")}
            </Button>
          </SettingsSection>
          <SettingsSection title={t("revokeTitle")} description={t("revokeHint")}>
            <Button
              type="button"
              variant="destructive"
              className="self-start"
              onClick={() => {
                setConfirming("revoke");
              }}
            >
              {t("revoke")}
            </Button>
          </SettingsSection>
          <ConfirmDialog
            open={confirming !== null}
            onOpenChange={(open) => {
              if (!open) setConfirming(null);
            }}
            title={confirming === "rotate" ? t("rotateDialog.title") : t("revokeDialog.title")}
            description={
              confirming === "rotate"
                ? t("rotateDialog.description", { name: feed.name })
                : t("revokeDialog.description", { name: feed.name })
            }
            confirmLabel={confirming === "rotate" ? t("rotate") : t("revoke")}
            onConfirm={async () => {
              if (confirming === "rotate") {
                onLink((await rotate.mutateAsync({ id: feed.id })).url);
              } else {
                await revoke.mutateAsync({ id: feed.id });
                navigate(appPath("feeds"));
              }
            }}
          />
        </>
      )}
    </div>
  );
}
