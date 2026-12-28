// pin-lock.tsx: the display's PIN dialog (SPEC Section 8.10): a row of the adults' and admins' avatars to say who you
// are, then the PIN pad; a wrong PIN shakes, a locked member or a busy display is told to wait.

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ApiError, apiFetch, deviceElevationSchema, type Member } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { MemberAvatar } from "@/components/member-avatar";
import { PinPad } from "@/components/pin-pad";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { queryKeys } from "@/lib/query-keys";

export interface PinLockDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The members who can unlock: active adults and admins with a PIN. */
  readonly members: readonly Member[];
  /** Called once the display is elevated. */
  readonly onElevated: () => void;
}

type Failure = "wrong" | "locked" | "rateLimited" | "notAllowed" | "unavailable";

/**
 * The reason an elevation failed, by the problem's code.
 *
 * @param error - What the request threw.
 * @returns The failure.
 */
function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) return "unavailable";
  switch (error.problem.code) {
    case "wrong_pin":
      return "wrong";
    case "pin_locked":
      return "locked";
    case "rate_limited":
      return "rateLimited";
    case "pin_not_allowed":
      return "notAllowed";
    default:
      return "unavailable";
  }
}

/** The dialog. */
export function PinLockDialog({ open, onOpenChange, members, onElevated }: PinLockDialogProps) {
  const t = useTranslations("display.pin");
  const client = useQueryClient();
  const [member, setMember] = useState<Member | null>(null);
  const [pin, setPin] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [errors, setErrors] = useState(0);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setMember(null);
    setPin("");
    setFailure(null);
    setBusy(false);
  };

  async function submit() {
    if (member === null || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await apiFetch(deviceElevationSchema, "/devices/elevate", {
        method: "POST",
        body: { memberId: member.id, pin },
      });
      await client.invalidateQueries({ queryKey: queryKeys.devices.current });
      reset();
      onOpenChange(false);
      onElevated();
    } catch (error) {
      const why = failureOf(error);
      setFailure(why);
      setErrors((count) => count + 1);
      setPin("");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {member === null ? t("who") : t("title", { name: member.name })}
          </DialogTitle>
          <DialogDescription>{member === null ? t("whoHint") : t("hint")}</DialogDescription>
        </DialogHeader>
        {member === null ? (
          <div role="group" aria-label={t("who")} className="flex flex-wrap justify-center gap-4">
            {members.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                data-slot="touch"
                className="flex flex-col items-center gap-1 rounded-lg px-2 py-1 hover:bg-muted focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-2"
                onClick={() => {
                  setMember(candidate);
                  setFailure(null);
                }}
              >
                <MemberAvatar
                  name={candidate.name}
                  color={candidate.color}
                  emoji={candidate.avatarEmoji}
                  buddy={candidate.buddyId ?? null}
                  photoUrl={candidate.avatarUrl}
                  size="lg"
                  decorative
                />
                <span className="text-body font-semibold">{candidate.name}</span>
              </button>
            ))}
            {members.length === 0 && <p className="text-body text-text-muted">{t("nobody")}</p>}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <PinPad
              value={pin}
              onChange={setPin}
              onSubmit={() => {
                void submit();
              }}
              errorCount={errors}
              disabled={busy}
              labels={{
                entered: (count, max) => t("entered", { count, max }),
                submit: t("submit"),
                backspace: t("backspace"),
              }}
            />
            {failure !== null && (
              <p role="alert" className="text-body text-member-coral-ink">
                {t(`failures.${failure}`)}
              </p>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setMember(null);
                setPin("");
                setFailure(null);
              }}
            >
              {t("back")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
