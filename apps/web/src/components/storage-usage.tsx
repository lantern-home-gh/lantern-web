// storage-usage.tsx: how full Lantern's storage is, as Settings → Storage shows it (uploaded photos against their limit,
// the disk with what's on it, and the move to a storage bucket), and the top bar's warning past the household's threshold.
"use client";

import type { StorageLimit, StorageUsage } from "@app/shared";
import { TriangleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LIST_CARD, SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";

/** What counts toward a limit, in the order it's listed: first what an adult can make room with at once. */
const UPLOAD_KINDS = ["waiting", "family", "recipes", "avatars"] as const;

/** What can stop the move to the storage bucket, each with its own words. */
const BUCKET_ERRORS = [
  "s3_unreachable",
  "s3_unauthorized",
  "s3_no_bucket",
  "s3_wrong_region",
  "s3_bad_response",
  "bucket_other_household",
  "bucket_marker_unreadable",
  "bucket_photos_elsewhere",
  "file_missing",
] as const;

export interface StorageUsageViewProps {
  readonly usage: StorageUsage;
  /** What says the household's plan has no photo library; left out where it has one. */
  readonly libraryOff?: ReactNode;
}

/**
 * The usage: the limit on uploaded photos where there is one, then the disk where it's the household's own. A hosted
 * household has only the limit, and most self-hosted installs only the disk. Last, where a storage bucket is set, how the
 * photos' move there stands.
 *
 * @param props - The usage, and the plan's notice.
 * @param props.usage - What the server answered.
 * @param props.libraryOff - The plan's notice where it has no photo library: the ways to make room there are then left
 *   out, and the notice shows if family photos still count.
 */
export function StorageUsageView({ usage, libraryOff }: StorageUsageViewProps) {
  const { limit } = usage;
  return (
    <div className="flex flex-col gap-4">
      {limit !== undefined && <LimitUsage limit={limit} libraryOff={libraryOff} />}
      {/* Beside a limit, no disk means a hosted server's, which isn't the household's to see. */}
      {(limit === undefined || usage.disk !== null) && <DiskUsage usage={usage} />}
      {usage.bucket !== undefined && <BucketMove bucket={usage.bucket} />}
    </div>
  );
}

/** The limit: how full it is, what counts and how much of each, and how to make room. */
function LimitUsage({
  limit,
  libraryOff,
}: {
  readonly limit: StorageLimit;
  readonly libraryOff: ReactNode;
}) {
  const t = useTranslations("app.storage");
  const locale = useLocale();
  const { uploads } = limit;
  const kinds = UPLOAD_KINDS.filter((kind) => uploads[kind].count > 0);
  const hasLibrary = libraryOff === undefined;
  // After a move to the free plan, family photos still count, where nobody can hide or decline them.
  const outOfReach = !hasLibrary && uploads.family.count + uploads.waiting.count > 0;
  return (
    <>
      {limit.warning && (
        <StorageAlert>{t("limitWarning", { percent: limit.usedPercent })}</StorageAlert>
      )}
      <FillBar
        used={t("limitUsed", { percent: limit.usedPercent })}
        left={t("limitLeft", {
          left: formatBytes(limit.totalBytes - limit.usedBytes, locale),
          total: formatBytes(limit.totalBytes, locale),
        })}
        percent={limit.usedPercent}
        warning={limit.warning}
      />
      <p className="text-body text-text-muted">{t("limitCounts")}</p>
      <ul aria-label={t("uploads")} className={LIST_CARD}>
        {kinds.length === 0 ? (
          <UsageRow title={t("uploads")} description={t("noPhotos")} bytes={null} />
        ) : (
          kinds.map((kind) => (
            <UsageRow
              key={kind}
              title={t(`uploadKinds.${kind}`)}
              description={t("photoCount", { count: uploads[kind].count })}
              bytes={uploads[kind].bytes}
            />
          ))
        )}
      </ul>
      <SettingsSection title={t("room")}>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-body">
          {hasLibrary && (
            <>
              <li>{t("roomDecline")}</li>
              <li>{t("roomHide")}</li>
            </>
          )}
          <li>{t("roomReplaced")}</li>
          {outOfReach && <li>{t("roomFamily")}</li>}
        </ul>
      </SettingsSection>
      {outOfReach && libraryOff}
    </>
  );
}

/** The disk: how full it is, then a row per photo source and one for backups. */
function DiskUsage({ usage }: { readonly usage: StorageUsage }) {
  const t = useTranslations("app.storage");
  const locale = useLocale();
  const { disk } = usage;
  return (
    <>
      <p className="text-body text-text-muted">{t("intro")}</p>
      {usage.warning && disk !== null && (
        <StorageAlert>{t("warning", { percent: disk.usedPercent })}</StorageAlert>
      )}
      {disk === null ? (
        <p className="text-body text-text-muted">{t("diskUnknown")}</p>
      ) : (
        <FillBar
          used={t("diskUsed", { percent: disk.usedPercent })}
          left={t("diskFree", {
            free: formatBytes(disk.freeBytes, locale),
            total: formatBytes(disk.totalBytes, locale),
          })}
          percent={disk.usedPercent}
          warning={usage.warning}
        />
      )}
      <ul aria-label={t("title")} className={LIST_CARD}>
        {usage.photos.length === 0 ? (
          <UsageRow title={t("photos")} description={t("noPhotos")} bytes={null} />
        ) : (
          usage.photos.map((group) => (
            <UsageRow
              key={group.source}
              title={t(`sources.${group.source}`)}
              description={t("photoCount", { count: group.count })}
              bytes={group.bytes}
            />
          ))
        )}
        <UsageRow
          title={t("backups")}
          description={t("backupCount", { count: usage.backups.count })}
          bytes={usage.backups.count === 0 ? null : usage.backups.bytes}
        />
      </ul>
    </>
  );
}

/** How many uploaded photos still wait to move to the storage bucket, and what keeps them, if anything does. */
function BucketMove({ bucket }: { readonly bucket: NonNullable<StorageUsage["bucket"]> }) {
  const t = useTranslations("app.storage");
  // A newer server's code has no words here.
  const reason = BUCKET_ERRORS.find((code) => code === bucket.error) ?? "move_failed";
  return (
    <SettingsSection title={t("bucket")} description={t("bucketIntro")}>
      <p className="text-body">{t("bucketWaiting", { count: bucket.waiting })}</p>
      {bucket.error !== null && (
        <StorageAlert>{`${t(`bucketErrors.${reason}`)} ${t("bucketRetry")}`}</StorageAlert>
      )}
    </SettingsSection>
  );
}

/** What one kind of file takes; no size for a row with nothing in it, which says "None yet" instead. */
function UsageRow({
  title,
  description,
  bytes,
}: {
  readonly title: string;
  readonly description: string;
  readonly bytes: number | null;
}) {
  const locale = useLocale();
  return (
    <Item className="rounded-none" render={<li />}>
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
}

/** The share used and what's left in words, over a bar that's red past the threshold. */
function FillBar({
  used,
  left,
  percent,
  warning,
}: {
  readonly used: string;
  readonly left: string;
  readonly percent: number;
  readonly warning: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap justify-between gap-x-4 text-body">
        <span>{used}</span>
        <span className="text-text-muted">{left}</span>
      </div>
      {/* The words above say the same, so the bar is for the eye only. */}
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-muted">
        <div
          className={cn("h-full rounded-full", warning ? "bg-destructive" : "bg-brand")}
          style={{ width: `${String(percent)}%` }}
        />
      </div>
    </div>
  );
}

/** What being this full means, or why photos can't move, in a red box. */
function StorageAlert({ children }: { readonly children: ReactNode }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-card border border-destructive/40 bg-destructive/10 p-3 text-body"
    >
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
      {children}
    </p>
  );
}

export interface StorageNoticeProps {
  /** Such as "Disk 93% full", or "Photo storage 93% full" for the limit. */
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
