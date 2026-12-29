// push-device.tsx: notifications on this device, as More → Notifications shows them: where the device stands, in
// words, and the buttons that fit it.

"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { usePressed } from "@/lib/use-pressed";
import type { PushDeviceState } from "@/lib/push";

export interface PushDeviceProps {
  /** Where the device stands; null while it's being read. */
  readonly state: PushDeviceState | null;
  /** An action is under way, so the buttons wait and the one pressed spins. */
  readonly busy: boolean;
  readonly onTurnOn: () => void;
  readonly onTurnOff: () => void;
  readonly onTest: () => void;
}

/**
 * The device's notifications: a sentence for its state, then Turn on while it's off, or Send a test notification and
 * Turn off while it's on. The other states only explain, since nothing on the page can change them.
 *
 * @param props - The state, whether an action is under way, and the actions.
 * @param props.state - Where the device stands.
 * @param props.busy - Whether the buttons wait.
 * @param props.onTurnOn - Turns notifications on; called from the press, as browsers require.
 * @param props.onTurnOff - Turns them off.
 * @param props.onTest - Sends a test notification.
 */
export function PushDevice({ state, busy, onTurnOn, onTurnOff, onTest }: PushDeviceProps) {
  const t = useTranslations("app.notifications");
  const press = usePressed(busy);
  if (state === null) return <p className="text-sm text-text-muted">{t("reading")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm" role="status">
        {t(`states.${state}`)}
      </p>
      {state === "off" && (
        <Button className="self-start" {...press("on", onTurnOn)}>
          {t("turnOn")}
        </Button>
      )}
      {state === "on" && (
        <div className="flex flex-wrap gap-2">
          <Button {...press("test", onTest)}>{t("test")}</Button>
          <Button variant="outline" {...press("off", onTurnOff)}>
            {t("turnOff")}
          </Button>
        </div>
      )}
    </div>
  );
}
