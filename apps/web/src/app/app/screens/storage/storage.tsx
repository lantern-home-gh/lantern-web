// storage.tsx: Settings → Storage: how full the disk is, or the limit on uploaded photos, with what takes the room, and
// the threshold past which admins see a warning, which the top bar shows too. Admins only.
"use client";

import { STORAGE_WARNING_CHOICES, type Household, type MeResponse } from "@app/shared";
import { useTranslations } from "next-intl";
import { SelectField } from "@/components/select-field";
import { SettingsSection } from "@/components/settings-section";
import { StorageNotice, StorageUsageView } from "@/components/storage-usage";
import { usePlanOffers } from "@/lib/plan";
import { useHousehold, useStorageUsage } from "@/lib/queries";
import { useUpdateHousehold } from "@/lib/household-writes";
import { appPath, navigate } from "../../router";
import { ScreenTitle } from "../screen-title";
import { DemoOff } from "../demo-off";
import { PlanOff } from "../plan-off";

/**
 * The Storage screen.
 *
 * @param props - The signed-in person.
 * @param props.me - The signed-in person; only an admin sees the usage.
 */
export function StorageScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.storage");
  const settings = useTranslations("app.settings");
  const isAdmin = me.member?.role === "admin";
  const usage = useStorageUsage(isAdmin, 0);
  const household = useHousehold();
  const hasLibrary = usePlanOffers("photos");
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
          {usage.isError && (
            <p role="alert" className="text-body text-text-muted">
              {t("unavailable")}
            </p>
          )}
          {usage.data !== undefined && (
            <StorageUsageView
              usage={usage.data}
              libraryOff={hasLibrary ? undefined : <PlanOff feature="photos" />}
            />
          )}
          {household.data !== undefined && <WarningThreshold household={household.data} />}
        </>
      )}
    </section>
  );
}

/**
 * The storage warning in the top bar (PHO-6), opening Settings → Storage: admins only, while the data disk or the limit on
 * uploaded photos is past the household's threshold. The disk goes first, since a full one stops everything.
 *
 * @param props - Who is signed in.
 * @param props.isAdmin - Whether they are an admin; no one else may read the usage.
 */
export function StorageWarning({ isAdmin }: { readonly isAdmin: boolean }) {
  const t = useTranslations("app.storage");
  const { data } = useStorageUsage(isAdmin);
  let text: string;
  if (data?.warning === true && data.disk !== null) {
    text = t("notice", { percent: data.disk.usedPercent });
  } else if (data?.limit?.warning === true) {
    text = t("limitNotice", { percent: data.limit.usedPercent });
  } else {
    return null;
  }
  return (
    <StorageNotice
      text={text}
      onOpen={() => {
        navigate(appPath("more", "settings", "storage"));
      }}
    />
  );
}

/**
 * The threshold, saved as soon as it is picked. It is a household setting, and `PUT /settings` takes the whole
 * household, so the rest goes back as it was read.
 */
function WarningThreshold({ household }: { readonly household: Household }) {
  const t = useTranslations("app.storage");
  const update = useUpdateHousehold();
  const current = household.settings.storageWarningPercent;
  // While the save is under way, the choice just made; a stored value Settings doesn't offer stays in the list.
  const shown = update.isPending
    ? (update.variables.settings.storageWarningPercent ?? current)
    : current;
  const choices = [...new Set([...STORAGE_WARNING_CHOICES, current])].sort((a, b) => a - b);
  return (
    <SettingsSection title={t("threshold")} description={t("thresholdDescription")}>
      <SelectField
        label={t("thresholdLabel")}
        value={String(shown)}
        disabled={update.isPending}
        options={choices.map((percent) => ({
          value: String(percent),
          label: t("thresholdChoice", { percent }),
        }))}
        onValueChange={(value) => {
          update.mutate({
            ...household,
            settings: { ...household.settings, storageWarningPercent: Number(value) },
          });
        }}
      />
      <p role="status" className="text-caption text-text-muted">
        {update.isError ? t("thresholdFailed") : ""}
      </p>
    </SettingsSection>
  );
}
