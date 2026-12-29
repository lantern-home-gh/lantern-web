// rewards.tsx: the Rewards page under Chores (SPEC Section 8.6), shared by the app and displays: a column per member who
// earns points, each with their balance, the goal they're saving for, and the rewards they can ask for.
"use client";

import { ApiError, type Member, type MemberRole } from "@app/shared";
import { CalendarRangeIcon, ChevronLeftIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { DialogPresence } from "@/components/dialog-presence";
import { FocusableButton } from "@/components/focusable-button";
import { IconButton } from "@/components/icon-button";
import { MemberAvatar } from "@/components/member-avatar";
import { GoalProgress } from "@/components/rewards/goal-progress";
import { RewardCard } from "@/components/rewards/reward-card";
import { rewardCardState } from "@/components/rewards/reward-state";
import { StarBalance } from "@/components/rewards/star-balance";
import { LoadingColumns } from "@/components/loading-skeletons";
import { Button } from "@/components/ui/button";
import { useAddRequest } from "@/lib/add-request";
import { useGoalWrites, useRequestReward } from "@/lib/reward-writes";
import { goBack, openPage } from "@/lib/back-navigation";
import { screenPath, type Surface } from "@/lib/navigation";
import { useChoreDayView } from "@/lib/offline-chores";
import { useHousehold, useMembers, usePointsOn, useRedemptions, useRewards } from "@/lib/queries";
import { useFocusHandoff } from "@/lib/use-focus-handoff";
import { useNow } from "@/lib/use-now";
import { usePressed } from "@/lib/use-pressed";
import { useDocumentTitle } from "@/lib/document-title";
import { MEMBERS_PARAM, readVisible } from "../../header";
import { mayRequest, maySaveFor, rewardsFor, waitingKeys } from "./columns";
import { RedemptionQueue } from "./redemption-queue";
import { RewardEditor } from "./reward-editor";

/** Why a request was refused, in the words the screen has for it. */
const REFUSALS = ["not_enough_points", "already_requested", "sold_out", "unavailable"] as const;

/**
 * The screen. The columns, balances, and goals come from today's chores, which both shells keep fetched, so a column
 * is a member who does chores, in the household's order.
 *
 * @param props - Where it's shown, and who is at it.
 * @param props.surface - The app or a display.
 * @param props.role - The signed-in member's role, in the app.
 * @param props.selfId - The signed-in member, in the app.
 * @param props.memberIds - The members a display shows; every one when null.
 * @param props.canDecide - Whether an adult answers requests now: in the app, or a display under a PIN.
 * @param props.requestPin - On a display, asks for an adult's PIN, then runs what was asked for.
 * @param props.canEdit - Whether rewards are made and changed now (`activities.write`): an adult in the app, or a display
 *   under a PIN.
 * @param props.canDelete - Whether the editor offers Delete (`records.delete`).
 */
export function RewardsScreen({
  surface,
  role,
  selfId,
  memberIds = null,
  canDecide = false,
  requestPin,
  canEdit = false,
  canDelete = false,
}: {
  readonly surface: Surface;
  readonly role?: MemberRole | null;
  readonly selfId?: string | null;
  readonly memberIds?: readonly string[] | null;
  readonly canDecide?: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly canEdit?: boolean;
  readonly canDelete?: boolean;
}) {
  const t = useTranslations("rewards.screen");
  const household = useHousehold();
  useDocumentTitle(t("title"));
  const pointsOn = usePointsOn();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  const { data: day, isPending } = useChoreDayView(today);
  const members = useMembers();
  const rewards = useRewards(pointsOn);
  const waiting = waitingKeys(useRedemptions("requested", pointsOn).data ?? []);
  const request = useRequestReward();
  const goals = useGoalWrites();
  const press = usePressed(goals.pin.isPending || goals.unpin.isPending);
  // The request being sent, by `memberId/rewardId`, so only its button waits.
  const [sending, setSending] = useState<string | null>(null);
  const params = useSearchParams();
  const chips = readVisible(params.get(MEMBERS_PARAM));
  const shown = (id: string) =>
    (memberIds === null || memberIds.includes(id)) && (chips === null || chips.has(id));
  const memberOf = (id: string): Member | undefined =>
    members.data?.find((member) => member.id === id);
  // The reward open in the editor: null for a new one; undefined while none is. Who may change rewards sees the
  // editor's buttons; a display asks for a PIN when they're pressed. Rewards out of reach show, faded, only to who may
  // change them now (an adult, or a display under a PIN), not to every display that could ask for one.
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const mayEdit = canEdit || requestPin !== undefined;
  const edit = (rewardId: string | null) => {
    const open = () => {
      setEditing(rewardId);
    };
    if (canEdit) open();
    else requestPin?.(open);
  };
  // Home's quick add comes here with `?add=1` for a new reward (DASH-3).
  useAddRequest(() => {
    edit(null);
  });
  // A request answered leaves the queue: the focus goes to the next one, or the one before, or else the page's title,
  // rather than the page (#1397). The screen's element holds the queue, which goes once nothing waits.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const handoffRef = useFocusHandoff(() => titleRef.current);

  if (!pointsOn) return <p className="p-4 text-body text-text-muted">{t("pointsOff")}</p>;
  if (isPending || rewards.isPending) return <LoadingColumns label={t("loading")} cards={3} />;

  /**
   * Asks for a reward for a column's member, saying how it went.
   *
   * @param memberId - The column's member.
   * @param rewardId - The reward.
   * @param title - Its title, for the toast.
   */
  const ask = (memberId: string, rewardId: string, title: string) => {
    const key = `${memberId}/${rewardId}`;
    setSending(key);
    request.mutate(
      { rewardId, memberId },
      {
        onSuccess: () => {
          toast.success(t("asked", { title }));
        },
        onError: (error) => {
          const code = error instanceof ApiError ? error.problem.code : undefined;
          const known = REFUSALS.find((refusal) => refusal === code);
          toast.error(known === undefined ? t("failed") : t(`refused.${known}`));
        },
        onSettled: () => {
          setSending(null);
        },
      },
    );
  };

  /**
   * Pins a reward as a member's savings goal, or unpins it when it's theirs already (RWD-5).
   *
   * @param memberId - The column's member.
   * @param rewardId - The reward.
   * @param pinned - Whether it's their goal now, so the press unpins it.
   */
  const saveFor = (memberId: string, rewardId: string, pinned: boolean) => {
    const failed = () => {
      toast.error(t("failed"));
    };
    if (pinned) goals.unpin.mutate({ memberId }, { onError: failed });
    else goals.pin.mutate({ memberId, rewardId }, { onError: failed });
  };

  const columns = (day?.columns ?? []).filter((column) => shown(column.memberId));
  if (columns.length === 0) return <p className="p-4 text-body text-text-muted">{t("noOne")}</p>;
  return (
    <div ref={handoffRef} className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Back to Chores, which Rewards is under (#1212), on the day it was opened from. */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            goBack(screenPath(surface, "chores"));
          }}
        >
          <ChevronLeftIcon />
          {t("back")}
        </Button>
        <h2
          ref={titleRef}
          tabIndex={-1}
          className="flex-1 rounded-sm text-title outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("title")}
        </h2>
        <Button
          variant="outline"
          onClick={() => {
            openPage(screenPath(surface, "chores", "recap"));
          }}
        >
          <CalendarRangeIcon data-icon="inline-start" />
          {t("recap")}
        </Button>
        {mayEdit && (
          <Button
            onClick={() => {
              edit(null);
            }}
          >
            <PlusIcon data-icon="inline-start" />
            {t("add")}
          </Button>
        )}
      </div>
      {/* Adults answer here; a display shows the queue to everyone, and asks for a PIN to answer. */}
      {(canDecide || requestPin !== undefined) && (
        <RedemptionQueue canDecide={canDecide} requestPin={requestPin} />
      )}
      <section
        aria-label={t("title")}
        className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2 [scroll-snap-type:x_proximity]"
      >
        {columns.map(({ memberId }) => {
          const member = memberOf(memberId);
          const balance = day?.balances[memberId] ?? 0;
          const goal = day?.goals[memberId];
          const asks = mayRequest(surface, role, selfId, memberId);
          const name = member?.name ?? "";
          return (
            <section
              key={memberId}
              aria-label={name}
              className="flex min-w-65 flex-1 basis-0 flex-col gap-3 [scroll-snap-align:start]"
            >
              <div
                className="flex flex-col gap-3 rounded-card bg-(--column-fill) px-4 py-3 text-(--column-ink)"
                style={
                  member === undefined
                    ? undefined
                    : ({
                        "--column-fill": `var(--member-${member.color}-fill)`,
                        "--column-ink": `var(--member-${member.color}-ink)`,
                      } as CSSProperties)
                }
              >
                <div className="flex items-center gap-3">
                  {member !== undefined && (
                    <MemberAvatar
                      name={member.name}
                      color={member.color}
                      emoji={member.avatarEmoji}
                      buddy={member.buddyId ?? null}
                      photoUrl={member.avatarUrl}
                      decorative
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate text-title">{name}</span>
                  <StarBalance balance={balance} />
                </div>
                {goal !== undefined && (
                  <GoalProgress title={goal.title} balance={balance} cost={goal.cost} />
                )}
              </div>
              {rewardsFor(rewards.data ?? [], memberId, canEdit).map((reward) => (
                <RewardCard
                  key={reward.id}
                  title={reward.title}
                  emoji={reward.emoji}
                  photoUrl={reward.photoUrl}
                  cost={reward.cost}
                  state={rewardCardState({
                    cost: reward.cost,
                    quantityRemaining: reward.quantityRemaining,
                    active: reward.active,
                    balance,
                    requested: waiting.has(`${memberId}/${reward.id}`),
                  })}
                  busy={sending === `${memberId}/${reward.id}`}
                  actions={
                    <>
                      {maySaveFor(reward, asks, goal?.rewardId === reward.id) && (
                        <FocusableButton
                          variant="outline"
                          size="sm"
                          aria-pressed={goal?.rewardId === reward.id}
                          {...press(`${memberId}/${reward.id}`, () => {
                            saveFor(memberId, reward.id, goal?.rewardId === reward.id);
                          })}
                        >
                          {goal?.rewardId === reward.id ? t("savingFor") : t("saveFor")}
                        </FocusableButton>
                      )}
                      {mayEdit && (
                        <IconButton
                          size="sm"
                          className="ml-auto"
                          label={t("editLabel", { title: reward.title })}
                          onClick={() => {
                            edit(reward.id);
                          }}
                        >
                          <PencilIcon />
                        </IconButton>
                      )}
                    </>
                  }
                  onRequest={
                    asks
                      ? () => {
                          ask(memberId, reward.id, reward.title);
                        }
                      : undefined
                  }
                />
              ))}
            </section>
          );
        })}
      </section>
      {/* Only while the reward is there: one deleted elsewhere closes its editor, as the Chores screen's do. */}
      <DialogPresence>
        {editing !== undefined &&
          (editing === null || rewards.data?.some((reward) => reward.id === editing) === true) && (
            <RewardEditor
              // A fresh form for each reward.
              key={editing ?? "new"}
              reward={
                editing === null
                  ? null
                  : (rewards.data?.find((reward) => reward.id === editing) ?? null)
              }
              members={(members.data ?? []).filter(
                (member) => member.active && member.role !== "contributor",
              )}
              canDelete={canDelete}
              onClose={() => {
                setEditing(undefined);
              }}
            />
          )}
      </DialogPresence>
    </div>
  );
}
