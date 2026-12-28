// apps.tsx: More → Phones: the phones where the Lantern app is signed in as this person, each signed out from here,
// and, inside the app, this phone's lock. Online only.

"use client";

import { apiFetch, nowInstant, type AppToken } from "@app/shared";
import { SmartphoneIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import * as z from "zod";
import { LIST_CARD } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { useApiMutation } from "@/lib/api-mutation";
import { lanternHost, type HostLock } from "@/lib/host";
import { useAppTokens } from "@/lib/queries";
import { appPath } from "../router";
import { ConfirmDialog } from "./family/dialogs";
import { ScreenTitle } from "./screen-title";
import { DemoOff } from "./demo-off";

/**
 * This phone's lock, inside the mobile app: whether it asks for the fingerprint, face, or screen lock when Lantern
 * opens. The app keeps the setting; it takes effect from the next time the app opens.
 *
 * @param props - The host's lock.
 * @param props.lock - Its state when the app opened, and its setter.
 * @returns The switch, with a line when the app couldn't save the change.
 */
function AppLock({ lock }: { readonly lock: HostLock }) {
  const t = useTranslations("app.apps.lock");
  const id = useId();
  const [on, setOn] = useState(lock.enabled);
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3 rounded-card bg-surface-muted px-3.5 py-3">
        <span className="flex flex-1 flex-col">
          <span id={id} className="text-body font-semibold">
            {t("title")}
          </span>
          <span className="text-caption text-text-muted">{t("hint")}</span>
        </span>
        <Switch
          aria-labelledby={id}
          checked={on}
          onCheckedChange={(next) => {
            setOn(next);
            setFailed(false);
            lock.set(next).catch(() => {
              setOn(!next);
              setFailed(true);
            });
          }}
        />
      </div>
      {failed && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t("failed")}
        </p>
      )}
    </div>
  );
}

/**
 * The page: each phone's name, when it signed in and was last used, and Sign out after a confirmation; inside the app,
 * this phone's lock first.
 */
export function AppsScreen() {
  const t = useTranslations("app.apps");
  const locale = useLocale();
  const tokens = useAppTokens();
  // Only the mobile app offers a lock; a browser has none.
  const lock = lanternHost()?.lock;
  const [signingOut, setSigningOut] = useState<AppToken | null>(null);
  const revoke = useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/me/app-tokens/${id}`, { method: "DELETE", headers }),
    ["app_token"],
  );
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  /**
   * One phone's line: when it signed in, and when it was last used.
   *
   * @param token - The sign-in.
   * @returns The words.
   */
  const describe = (token: AppToken) => {
    const signedIn = t("signedIn", { date: date.format(token.createdAt.epochMilliseconds) });
    if (token.lastSeenAt === null) return `${signedIn}, ${t("notUsed")}`;
    const minutes = Math.round(token.lastSeenAt.until(nowInstant()).total("minutes"));
    const when =
      minutes < 60
        ? relative.format(-minutes, "minute")
        : minutes < 60 * 24
          ? relative.format(-Math.round(minutes / 60), "hour")
          : relative.format(-Math.round(minutes / (60 * 24)), "day");
    return `${signedIn}, ${t("lastUsed", { when })}`;
  };

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={appPath("more")} backLabel={t("back")} />
      <DemoOff />
      <p className="text-body text-text-muted">{t("intro")}</p>
      {lock !== undefined && <AppLock lock={lock} />}
      {tokens.isError && (
        <p role="alert" className="text-body text-text-muted">
          {t("loadFailed")}
        </p>
      )}
      {tokens.data?.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SmartphoneIcon aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{t("empty")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      {(tokens.data?.length ?? 0) > 0 && (
        <ul className={LIST_CARD} aria-label={t("title")}>
          {(tokens.data ?? []).map((token) => (
            <Item key={token.id} className="rounded-none" render={<li />}>
              <ItemContent>
                <ItemTitle className="text-sm">{token.name}</ItemTitle>
                <ItemDescription>{describe(token)}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSigningOut(token);
                  }}
                >
                  {t("signOut")}
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={signingOut !== null}
        onOpenChange={(open) => {
          if (!open) setSigningOut(null);
        }}
        title={t("signOutDialog.title")}
        description={t("signOutDialog.description", { name: signingOut?.name ?? "" })}
        confirmLabel={t("signOut")}
        onConfirm={async () => {
          if (signingOut !== null) await revoke.mutateAsync({ id: signingOut.id });
        }}
      />
    </section>
  );
}
