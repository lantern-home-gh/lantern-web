// update-check.tsx: the update check on screen: the admins' notice in the top bar while a newer release is out, and the
// check's section in Settings → Integrations. Both read GET /updates, which the worker's check fills.

"use client";

import type { Temporal, UpdateStatus } from "@app/shared";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { ReleaseNotice, ReleaseSheet } from "@/components/release-notice";
import { SettingsSection } from "@/components/settings-section";
import { hiddenRelease, hideRelease, subscribeHiddenRelease } from "@/lib/hidden-release";
import { useUpdateStatus } from "@/lib/queries";

/** The command an admin runs on the server once the new version is set (OPS-4; docs/guide/install.md). */
const UPDATE_COMMAND = "docker compose pull && docker compose up -d";

/**
 * The top bar's notice and its sheet: admins only, while a newer release is out and this browser hasn't hidden it.
 *
 * @param props - Who is signed in.
 * @param props.isAdmin - Whether they are an admin; no one else may read the update check.
 */
export function ReleaseAvailable({ isAdmin }: { readonly isAdmin: boolean }) {
  const t = useTranslations("app.release");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const status = useUpdateStatus(isAdmin);
  const hidden = useSyncExternalStore(subscribeHiddenRelease, hiddenRelease, () => null);
  const [open, setOpen] = useState(false);
  const latest = status.data?.status === "available" ? status.data.latest : null;
  if (status.data === undefined || latest === null || latest.version === hidden) return null;
  const { current } = status.data;
  return (
    <>
      <ReleaseNotice
        text={t("notice", { version: latest.version })}
        onOpen={() => {
          setOpen(true);
        }}
      />
      <ReleaseSheet
        open={open}
        onOpenChange={setOpen}
        title={t("title", { version: latest.version })}
        description={
          latest.publishedAt === null
            ? t("running", { current })
            : t("runningSince", {
                current,
                date: latest.publishedAt.toLocaleString(locale, { dateStyle: "medium", timeZone }),
              })
        }
        notesTitle={t("notes")}
        notes={latest.notes.trim() === "" ? t("noNotes") : latest.notes}
        page={latest.url === "" ? null : { label: t("page"), url: latest.url }}
        howTitle={t("how")}
        howText={t("howText", { version: latest.version })}
        command={UPDATE_COMMAND}
        hideLabel={t("hide")}
        onHide={() => {
          hideRelease(latest.version);
          setOpen(false);
        }}
        closeLabel={t("close")}
      />
    </>
  );
}

/**
 * Settings → Integrations' section: where the check stands, and the running version. Admins only, as the page is.
 *
 * @param props - How the page words times.
 * @param props.ago - Words an instant as how long ago it was, as the rest of the page does.
 */
export function UpdateCheckSection({
  ago,
}: {
  readonly ago: (instant: Temporal.Instant) => string;
}) {
  const t = useTranslations("app.integrations.updates");
  const status = useUpdateStatus(true);
  return (
    <SettingsSection title={t("title")} description={t("description")}>
      {status.data !== undefined && (
        <>
          <p className="text-body">{statusText(status.data, t, ago)}</p>
          {status.data.status === "available" &&
            status.data.latest !== null &&
            status.data.latest.url !== "" && (
              <a
                href={status.data.latest.url}
                target="_blank"
                rel="noopener noreferrer"
                className="self-start text-body font-semibold text-primary underline-offset-4 hover:underline"
              >
                {t("page", { version: status.data.latest.version })}
              </a>
            )}
          <p className="text-caption text-text-muted">
            {t("running", { version: status.data.current })}
          </p>
        </>
      )}
    </SettingsSection>
  );
}

// Where the check stands, in words.
function statusText(
  status: UpdateStatus,
  t: ReturnType<typeof useTranslations<"app.integrations.updates">>,
  ago: (instant: Temporal.Instant) => string,
): string {
  const checked = status.checkedAt === null ? null : ago(status.checkedAt);
  switch (status.status) {
    case "off":
      return t("off");
    case "unchecked":
      return t("unchecked");
    case "available":
      return t("available", { version: status.latest?.version ?? "", when: checked ?? "" });
    case "unavailable":
      return t(`errors.${status.errorCode ?? "update_unreachable"}`);
    case "current":
      if (checked === null) return t("unchecked");
      return status.latest === null
        ? t("noRelease", { when: checked })
        : t("current", { when: checked });
  }
}
