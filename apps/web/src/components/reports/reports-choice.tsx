// reports-choice.tsx: what usage and error reports carry and never carry, the privacy policy's link, and the switch,
// or on the free plan the words that they're always sent, with Upgrade.

// TEL-1 (#1872, SPEC Section 6.21): the setup step, Settings → Household, and the one-time notice say the same.
"use client";

import { REPORTS_PRIVACY_URL } from "@app/shared";
import { useId } from "react";
import { Label } from "@/components/ui/label";
import { buttonVariants } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

/** The choice's words. */
export interface ReportsWords {
  readonly sendsTitle: string;
  readonly sends: readonly string[];
  readonly neverTitle: string;
  readonly never: readonly string[];
  readonly privacy: string;
  readonly switchLabel: string;
  readonly alwaysOn: string;
  readonly upgrade: string;
}

/**
 * The choice: what a report carries and never carries, the privacy policy, and the switch or the free plan's words.
 *
 * @param props - The choice.
 * @param props.words - Its words.
 * @param props.mode - `ask` shows the switch; `always` (the free plan) says reports are always sent; `info` shows
 *   neither, for the one-time notice, whose buttons answer.
 * @param props.on - Whether the switch is on.
 * @param props.onChange - Takes the switch's new state; left out, the switch is shown off-limits.
 * @param props.upgradeUrl - Where an admin upgrades, for Upgrade on the free plan; null to leave it out.
 * @param props.pending - True while a change is being saved, which holds the switch still.
 */
export function ReportsChoice({
  words,
  mode,
  on,
  onChange,
  upgradeUrl = null,
  pending = false,
}: {
  readonly words: ReportsWords;
  readonly mode: "ask" | "always" | "info";
  readonly on: boolean;
  readonly onChange?: (on: boolean) => void;
  readonly upgradeUrl?: string | null;
  readonly pending?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <h3 className="text-body font-semibold">{words.sendsTitle}</h3>
          <ul className="list-disc ps-5 text-body text-text-muted">
            {words.sends.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1.5">
          <h3 className="text-body font-semibold">{words.neverTitle}</h3>
          <ul className="list-disc ps-5 text-body text-text-muted">
            {words.never.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </div>
      <a
        href={REPORTS_PRIVACY_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="self-start text-body text-primary underline underline-offset-4"
      >
        {words.privacy}
      </a>
      {mode === "ask" ? (
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={id} className="text-body font-semibold">
            {words.switchLabel}
          </Label>
          <Switch
            id={id}
            checked={on}
            disabled={pending || onChange === undefined}
            onCheckedChange={(checked) => {
              onChange?.(checked);
            }}
          />
        </div>
      ) : mode === "info" ? null : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body">{words.alwaysOn}</p>
          {upgradeUrl !== null && (
            <a
              href={upgradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "outline" })}
            >
              {words.upgrade}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
