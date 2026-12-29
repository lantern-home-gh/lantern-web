// links.tsx: Settings → Linked households, for admins: invite another household or accept its invitation, and for each
// link what this household shares with it, what it shares here, its last contact, and Unlink.

// Online only: every write reaches the other household or waits on it. The code is shown once, as text and a QR code,
// and a pasted code says whose household it is before anything is sent (readLinkCode).
"use client";

import {
  ApiError,
  nowInstant,
  readLinkCode,
  type LinkView,
  type MeResponse,
  type Temporal,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { LinkCard } from "@/components/links/link-card";
import { QrCode } from "@/components/qr-code";
import { LIST_CARD, SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { useAlbums, useCalendars, useLinks } from "@/lib/queries";
import { appPath } from "../../router";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import {
  useAcceptInvitation,
  useCreateInvitation,
  useShareWithLink,
  useUnlink,
} from "./link-writes";
import { DemoOff } from "../demo-off";

/** The refusals an accepted code can meet, each with its own words; anything else is "failed". */
const ACCEPT_ERRORS = [
  "invalid_code",
  "link_invitation_invalid",
  "link_unreachable",
  "no_address",
  "keys_unreadable",
  "link_peer_paused",
] as const;

/**
 * The page.
 *
 * Side effects: Invite sends `POST /links/invitations`; Link sends `POST /links`; a switch sends `PUT` or `DELETE
 * /links/:id/calendars/:calendarId` or `/albums/:albumId`; Unlink, after a confirmation, `DELETE /links/:id`.
 *
 * @param props - The signed-in person.
 * @param props.me - The signed-in person; only an admin manages links.
 * @returns The page.
 */
export function LinksScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.links");
  const settings = useTranslations("app.settings");
  const locale = useLocale();
  const admin = me.member?.role === "admin";
  const links = useLinks(admin);
  const calendars = useCalendars();
  const albums = useAlbums();
  const invite = useCreateInvitation();
  const accept = useAcceptInvitation();
  const share = useShareWithLink();
  const unlink = useUnlink();
  const [invitation, setInvitation] = useState<{
    readonly code: string;
    readonly expiresAt: Temporal.Instant;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [unlinking, setUnlinking] = useState<LinkView | null>(null);

  if (!admin) {
    return (
      <section className="flex flex-col gap-4">
        <ScreenTitle
          title={t("title")}
          backTo={appPath("more", "settings")}
          backLabel={settings("back")}
        />
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      </section>
    );
  }

  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const ago = (instant: Temporal.Instant) => {
    const minutes = Math.round(instant.until(nowInstant()).total("minutes"));
    if (Math.abs(minutes) < 60) return relative.format(-minutes, "minute");
    if (Math.abs(minutes) < 60 * 24) return relative.format(-Math.round(minutes / 60), "hour");
    return relative.format(-Math.round(minutes / (60 * 24)), "day");
  };
  const preview = code.trim() === "" ? null : readLinkCode(code);
  const local = (calendars.data ?? []).filter((calendar) => calendar.kind === "local");
  const shareable = (albums.data ?? []).filter((album) => album.shareable === true);

  const makeInvitation = async () => {
    setFailed(null);
    try {
      setInvitation(await invite.mutateAsync({}));
      setCopied(false);
    } catch (error) {
      const problem = error instanceof ApiError ? error.problem.code : undefined;
      // keys_unreadable: this household's key waits for an admin after a restore (#1942).
      setFailed(
        problem === "no_address" || problem === "keys_unreadable"
          ? t(`errors.${problem}`)
          : t("errors.failed"),
      );
    }
  };

  const link = async () => {
    setAcceptError(null);
    try {
      await accept.mutateAsync({ code: code.trim() });
      setCode("");
    } catch (error) {
      const problem = error instanceof ApiError ? error.problem.code : undefined;
      const known = ACCEPT_ERRORS.find((each) => each === problem);
      setAcceptError(t(`errors.${known ?? "failed"}`));
    }
  };

  return (
    <section className="flex flex-col gap-6">
      <ScreenTitle
        title={t("title")}
        backTo={appPath("more", "settings")}
        backLabel={settings("back")}
      />
      <DemoOff />
      <p className="text-body text-text-muted">{t("intro")}</p>
      <SettingsSection title={t("invite.title")} description={t("invite.description")}>
        <div>
          <Button
            type="button"
            pending={invite.isPending}
            onClick={() => {
              void makeInvitation();
            }}
          >
            {invite.isPending ? t("invite.making") : t("invite.make")}
          </Button>
        </div>
        {failed !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {failed}
          </p>
        )}
      </SettingsSection>
      <SettingsSection title={t("accept.title")} description={t("accept.description")}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (preview !== null && !accept.isPending) void link();
          }}
        >
          <TextField
            label={t("accept.code")}
            placeholder="lantern-link:…"
            value={code}
            autoComplete="off"
            onChange={(event) => {
              setCode(event.target.value);
              setAcceptError(null);
            }}
          />
          {code.trim() !== "" && (
            <p className="text-body text-text-muted" aria-live="polite">
              {preview === null
                ? t("accept.notACode")
                : t("accept.whose", {
                    name: preview.n ?? t("accept.unnamed"),
                    address: preview.a,
                  })}
            </p>
          )}
          <div>
            <Button type="submit" pending={accept.isPending} disabled={preview === null}>
              {accept.isPending
                ? t("accept.linking")
                : t("accept.link", { name: preview?.n ?? t("accept.unnamed") })}
            </Button>
          </div>
          {acceptError !== null && (
            <p role="alert" className="text-body text-member-coral-ink">
              {acceptError}
            </p>
          )}
        </form>
      </SettingsSection>
      <SettingsSection title={t("links")}>
        {links.data?.length === 0 && <p className="text-body text-text-muted">{t("empty")}</p>}
        {(links.data?.length ?? 0) > 0 && (
          <ul className={LIST_CARD} aria-label={t("links")}>
            {(links.data ?? []).map((each) => (
              <LinkCard
                key={each.id}
                link={each}
                calendars={local}
                albums={shareable}
                contact={each.lastContactAt === null ? null : ago(each.lastContactAt)}
                busy={share.isPending}
                onShare={(kind, id, shared) => {
                  share.mutate({ linkId: each.id, kind, id, shared });
                }}
                onUnlink={() => {
                  setUnlinking(each);
                }}
              />
            ))}
          </ul>
        )}
        {share.isError && (
          <p role="alert" className="text-body text-member-coral-ink">
            {/* keys_unreadable: unsharing waits for an admin after a restore (#1947). */}
            {share.error instanceof ApiError && share.error.problem.code === "keys_unreadable"
              ? t("errors.keys_unreadable")
              : t("errors.share")}
          </p>
        )}
      </SettingsSection>
      <DialogPresence>
        {invitation !== null && (
          <FormDialog
            open
            onOpenChange={(open) => {
              if (!open) setInvitation(null);
            }}
            title={t("invite.madeTitle")}
            description={t("invite.madeHint", {
              time: new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(
                invitation.expiresAt.epochMilliseconds,
              ),
            })}
            submitLabel={t("invite.done")}
            onSubmit={() => {
              setInvitation(null);
              return Promise.resolve();
            }}
            validate={() => true}
          >
            <div className="flex flex-col items-center gap-3">
              <QrCode value={invitation.code} label={t("invite.qr")} />
              {/* One tap selects the whole code, for copying by hand where the clipboard isn't offered (plain HTTP). */}
              <code className="w-full rounded-lg bg-surface-muted px-3 py-2 text-caption break-all select-all">
                {invitation.code}
              </code>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void copyText(invitation.code).then(setCopied);
                }}
              >
                {copied ? t("invite.copied") : t("invite.copy")}
              </Button>
            </div>
          </FormDialog>
        )}
      </DialogPresence>
      <ConfirmDialog
        open={unlinking !== null}
        onOpenChange={(open) => {
          if (!open) setUnlinking(null);
        }}
        title={t("unlinkTitle", { name: unlinking?.peerName ?? "" })}
        description={t(
          // A link waiting to be linked again can't tell the other household (#1942), which keeps what was shared.
          unlinking?.relinkNeeded === true ? "unlinkRelinkDescription" : "unlinkDescription",
          { name: unlinking?.peerName ?? "" },
        )}
        confirmLabel={t("card.unlink")}
        onConfirm={async () => {
          if (unlinking !== null) await unlink.mutateAsync({ id: unlinking.id });
        }}
      />
    </section>
  );
}
