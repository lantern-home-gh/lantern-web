// redemption-queue.tsx: the reward requests waiting for an adult, above the Rewards screen's columns, approved or
// denied there, and the rewards approved but not yet handed over, marked as given.
"use client";

import { ApiError, type Redemption } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { focusRowProps } from "@/lib/use-focus-handoff";
import { useRedemptionDecisions } from "@/lib/reward-writes";
import { useMembers, useRedemptions } from "@/lib/queries";
import { oldestFirst } from "./columns";

/** Why an approval was refused, in the words the queue has for it. */
const REFUSALS = ["not_enough_points", "already_decided", "sold_out", "unavailable"] as const;

/**
 * The queue: nothing while none wait and nothing waits to be handed over.
 *
 * @param props - Who may decide.
 * @param props.canDecide - Whether an adult decides now (`approvals.decide`): in the app, or a display under a PIN.
 * @param props.requestPin - On a display, asks for an adult's PIN, then runs what was asked for.
 */
export function RedemptionQueue({
  canDecide,
  requestPin,
}: {
  readonly canDecide: boolean;
  readonly requestPin?: (then: () => void) => void;
}) {
  const t = useTranslations("rewards.queue");
  const waitingId = useId();
  const givingId = useId();
  const members = useMembers();
  const waiting = oldestFirst(useRedemptions("requested").data ?? []);
  const approved = oldestFirst(useRedemptions("approved").data ?? []);
  const { approve, deny, fulfil } = useRedemptionDecisions();
  if (waiting.length === 0 && approved.length === 0) return null;

  const decide = (run: () => void) => {
    if (canDecide) run();
    else requestPin?.(run);
  };
  const item = (redemption: Redemption) =>
    t("item", {
      name: members.data?.find((member) => member.id === redemption.memberId)?.name ?? "",
      title: redemption.reward.title,
    });
  const refused = (error: Error) => {
    const code = error instanceof ApiError ? error.problem.code : undefined;
    const known = REFUSALS.find((refusal) => refusal === code);
    toast.error(known === undefined ? t("failed") : t(`refused.${known}`));
  };
  const busy = approve.isPending || deny.isPending || fulfil.isPending;

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-surface px-3 py-2">
      {waiting.length > 0 && (
        <section aria-labelledby={waitingId} className="flex flex-col">
          <h2
            id={waitingId}
            className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
          >
            {t("waiting", { count: waiting.length })}
          </h2>
          <ul className="flex flex-col divide-y divide-border">
            {waiting.map((redemption) => (
              <Row
                key={redemption.id}
                focusKey={`requested/${redemption.id}`}
                redemption={redemption}
                item={item(redemption)}
                cost={t("cost", { count: redemption.cost })}
              >
                <Button
                  variant="outline"
                  size="sm"
                  pending={deny.isPending && deny.variables.id === redemption.id}
                  disabled={busy}
                  aria-label={t("denyLabel", { item: item(redemption) })}
                  onClick={() => {
                    decide(() => {
                      deny.mutate({ id: redemption.id }, { onError: refused });
                    });
                  }}
                >
                  {t("deny")}
                </Button>
                <Button
                  size="sm"
                  pending={approve.isPending && approve.variables.id === redemption.id}
                  disabled={busy}
                  aria-label={t("approveLabel", { item: item(redemption) })}
                  onClick={() => {
                    decide(() => {
                      approve.mutate(
                        { id: redemption.id },
                        {
                          onSuccess: () => {
                            toast.success(t("approved", { item: item(redemption) }));
                          },
                          onError: refused,
                        },
                      );
                    });
                  }}
                >
                  {t("approve")}
                </Button>
              </Row>
            ))}
          </ul>
        </section>
      )}
      {approved.length > 0 && (
        <section aria-labelledby={givingId} className="flex flex-col">
          <h2
            id={givingId}
            className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
          >
            {t("toHandOver", { count: approved.length })}
          </h2>
          <ul className="flex flex-col divide-y divide-border">
            {approved.map((redemption) => (
              <Row
                key={redemption.id}
                focusKey={`approved/${redemption.id}`}
                redemption={redemption}
                item={item(redemption)}
                cost={t("cost", { count: redemption.cost })}
              >
                <Button
                  variant="outline"
                  size="sm"
                  pending={fulfil.isPending && fulfil.variables.id === redemption.id}
                  disabled={busy}
                  aria-label={t("givenLabel", { item: item(redemption) })}
                  onClick={() => {
                    decide(() => {
                      fulfil.mutate({ id: redemption.id }, { onError: refused });
                    });
                  }}
                >
                  {t("given")}
                </Button>
              </Row>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * One request: the reward's emoji, who asked for what, its cost, and the buttons.
 *
 * @param props - The request, its key for the focus, its words, and the buttons.
 * @param props.focusKey - Its key for the screen's `useFocusHandoff`, by section, so a request approved hands the focus
 *   to the next one waiting rather than following it to To hand over.
 * @param props.redemption - The request.
 * @param props.item - Who asked for what, in words.
 * @param props.cost - What it costs, in words.
 * @param props.children - The buttons.
 */
function Row({
  focusKey,
  redemption,
  item,
  cost,
  children,
}: {
  readonly focusKey: string;
  readonly redemption: Redemption;
  readonly item: string;
  readonly cost: string;
  readonly children: React.ReactNode;
}) {
  return (
    <li {...focusRowProps(focusKey)} className="flex flex-wrap items-center gap-3 py-2">
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-lg"
      >
        {redemption.reward.emoji ?? "🎁"}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body font-bold">{item}</span>
        <span className="text-caption text-text-muted">{cost}</span>
      </span>
      {children}
    </li>
  );
}
