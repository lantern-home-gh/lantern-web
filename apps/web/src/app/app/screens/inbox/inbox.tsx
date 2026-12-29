// inbox.tsx: Settings → Inbox: the household's mailbox (its server, login, and allowed senders, tested and saved, and
// Disconnect), and the processing log of the messages the watcher read. Admins only.
"use client";

import {
  ApiError,
  INBOX_SECURITIES,
  type InboxAction,
  type InboxConnectionView,
  type InboxMessage,
  type InboxSecurity,
  type MeResponse,
  type Temporal,
} from "@app/shared";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { SelectField } from "@/components/select-field";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useInboxConnection, useInboxMessages } from "@/lib/queries";
import { appPath } from "../../router";
import { ConfirmDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import { useConnectInbox, useDisconnectInbox } from "./inbox-writes";
import { DemoOff } from "../demo-off";

/** Each security's usual port: picking another security moves the port with it while it was the usual one. */
const PORTS: Readonly<Record<InboxSecurity, number>> = { tls: 993, starttls: 143, none: 143 };

/** The failures a save can show in words, by the problem's code; anything else is `failed`. */
const KNOWN_FAILURES = [
  "inbox_unreachable",
  "inbox_tls_failed",
  "inbox_unauthorized",
  "inbox_no_folder",
  "inbox_bad_response",
  "password_required",
  "validation",
] as const;

type Failure = (typeof KNOWN_FAILURES)[number] | "failed";

/**
 * Why a write failed, in the words the screen has for it.
 *
 * @param error - What the write threw.
 * @returns The failure.
 */
function failureOf(error: unknown): Failure {
  const code = error instanceof ApiError ? error.problem.code : undefined;
  return KNOWN_FAILURES.find((known) => known === code) ?? "failed";
}

/** The form as edited: the port as typed, and the senders one to a line. */
interface Draft {
  readonly host: string;
  readonly port: string;
  readonly security: InboxSecurity;
  readonly username: string;
  readonly folder: string;
  readonly senders: string;
}

/**
 * The form for a connection, or an empty one for TLS on its usual port.
 *
 * @param connection - The stored mailbox, or null.
 * @returns The draft.
 */
function draftOf(connection: InboxConnectionView | null): Draft {
  if (connection === null) {
    return { host: "", port: "993", security: "tls", username: "", folder: "INBOX", senders: "" };
  }
  return {
    host: connection.host,
    port: String(connection.port),
    security: connection.security,
    username: connection.username,
    folder: connection.folder,
    senders: connection.extraSenders.join("\n"),
  };
}

/**
 * The Inbox screen (EML-1, EML-4).
 *
 * @param props - The signed-in person.
 * @param props.me - The signed-in person; only an admin sees the mailbox and the log.
 */
export function InboxScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.inbox");
  const settings = useTranslations("app.settings");
  const isAdmin = me.member?.role === "admin";
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle
        title={t("title")}
        backTo={appPath("more", "settings")}
        backLabel={settings("back")}
      />
      <DemoOff />
      {!isAdmin ? (
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      ) : (
        <>
          <p className="text-body text-text-muted">{t("intro")}</p>
          <MailboxSection />
          <MessageLog />
        </>
      )}
    </section>
  );
}

/**
 * An instant as the household's clock shows it, with the date.
 *
 * @returns The formatter.
 */
function useWhen(): (instant: Temporal.Instant) => string {
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  return (instant) =>
    instant.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", timeZone });
}

// The mailbox: its state, the form, and Disconnect. The password is a field never filled from the server, which never
// sends it back; left blank, a save keeps the stored one while the server, port, security, and login stay the same.
function MailboxSection() {
  const t = useTranslations("app.inbox");
  const when = useWhen();
  const connection = useInboxConnection(true);
  const current = connection.data ?? null;
  const connect = useConnectInbox();
  const disconnect = useDisconnectInbox();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [confirming, setConfirming] = useState(false);
  const sendersId = useId();
  const shown = draft ?? draftOf(current);
  const edit = (patch: Partial<Draft>) => {
    setDraft({ ...shown, ...patch });
  };

  async function save() {
    setFailure(null);
    try {
      await connect.mutateAsync({
        host: shown.host.trim(),
        port: Number(shown.port),
        security: shown.security,
        username: shown.username.trim(),
        folder: shown.folder.trim() === "" ? "INBOX" : shown.folder.trim(),
        extraSenders: shown.senders
          .split(/[\s,;]+/)
          .map((sender) => sender.trim())
          .filter((sender) => sender !== ""),
        ...(password === "" ? {} : { password }),
      });
      setDraft(null);
      setPassword("");
    } catch (error) {
      setFailure(failureOf(error));
    }
  }

  const state =
    current === null
      ? null
      : current.errorCode !== null
        ? t(`errors.${current.errorCode}`)
        : current.lastCheckedAt === null
          ? t("notChecked")
          : t("checked", { when: when(current.lastCheckedAt) });

  return (
    <SettingsSection title={t("mailbox")} description={t("mailboxDescription")}>
      {current !== null && state !== null && (
        <p
          role="status"
          className={
            current.errorCode === null
              ? "text-body text-text-muted"
              : "text-body text-member-coral-ink"
          }
        >
          {state}
        </p>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label={t("host")}
          description={t("hostHint")}
          value={shown.host}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            edit({ host: event.target.value });
          }}
        />
        <SelectField
          label={t("security")}
          description={shown.security === "none" ? t("noneWarning") : undefined}
          value={shown.security}
          options={INBOX_SECURITIES.map((security) => ({
            value: security,
            label: t(`securities.${security}`),
          }))}
          onValueChange={(security) => {
            const usual = Number(shown.port) === PORTS[shown.security];
            edit({ security, ...(usual ? { port: String(PORTS[security]) } : {}) });
          }}
        />
        <TextField
          label={t("port")}
          value={shown.port}
          inputMode="numeric"
          autoComplete="off"
          onChange={(event) => {
            edit({ port: event.target.value.replace(/\D/g, "") });
          }}
        />
        <TextField
          label={t("username")}
          description={t("usernameHint")}
          value={shown.username}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            edit({ username: event.target.value });
          }}
        />
        <TextField
          label={t("password")}
          description={current === null ? t("passwordHint") : t("passwordKeep")}
          type="password"
          value={password}
          autoComplete="new-password"
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        <TextField
          label={t("folder")}
          description={t("folderHint")}
          value={shown.folder}
          autoComplete="off"
          onChange={(event) => {
            edit({ folder: event.target.value });
          }}
        />
        <Field>
          <FieldLabel htmlFor={sendersId}>{t("senders")}</FieldLabel>
          <Textarea
            id={sendersId}
            value={shown.senders}
            rows={3}
            spellCheck={false}
            aria-describedby={`${sendersId}-description`}
            onChange={(event) => {
              edit({ senders: event.target.value });
            }}
          />
          <FieldDescription id={`${sendersId}-description`}>{t("sendersHint")}</FieldDescription>
        </Field>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            type="submit"
            pending={connect.isPending}
            disabled={shown.host.trim() === "" || shown.username.trim() === ""}
          >
            {connect.isPending ? t("saving") : t("save")}
          </Button>
          {current !== null && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t("disconnect")}
            </Button>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("confirmTitle")}
        description={t("confirmDescription")}
        confirmLabel={t("disconnect")}
        onConfirm={async () => {
          await disconnect.mutateAsync({});
          setDraft(null);
          setPassword("");
        }}
      />
    </SettingsSection>
  );
}

// The processing log (EML-4): each message, newest first, with its sender, when it came, what became of it, and the
// events its invites named; the next 50 on request.
function MessageLog() {
  const t = useTranslations("app.inbox.log");
  const when = useWhen();
  const messages = useInboxMessages(true);
  const rows = messages.data?.pages.flatMap((page) => page.messages) ?? [];

  const actionText = (action: InboxAction): string => {
    if (action.kind === "invite") {
      return t(`invite.${action.outcome}`, {
        title: action.title === "" ? t("untitled") : action.title,
      });
    }
    if (action.kind === "calendar") return t("calendar", { method: action.method });
    if (action.kind === "ai_import") return t("aiImport");
    return action.message;
  };

  return (
    <SettingsSection title={t("title")} description={t("description")}>
      {messages.isError && (
        <p role="alert" className="text-body text-text-muted">
          {t("unavailable")}
        </p>
      )}
      {messages.data !== undefined && rows.length === 0 && (
        <p className="text-body text-text-muted">{t("empty")}</p>
      )}
      {rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((message: InboxMessage) => (
            <li key={message.id} className="flex flex-col gap-0.5 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-body font-semibold">
                  {message.subject === "" ? t("noSubject") : message.subject}
                </span>
                <span
                  className={
                    message.status === "failed"
                      ? "text-caption text-member-coral-ink"
                      : "text-caption text-text-muted"
                  }
                >
                  {t(`status.${message.status}`)}
                </span>
              </div>
              <span className="text-caption text-text-muted">
                {t("fromAt", {
                  from: message.from === "" ? t("noSender") : message.from,
                  when: when(message.receivedAt),
                })}
              </span>
              {[...new Set(message.actions.map(actionText))].map((text) => (
                <span key={text} className="text-caption">
                  {text}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
      {messages.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          pending={messages.isFetchingNextPage}
          onClick={() => {
            void messages.fetchNextPage();
          }}
        >
          {t("more")}
        </Button>
      )}
    </SettingsSection>
  );
}
