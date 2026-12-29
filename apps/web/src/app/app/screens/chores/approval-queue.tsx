// approval-queue.tsx: the completions waiting for an adult's approval, above the Chores screen's columns: each with who
// did it and when, approved with its points or sent back undone.
"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useChoreWrites } from "@/lib/offline-writes-chores";
import { useChoreApprovals, useHousehold, useMembers, usePointsOn } from "@/lib/queries";
import { useChoreEdits } from "./chore-edits";
import { approvalFailure } from "./write-failures";

/**
 * The queue, oldest first; nothing while none wait. Approving credits the points (online), and a failure says why in a
 * toast; sending back is an undo, queued like any other, after which the chore can be done again.
 *
 * @param props - Who may decide.
 * @param props.canDecide - Whether an adult decides now (`approvals.decide`): in the app, or a display under a PIN.
 * @param props.requestPin - On a display, asks for an adult's PIN, then runs what was asked for.
 */
export function ApprovalQueue({
  canDecide,
  requestPin,
}: {
  readonly canDecide: boolean;
  readonly requestPin?: (then: () => void) => void;
}) {
  const t = useTranslations("app.chores");
  const locale = useLocale();
  const headingId = useId();
  const household = useHousehold();
  const pointsOn = usePointsOn();
  const approvals = useChoreApprovals();
  const members = useMembers();
  const { approve } = useChoreEdits();
  const writes = useChoreWrites();
  const waiting = approvals.data ?? [];
  if (waiting.length === 0) return null;
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: household.data?.timeFormat === "h24" ? "h23" : "h12",
    timeZone: household.data?.timezone ?? "UTC",
  });
  const decide = (run: () => void) => {
    if (canDecide) run();
    else requestPin?.(run);
  };
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col rounded-card border border-border bg-surface px-3 py-2"
    >
      <h2
        id={headingId}
        className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
      >
        {t("approvals.title", { count: waiting.length })}
      </h2>
      <ul className="flex flex-col divide-y divide-border">
        {waiting.map((approval) => {
          const item = t("approvals.item", {
            name: members.data?.find((member) => member.id === approval.memberId)?.name ?? "",
            title: approval.title,
          });
          return (
            <li
              key={`${approval.choreId}/${approval.key}/${approval.memberId}`}
              className="flex flex-wrap items-center gap-3 py-2"
            >
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-lg"
              >
                {approval.emoji ?? "✓"}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body font-bold">{item}</span>
                <span className="text-caption text-text-muted">
                  {when.format(approval.completedAt.epochMilliseconds)}
                  {pointsOn &&
                    approval.points > 0 &&
                    ` · ${t("stars", { count: approval.points })}`}
                </span>
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-label={t("approvals.declineLabel", { item })}
                onClick={() => {
                  decide(() => {
                    // A refusal is reported by the queue's own notices.
                    writes.undo(approval, approval.memberId).catch(() => undefined);
                  });
                }}
              >
                {t("approvals.decline")}
              </Button>
              <Button
                size="sm"
                aria-label={t("approvals.approveLabel", { item })}
                pending={
                  approve.isPending &&
                  approve.variables.choreId === approval.choreId &&
                  approve.variables.key === approval.key &&
                  approve.variables.memberId === approval.memberId
                }
                disabled={approve.isPending}
                onClick={() => {
                  decide(() => {
                    approve.mutate(
                      {
                        choreId: approval.choreId,
                        key: approval.key,
                        memberId: approval.memberId,
                      },
                      {
                        onError: (error) => {
                          toast.error(t(`approvals.failures.${approvalFailure(error)}`));
                        },
                      },
                    );
                  });
                }}
              >
                {t("approvals.approve")}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
