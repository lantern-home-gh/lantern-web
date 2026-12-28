// notifications.tsx: More → Notifications: turning notifications on and off on this device, sending it a test, and
// choosing the kinds it gets.

"use client";

import type { MemberRole, PushPrefs } from "@app/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PushDevice } from "@/components/push-device";
import { PushPrefsForm } from "@/components/push-prefs";
import { SettingsSection } from "@/components/settings-section";
import {
  readDevicePrefs,
  readPushState,
  resavePush,
  saveDevicePrefs,
  sendTestPush,
  turnPushOff,
  turnPushOn,
  pushFailureKey,
  type PushDeviceState,
} from "@/lib/push";
import { appPath } from "../router";
import { ScreenTitle } from "./screen-title";
import { DemoOff } from "./demo-off";

/**
 * The page. Whether notifications are on is this device's, read from the browser; the kinds it gets are kept with
 * its subscription on the server.
 *
 * @param props - The signed-in member's role.
 * @param props.memberRole - Decides the kinds offered.
 */
export function NotificationsScreen({ memberRole }: { readonly memberRole: MemberRole }) {
  const t = useTranslations("app.notifications");
  const [state, setState] = useState<PushDeviceState | null>(null);
  const [prefs, setPrefs] = useState<PushPrefs | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    readPushState().then(
      (read) => {
        setState(read);
        if (read !== "on") return;
        // Saved again first, quietly, for a browser the server dropped or saved for someone else; then its kinds.
        resavePush()
          // A re-save that can't go through stays quiet, unless the key waits for an admin: then this device, which is
          // on, is told to leave it on (#1947, #1950). The device is read again, since a failed re-subscribe may have
          // left it without a subscription.
          .catch(async (error: unknown) => {
            if (pushFailureKey(error, true) === "keysUnreadableOn") {
              toast.error(t("keysUnreadableOn"));
            }
            setState(await readPushState());
          })
          .then(readDevicePrefs)
          .then(setPrefs, () => {
            setPrefs(null);
          });
      },
      () => {
        setState("unsupported");
      },
    );
    // `t` changes only with the language, when reading the device again is right too.
  }, [t]);

  /**
   * Saves a change of kinds at once, showing it meanwhile, and puts it back if the save fails.
   *
   * @param next - The whole prefs after the change.
   */
  function changePrefs(next: PushPrefs) {
    const before = prefs;
    setPrefs(next);
    setBusy(true);
    saveDevicePrefs(next).then(
      (saved) => {
        setPrefs(saved);
        setBusy(false);
      },
      () => {
        setPrefs(before);
        toast.error(t("failed"));
        setBusy(false);
      },
    );
  }

  /**
   * Runs an action with the buttons waiting, and says what went wrong if it fails.
   *
   * @param action - Turning on or off, or the test; resolves to the new state, or undefined when it stays.
   * @param deviceOn - Whether notifications are on here as it starts, which decides the words for a paused key.
   * @param done - What to say when it worked, if anything.
   */
  function run(
    action: () => Promise<PushDeviceState | undefined>,
    deviceOn: boolean,
    done?: string,
  ) {
    setBusy(true);
    action().then(
      (next) => {
        if (next !== undefined) setState(next);
        if (done !== undefined) toast.success(done);
        setBusy(false);
      },
      (error: unknown) => {
        toast.error(t(pushFailureKey(error, deviceOn)));
        setBusy(false);
      },
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={appPath("more")} backLabel={t("back")} />
      <DemoOff />
      <SettingsSection title={t("device")} description={t("deviceDescription")}>
        <PushDevice
          state={state}
          busy={busy}
          onTurnOn={() => {
            run(async () => {
              const next = await turnPushOn();
              if (next === "on") setPrefs(await readDevicePrefs());
              return next;
            }, false);
          }}
          onTurnOff={() => {
            run(async () => {
              await turnPushOff();
              setPrefs(null);
              return "off";
            }, true);
          }}
          onTest={() => {
            run(
              async () => {
                await sendTestPush();
                return undefined;
              },
              true,
              t("testSent"),
            );
          }}
        />
      </SettingsSection>
      {state === "on" && prefs !== null && (
        <SettingsSection title={t("kindsTitle")} description={t("kindsDescription")}>
          <PushPrefsForm
            prefs={prefs}
            memberRole={memberRole}
            disabled={busy}
            onChange={changePrefs}
          />
        </SettingsSection>
      )}
    </section>
  );
}
