// backups.tsx: Settings → Backups: the database backups in the data directory, newest first, and "Back up now", which
// asks the worker for one. Restoring is the operator's (docs/guide/restore.md). Admins only.
"use client";

import {
  apiFetch,
  backupQueuedSchema,
  backupsResponseSchema,
  nowInstant,
  type MeResponse,
} from "@app/shared";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useState } from "react";
import { LIST_CARD } from "@/components/settings-section";
import { Button, buttonVariants } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { useApiMutation } from "@/lib/api-mutation";
import { queryKeys } from "@/lib/query-keys";
import { appPath } from "../../router";
import { ScreenTitle } from "../screen-title";
import { DemoOff } from "../demo-off";

/** How long the list keeps refreshing after "Back up now", while the worker writes the dump. */
const WATCH_MS = 2 * 60_000;

/** The Backups screen. */
export function BackupsScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.backups");
  const settings = useTranslations("app.settings");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const isAdmin = me.member?.role === "admin";
  const [watchingSince, setWatchingSince] = useState<number | null>(null);
  const backups = useQuery({
    queryKey: queryKeys.backups,
    queryFn: ({ signal }) => apiFetch(backupsResponseSchema, "/backups", { signal }),
    enabled: isAdmin,
    // After "Back up now", look again every few seconds until the new dump shows up, for a couple of minutes.
    refetchInterval: (query) =>
      watchingSince !== null && query.state.dataUpdatedAt - watchingSince < WATCH_MS ? 5000 : false,
  });
  const backUp = useApiMutation(
    (_input: Record<string, never>, headers) =>
      apiFetch(backupQueuedSchema, "/backups", { method: "POST", headers }),
    [],
  );
  const sizeFormat = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  });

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
          <div className="flex flex-col gap-2">
            <Button
              className="self-start"
              disabled={backUp.isPending}
              onClick={() => {
                // Watched from the press, not from the list's last fetch: that could be minutes old, which ended the
                // watch after one refetch, before the worker had written the dump (#1374).
                const pressedAt = nowInstant().epochMilliseconds;
                backUp.mutate(
                  {},
                  {
                    onSuccess: () => {
                      setWatchingSince(pressedAt);
                    },
                  },
                );
              }}
            >
              {t("now")}
            </Button>
            <p role="status" className="text-caption text-text-muted">
              {backUp.isError ? t("failed") : backUp.isSuccess ? t("queued") : ""}
            </p>
          </div>
          {backups.data?.length === 0 && <p className="text-body text-text-muted">{t("empty")}</p>}
          <ul aria-label={t("title")} className={LIST_CARD}>
            {(backups.data ?? []).map((backup) => (
              <Item key={backup.name} className="rounded-none" render={<li />}>
                <ItemContent>
                  <ItemTitle className="text-sm">
                    {backup.createdAt.toLocaleString(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone,
                    })}
                  </ItemTitle>
                  <ItemDescription>{t(`kinds.${backup.kind}`)}</ItemDescription>
                </ItemContent>
                <ItemActions className="text-caption text-text-muted">
                  {sizeFormat.format(backup.bytes / 1_000_000)}
                  {/* A copy to keep, or to move the household to an install of its own (HOST-2). */}
                  <a
                    href={`/api/v1/backups/${encodeURIComponent(backup.name)}`}
                    download={backup.name}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                    aria-label={t("downloadLabel", {
                      when: backup.createdAt.toLocaleString(locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone,
                      }),
                    })}
                  >
                    {t("download")}
                  </a>
                </ItemActions>
              </Item>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
