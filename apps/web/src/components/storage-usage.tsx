// storage-usage.tsx: how much disk Lantern uses, as Settings → Storage shows it (the disk's fill, the photos by source,
// and the backups), and the warning admins see in the top bar once the disk is past the household's threshold.
"use client";

import type { StorageUsage } from "@app/shared";
import { TriangleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { LIST_CARD } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";

export interface StorageUsageViewProps {
  readonly usage: StorageUsage;
}

/** The usage: the warning when there is one, the disk as a bar, then a row per photo source and one for backups. */
export function StorageUsageView({ usage }: StorageUsageViewProps) {
  const t = useTranslations("app.storage");
  const locale = useLocale();
  const { disk } = usage;
  // A row's size; none for a row with nothing in it, which says "None yet" instead.
  const row = (key: string, title: string, description: string, bytes: number | null) => (
    <Item key={key} className="rounded-none" render={<li />}>
      <ItemContent>
        <ItemTitle className="text-sm">{title}</ItemTitle>
        <ItemDescription>{description}</ItemDescription>
      </ItemContent>
      {bytes !== null && (
        <ItemActions className="text-caption text-text-muted">
          {formatBytes(bytes, locale)}
        </ItemActions>
      )}
    </Item>
  );
  return (
    <div className="flex flex-col gap-4">
      {usage.warning && disk !== null && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-card border border-destructive/40 bg-destructive/10 p-3 text-body"
        >
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          {t("warning", { percent: disk.usedPercent })}
        </p>
      )}
      {disk === null ? (
        <p className="text-body text-text-muted">{t("diskUnknown")}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap justify-between gap-x-4 text-body">
            <span>{t("diskUsed", { percent: disk.usedPercent })}</span>
            <span className="text-text-muted">
              {t("diskFree", {
                free: formatBytes(disk.freeBytes, locale),
                total: formatBytes(disk.totalBytes, locale),
              })}
            </span>
          </div>
          {/* The words above say the same, so the bar is for the eye only. */}
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-muted">
            <div
              className={cn("h-full rounded-full", usage.warning ? "bg-destructive" : "bg-brand")}
              style={{ width: `${String(disk.usedPercent)}%` }}
            />
          </div>
        </div>
      )}
      <ul aria-label={t("title")} className={LIST_CARD}>
        {usage.photos.length === 0
          ? row("photos", t("photos"), t("noPhotos"), null)
          : usage.photos.map((group) =>
              row(
                group.source,
                t(`sources.${group.source}`),
                t("photoCount", { count: group.count }),
                group.bytes,
              ),
            )}
        {row(
          "backups",
          t("backups"),
          t("backupCount", { count: usage.backups.count }),
          usage.backups.count === 0 ? null : usage.backups.bytes,
        )}
      </ul>
    </div>
  );
}

export interface StorageNoticeProps {
  /** Such as "Disk 93% full". */
  readonly text: string;
  /** Opens Settings → Storage. */
  readonly onOpen: () => void;
}

/** The top bar's warning: a small outline button with a warning sign, opening Settings → Storage. */
export function StorageNotice({ text, onOpen }: StorageNoticeProps) {
  return (
    <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onOpen}>
      <TriangleAlertIcon aria-hidden className="text-destructive" />
      {text}
    </Button>
  );
}
