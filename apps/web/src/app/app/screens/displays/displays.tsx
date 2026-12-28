// displays.tsx: Displays, a section of its own in the sidebar.

// A call to add a display or kiosk while there is none, then the paired displays with when they were last seen, pairing
// by the code a display shows, renaming, revoking, and each display's settings in a view under it. Admins only.
"use client";

import { nowInstant, apiFetch, deviceSchema, type Device, type MeResponse } from "@app/shared";
import { MonitorIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import * as z from "zod";
import { TextField } from "@/components/text-field";
import { LIST_CARD } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { useApiMutation } from "@/lib/api-mutation";
import { useDevices, useHousehold, useMembers } from "@/lib/queries";
import { PlanNotice } from "@/components/plan-notice";
import { reportEvent } from "@/lib/reports";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import { ScreenTitle } from "../screen-title";
import { appPath, navigate } from "../../router";
import { DeviceForm } from "./device-form";

/** The Displays screen, at `/app/displays` (and its old place, `/app/more/settings/displays`). */
export function DisplaysScreen({
  me,
  selected,
}: {
  readonly me: MeResponse;
  /** The segment after `displays`: nothing for the list, or a display's id for its settings. */
  readonly selected?: string;
}) {
  const t = useTranslations("app.displays");
  const settings = useTranslations("app.settings");
  const locale = useLocale();
  const devices = useDevices();
  const members = useMembers(true);
  const plan = useTranslations("app.plan");
  const household = useHousehold().data;
  const upgradeUrl = household?.upgradeUrl ?? null;
  // On the free plan, a display already paired is all it keeps working (HOST-1).
  const atLimit =
    household?.plan === "free" && (devices.data ?? []).some((device) => device.revokedAt === null);
  const [pairing, setPairing] = useState(false);
  const [renaming, setRenaming] = useState<Device | null>(null);
  const [revoking, setRevoking] = useState<Device | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<{ code?: boolean; name?: boolean }>({});
  const pair = useApiMutation(
    ({ code: pairingCode, name: displayName }: { code: string; name: string }, headers) =>
      apiFetch(deviceSchema, `/devices/pairing-codes/${pairingCode}/approve`, {
        method: "POST",
        body: { name: displayName },
        headers,
      }).then((device) => {
        reportEvent({ name: "display.paired", fields: {} });
        return device;
      }),
    ["device"],
  );
  const rename = useApiMutation(
    ({ id, name: displayName }: { id: string; name: string }, headers) =>
      apiFetch(deviceSchema, `/devices/${id}`, {
        method: "PATCH",
        body: { name: displayName },
        headers,
      }),
    ["device"],
  );
  const revoke = useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/devices/${id}`, { method: "DELETE", headers }),
    ["device"],
  );
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const lastSeen = (device: Device) => {
    if (device.revokedAt !== null) return t("revokedAt");
    if (device.lastSeenAt === null) return t("never");
    const minutes = Math.round(device.lastSeenAt.until(nowInstant()).total("minutes"));
    const when =
      minutes < 60
        ? relative.format(-minutes, "minute")
        : minutes < 60 * 24
          ? relative.format(-Math.round(minutes / 60), "hour")
          : relative.format(-Math.round(minutes / (60 * 24)), "day");
    return t("lastSeen", { when });
  };

  const openPairing = () => {
    setCode("");
    setName("");
    setErrors({});
    setPairing(true);
  };

  if (me.member?.role !== "admin") {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-title">{t("title")}</h1>
        <p className="text-body text-text-muted">{settings("adminOnly")}</p>
      </section>
    );
  }
  const editing = devices.data?.find((device) => device.id === selected);
  if (editing !== undefined && members.data !== undefined) {
    return (
      <section className="flex flex-col gap-6">
        <ScreenTitle
          title={editing.name}
          backTo={appPath("displays")}
          backLabel={settings("back")}
        />
        <DeviceForm
          key={editing.id}
          device={editing}
          members={members.data}
          onSaved={() => {
            navigate(appPath("displays"));
          }}
        />
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-title">{t("title")}</h1>
        {devices.data !== undefined && devices.data.length > 0 && !atLimit && (
          <Button onClick={openPairing}>
            <PlusIcon data-icon="inline-start" />
            {t("pair")}
          </Button>
        )}
      </div>
      {atLimit && (
        // The free plan keeps one display working (HOST-1), so another waits for Lantern Full.
        <PlanNotice
          title={t("planLimit.title")}
          upgrade={upgradeUrl === null ? undefined : { label: plan("upgrade"), href: upgradeUrl }}
        >
          {t("planLimit.body")}
        </PlanNotice>
      )}
      {devices.data?.length === 0 && (
        // No display yet: what one is, and the way to add it (a kiosk pairs the same way).
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MonitorIcon />
            </EmptyMedia>
            <EmptyTitle>
              <h2>{t("emptyTitle")}</h2>
            </EmptyTitle>
            <EmptyDescription>{t("emptyDescription")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={openPairing}>
              <PlusIcon data-icon="inline-start" />
              {t("pair")}
            </Button>
          </EmptyContent>
        </Empty>
      )}
      <ul className={devices.data?.length === 0 ? "hidden" : LIST_CARD} aria-label={t("title")}>
        {(devices.data ?? []).map((device) => (
          <Item
            key={device.id}
            className="rounded-none"
            render={<li data-revoked={device.revokedAt !== null} />}
          >
            <ItemContent>
              <ItemTitle className="text-sm">{device.name}</ItemTitle>
              <ItemDescription>
                {device.overPlan ? t("overPlan") : lastSeen(device)}
              </ItemDescription>
            </ItemContent>
            {device.revokedAt === null && (
              <ItemActions className="flex-wrap">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    navigate(appPath("displays", device.id));
                  }}
                >
                  {t("settingsButton")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setName(device.name);
                    setErrors({});
                    setRenaming(device);
                  }}
                >
                  {t("rename")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRevoking(device);
                  }}
                >
                  {t("revoke")}
                </Button>
              </ItemActions>
            )}
          </Item>
        ))}
      </ul>
      <FormDialog
        open={pairing}
        onOpenChange={setPairing}
        title={t("pairDialog.title")}
        description={t("pairDialog.description")}
        submitLabel={t("pairDialog.submit")}
        // A refused code (unknown, claimed, or expired) reads as one to ask the display again for.
        failureText={(failure) =>
          t(
            failure === "retry"
              ? "failures.retry"
              : failure === "invalid"
                ? "failures.invalid"
                : "failures.unavailable",
          )
        }
        validate={() => {
          const found = { code: code.trim().length !== 6, name: name.trim() === "" };
          setErrors(found);
          return !found.code && !found.name;
        }}
        onSubmit={async () => {
          await pair.mutateAsync({ code: code.trim().toUpperCase(), name: name.trim() });
        }}
      >
        <TextField
          label={t("pairDialog.code")}
          value={code}
          onChange={(event) => {
            setCode(event.target.value.toUpperCase());
          }}
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={6}
          error={errors.code ? t("pairDialog.codeError") : undefined}
        />
        <TextField
          label={t("pairDialog.name")}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          autoComplete="off"
          error={errors.name ? t("pairDialog.nameError") : undefined}
        />
      </FormDialog>
      <FormDialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        title={t("renameDialog.title")}
        description={t("renameDialog.description")}
        submitLabel={t("renameDialog.submit")}
        validate={() => {
          const bad = name.trim() === "";
          setErrors({ name: bad });
          return !bad;
        }}
        onSubmit={async () => {
          if (renaming !== null) await rename.mutateAsync({ id: renaming.id, name: name.trim() });
        }}
      >
        <TextField
          label={t("renameDialog.name")}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          autoComplete="off"
          error={errors.name ? t("renameDialog.nameError") : undefined}
        />
      </FormDialog>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title={t("revokeDialog.title")}
        description={t("revokeDialog.description", { name: revoking?.name ?? "" })}
        confirmLabel={t("revoke")}
        onConfirm={async () => {
          if (revoking !== null) await revoke.mutateAsync({ id: revoking.id });
        }}
      />
    </section>
  );
}
