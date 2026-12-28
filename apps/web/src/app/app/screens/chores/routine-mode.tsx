// routine-mode.tsx: a routine done step by step (the canvas's routine board): one large picture or emoji and title at a
// time with a big Done, for pre-readers, the screen kept on; after the last, the run's stars.
"use client";

import type { DayRoutine, Member } from "@app/shared";
import { CheckIcon, ChevronLeftIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Celebration } from "@/components/celebration";
import { useDialogPresence } from "@/components/dialog-presence";
import { IconButton } from "@/components/icon-button";
import { LoadingImage } from "@/components/loading-image";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCelebrationSound } from "@/lib/celebrate";
import { useKeepAwake } from "@/lib/keep-awake";
import { cn } from "@/lib/utils";
import { fullScreenDialogClass } from "@/lib/safe-area";
import { useMediaSrc } from "@/lib/media-src";
import { reportEvent, tookSince } from "@/lib/reports";
import { nowInstant } from "@app/shared";

export interface RoutineModeProps {
  readonly routine: DayRoutine;
  readonly member: Member;
  /** Its window's end, worded ("8:30 AM"). */
  readonly until: string;
  /** Whether its stars show: off while points are (RWD-8). */
  readonly showPoints: boolean;
  /** Marks a step done or not; the screen queues it. */
  readonly onMark: (stepId: string, done: boolean) => void;
  readonly onClose: () => void;
}

/**
 * The body, mounted while open so the screen stays on only then. It opens on the first step not done; Done marks the
 * step and moves on, Back moves back, and a step already done can be undone from its own page.
 *
 * @param props - The routine, and what to do.
 * @param props.routine - The routine and the day's run.
 * @param props.member - Whose it is.
 * @param props.until - Its window's end.
 * @param props.showPoints - Whether the stars show.
 * @param props.onMark - Marks a step.
 * @param props.onClose - Closes the mode.
 */
function RoutineBody({ routine, member, until, showPoints, onMark, onClose }: RoutineModeProps) {
  const media = useMediaSrc();
  const t = useTranslations("app.chores.routine");
  useKeepAwake();
  const done = new Set(routine.completedStepIds);
  const firstOpen = routine.steps.findIndex((step) => !done.has(step.id));
  const [index, setIndex] = useState(firstOpen === -1 ? routine.steps.length : firstOpen);
  // Whether the last step was just done here, which celebrates (THM-2); opening a finished routine doesn't.
  const [finished, setFinished] = useState(false);
  // When it opened, for how long it took (usage reports).
  const [opened] = useState(nowInstant);
  const chime = useCelebrationSound();
  const step = routine.steps[index];
  return (
    <div className="relative flex h-full flex-col">
      {finished && (
        <Celebration
          kind="fireworks"
          onDone={() => {
            setFinished(false);
          }}
        />
      )}
      <header
        className="-mx-5 -mt-5 flex items-center gap-4 px-6 py-4"
        style={{
          backgroundColor: `var(--member-${member.color}-fill)`,
          color: `var(--member-${member.color}-ink)`,
        }}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <DialogTitle className="truncate text-date">
            {t("title", { name: member.name, routine: routine.name })}
          </DialogTitle>
          <DialogDescription className="text-body font-bold">
            {showPoints && routine.points > 0
              ? t("untilWithStars", { until, count: routine.points })
              : t("until", { until })}
          </DialogDescription>
        </span>
        <IconButton
          label={t("close")}
          variant="outline"
          onClick={onClose}
          className="rounded-pill bg-surface"
        >
          <XIcon />
        </IconButton>
      </header>
      {/* Each step's bar is an image named for the step and whether it's done, since its colour alone shows that. */}
      <ol aria-label={t("steps")} className="flex justify-center gap-3 py-4">
        {routine.steps.map((entry, position) => (
          <li key={entry.id} aria-current={position === index ? "step" : undefined}>
            <span
              role="img"
              aria-label={
                done.has(entry.id)
                  ? t("stepDone", { title: entry.title })
                  : t("stepOpen", { title: entry.title })
              }
              className={cn(
                "block h-3 w-16 rounded-pill sm:w-28",
                done.has(entry.id)
                  ? "bg-(--step-done)"
                  : position === index
                    ? "bg-(--step-done) opacity-45"
                    : "bg-surface-muted",
              )}
              style={{ ["--step-done" as string]: `var(--member-${member.color}-accent)` }}
            />
          </li>
        ))}
      </ol>
      <div
        aria-live="polite"
        className="flex flex-1 flex-col items-center justify-center gap-6 text-center"
      >
        {step === undefined ? (
          <>
            <span aria-hidden className="text-[10rem] leading-none">
              🎉
            </span>
            <p className="text-date">{t("allDone")}</p>
            {showPoints && routine.points > 0 && (
              <p className="text-title text-text-muted">{t("earned", { count: routine.points })}</p>
            )}
          </>
        ) : (
          <>
            {/* A step's picture (PHO-1), when it has one, stands where its emoji would. */}
            {step.photoUrl != null ? (
              <LoadingImage
                key={step.id}
                src={media(step.photoUrl)}
                alt=""
                width={480}
                height={360}
                className="h-40 w-auto rounded-card object-cover sm:h-56"
              />
            ) : (
              <span aria-hidden className="text-[10rem] leading-none sm:text-[14rem]">
                {step.emoji ?? "✓"}
              </span>
            )}
            <p
              className={cn(
                "text-[clamp(2rem,6vw,4.5rem)] font-extrabold",
                done.has(step.id) && "text-text-muted line-through",
              )}
            >
              {step.title}
            </p>
            <p className="text-title text-text-muted">
              {t("stepOf", { step: index + 1, total: routine.steps.length })}
            </p>
          </>
        )}
      </div>
      <footer className="flex items-center gap-4 pt-4">
        <Button
          variant="outline"
          size="lg"
          disabled={index === 0}
          onClick={() => {
            setIndex(index - 1);
          }}
        >
          <ChevronLeftIcon />
          {t("back")}
        </Button>
        <span className="flex-1" />
        {step === undefined ? (
          <Button size="lg" onClick={onClose}>
            {t("finish")}
          </Button>
        ) : done.has(step.id) ? (
          <>
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                onMark(step.id, false);
              }}
            >
              {t("notDone")}
            </Button>
            <Button
              size="lg"
              onClick={() => {
                setIndex(index + 1);
              }}
            >
              {t("next")}
            </Button>
          </>
        ) : (
          <Button
            size="lg"
            className="h-20 px-12 text-title"
            onClick={() => {
              onMark(step.id, true);
              setIndex(index + 1);
              if (routine.steps.every((entry) => entry.id === step.id || done.has(entry.id))) {
                setFinished(true);
                reportEvent({
                  name: "routine.finished",
                  fields: { steps: routine.steps.length, took: tookSince(opened) },
                });
                chime();
              }
            }}
          >
            <CheckIcon />
            {t("done")}
          </Button>
        )}
      </footer>
    </div>
  );
}

/** Step mode: a full-screen dialog with no route, as cook mode is. */
export function RoutineMode(props: RoutineModeProps) {
  const presence = useDialogPresence(true);
  return (
    <Dialog
      {...presence}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Clear of the phone's status bar, notch, and home indicator, which the app draws under (#1790).
        className={cn(fullScreenDialogClass(5), "gap-0")}
      >
        <RoutineBody {...props} />
      </DialogContent>
    </Dialog>
  );
}
