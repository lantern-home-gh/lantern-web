// upload-links.tsx: Photos → Upload links, for adults and admins: make a private link for a relative, copy it or show its
// QR code once, see the live links with what waits from each, choose whether one approves its photos, and revoke one.

// Online only. The link's address is this server's, inside the mobile app too, where the page's own origin is the app's.
"use client";

import { nowInstant, type UploadLink } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { QrCode } from "@/components/qr-code";
import { SelectField } from "@/components/select-field";
import { LIST_CARD } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { copyText } from "@/lib/clipboard";
import { lanternHost } from "@/lib/host";
import { useUploadLinks } from "@/lib/queries";
import { usePlanOffers } from "@/lib/plan";
import { PlanOff } from "../plan-off";
import { appPath } from "../../router";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import { useCreateUploadLink, useRevokeUploadLink, useUpdateUploadLink } from "./photo-writes";

/** How long a new link lasts, in days; "never" lasts until revoked. */
const EXPIRIES = ["never", "7", "30", "90"] as const;

/**
 * A token's page, at this household's server.
 *
 * @param token - The link's token.
 * @returns The page's address.
 */
function linkUrl(token: string): string {
  const base = lanternHost()?.baseUrl ?? window.location.origin;
  return `${base}/upload/${token}`;
}

/**
 * The upload links page, or, on a plan without photos, the notice saying they come with Lantern Full (HOST-1).
 */
export function UploadLinksScreen() {
  if (!usePlanOffers("photos")) return <PlanOff feature="photos" />;
  return <UploadLinksPage />;
}

/**
 * The page.
 *
 * Side effects: Make link sends `POST /upload-links`; a link's switch `PATCH /upload-links/:id`; Revoke, after a
 * confirmation, `DELETE /upload-links/:id`.
 *
 * @returns The page.
 */
function UploadLinksPage() {
  const t = useTranslations("app.photos.links");
  const autoApproveId = useId();
  const locale = useLocale();
  const links = useUploadLinks(true);
  const create = useCreateUploadLink();
  const revoke = useRevokeUploadLink();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState<(typeof EXPIRIES)[number]>("never");
  const [autoApprove, setAutoApprove] = useState(false);
  const [made, setMade] = useState<{ readonly name: string; readonly url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<UploadLink | null>(null);
  const [failed, setFailed] = useState(false);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const make = async () => {
    setFailed(false);
    try {
      const { link, token } = await create.mutateAsync({
        name: name.trim(),
        expiresInDays: expiry === "never" ? null : Number(expiry),
        autoApprove,
      });
      setMade({ name: link.name, url: linkUrl(token) });
      setCopied(false);
      setName("");
      // Off again for the next link: it's a choice about one person, never one left on from the last.
      setAutoApprove(false);
    } catch {
      setFailed(true);
    }
  };

  /**
   * One link's line: when it was made, how long it lasts, when it was last used, and what waits from it.
   *
   * @param link - The link.
   * @returns The words.
   */
  const describe = (link: UploadLink) =>
    [
      t("made", { date: date.format(link.createdAt.epochMilliseconds) }),
      link.expiresAt === null
        ? null
        : link.expiresAt.epochMilliseconds <= nowInstant().epochMilliseconds
          ? t("expired")
          : t("until", { date: date.format(link.expiresAt.epochMilliseconds) }),
      link.lastUsedAt === null
        ? null
        : t("lastUsed", { date: date.format(link.lastUsedAt.epochMilliseconds) }),
      link.waiting > 0 ? t("waiting", { count: link.waiting }) : null,
    ]
      .filter((part) => part !== null)
      .join(", ");

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={appPath("photos")} backLabel={t("back")} />
      <p className="text-body text-text-muted">{t("intro")}</p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() !== "" && !create.isPending) void make();
        }}
      >
        <div className="min-w-48 flex-1">
          <TextField
            label={t("name")}
            placeholder={t("namePlaceholder")}
            value={name}
            maxLength={80}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </div>
        <div className="w-40">
          <SelectField
            label={t("expires")}
            value={expiry}
            onValueChange={setExpiry}
            options={EXPIRIES.map((value) => ({
              value,
              label: value === "never" ? t("never") : t("days", { count: Number(value) }),
            }))}
          />
        </div>
        <div className="flex w-full items-start gap-3">
          <Switch
            id={autoApproveId}
            aria-describedby={`${autoApproveId}-hint`}
            className="mt-0.5"
            checked={autoApprove}
            onCheckedChange={setAutoApprove}
          />
          <div className="flex min-w-0 flex-col">
            <label htmlFor={autoApproveId} className="text-sm font-medium">
              {t("autoApprove")}
            </label>
            <span id={`${autoApproveId}-hint`} className="text-caption text-text-muted">
              {t("autoApproveHint")}
            </span>
          </div>
        </div>
        <Button type="submit" pending={create.isPending} disabled={name.trim() === ""}>
          {create.isPending ? t("making") : t("make")}
        </Button>
      </form>
      {failed && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t("failed")}
        </p>
      )}
      {links.data?.length === 0 && <p className="text-body text-text-muted">{t("empty")}</p>}
      {(links.data?.length ?? 0) > 0 && (
        <ul className={LIST_CARD} aria-label={t("title")}>
          {(links.data ?? []).map((link) => (
            <li key={link.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {/* At least this wide, so on a phone the switch and Revoke go to a line of their own. */}
              <div className="flex min-w-48 flex-1 flex-col">
                <span className="truncate text-sm font-semibold">{link.name}</span>
                <span className="text-caption text-text-muted">{describe(link)}</span>
              </div>
              <div className="flex grow items-center justify-between gap-4 sm:grow-0">
                <AutoApproveSwitch link={link} onFailed={setFailed} />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRevoking(link);
                  }}
                >
                  {t("revoke")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <DialogPresence>
        {made !== null && (
          <FormDialog
            open
            onOpenChange={(open) => {
              if (!open) setMade(null);
            }}
            title={t("madeTitle", { name: made.name })}
            description={t("madeHint")}
            submitLabel={t("done")}
            onSubmit={() => {
              setMade(null);
              return Promise.resolve();
            }}
            validate={() => true}
          >
            <div className="flex flex-col items-center gap-3">
              <QrCode value={made.url} label={t("qr", { name: made.name })} />
              {/* One tap selects the whole address, for copying by hand where the clipboard isn't offered (plain HTTP). */}
              <code className="w-full rounded-lg bg-surface-muted px-3 py-2 text-caption break-all select-all">
                {made.url}
              </code>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void copyText(made.url).then(setCopied);
                }}
              >
                {copied ? t("copied") : t("copy")}
              </Button>
            </div>
          </FormDialog>
        )}
      </DialogPresence>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title={t("revokeTitle", { name: revoking?.name ?? "" })}
        description={t("revokeDescription")}
        confirmLabel={t("revoke")}
        onConfirm={async () => {
          if (revoking !== null) await revoke.mutateAsync({ id: revoking.id });
        }}
      />
    </section>
  );
}

/**
 * One link's switch for approving its photos as they arrive, saved as it changes. It shows the state being saved until
 * the list has it, and goes back if the server refuses.
 *
 * Side effects: `PATCH /upload-links/:id`.
 *
 * @param props - The link, and what to do on a failure.
 * @param props.link - The link.
 * @param props.onFailed - Told true when a change didn't go through, and false as another is sent.
 * @returns The switch and its words.
 */
function AutoApproveSwitch({
  link,
  onFailed,
}: {
  readonly link: UploadLink;
  readonly onFailed: (failed: boolean) => void;
}) {
  const t = useTranslations("app.photos.links");
  const id = useId();
  const update = useUpdateUploadLink(link.id);
  return (
    <span className="flex items-center gap-2 text-caption text-text-muted">
      <Switch
        id={id}
        aria-label={t("autoApproveFor", { name: link.name })}
        checked={update.isPending ? update.variables.autoApprove : link.autoApprove === true}
        onCheckedChange={(next) => {
          onFailed(false);
          update.mutate(
            { autoApprove: next },
            {
              onError: () => {
                onFailed(true);
              },
            },
          );
        }}
      />
      <label htmlFor={id}>{t("autoApproveShort")}</label>
    </span>
  );
}
