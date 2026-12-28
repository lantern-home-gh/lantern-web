// onboarding.tsx: the welcome's controller in the app: when it opens by itself, in whose words, and what each way out
// writes and where it leaves the focus.

// The stage lives on the server (lib/onboarding.ts). Every way out writes a new one, which closes the welcome at once
// because the page holds the written stage, so the welcome keeps no open state of its own.
"use client";

import type { MeResponse } from "@app/shared";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { OnboardingWelcome } from "@/components/onboarding-welcome";
import { useIsMobile } from "@/hooks/use-mobile";
import { shouldShowInsecureContextNotice, subscribeInsecureContext } from "@/lib/insecure-context";
import { requestCardFocus, useOnboardingStage, useSetOnboarding } from "@/lib/onboarding";
import { useHousehold, usePointsOn } from "@/lib/queries";
import { useDemoMode } from "@/lib/demo-mode";
import type { AppRoute } from "../router";
import { shouldOpenWelcome, welcomeKeys } from "./steps";
import { DEMO_TRIES, triedNow, useDemoTryWatch, type DemoTry } from "./demo-tries";

/**
 * The HTTPS notice's state while the page hydrates, before the address bar can be read: open, so the welcome never
 * opens under a notice that's about to.
 *
 * @returns True.
 */
function noticeMayOpen(): boolean {
  return true;
}

/**
 * The welcome (SET-6), mounted in the app's frame. It opens once, on the person's home screen, as `shouldOpenWelcome`
 * decides, in the words of their role, and for a phone or a wider screen.
 *
 * - Get started, Escape, a press outside, or a swipe down write `checklist`: closing it doesn't refuse the first steps,
 *   and the card is one press from hidden. The card's heading then takes the focus as it shows (`requestCardFocus`).
 * - Skip writes `done` and shows the toast Hide shows, with Undo, which writes `checklist` again; the focus goes to
 *   the screen's heading, since the card it would have gone to won't show.
 * - The contributor's welcome has one button, and closing it any way writes `done`: they have no first steps. The
 *   focus goes to Photos' heading.
 *
 * Side effects: writes the stage through `useSetOnboarding` (`PUT /me/onboarding`), and shows a toast after Skip.
 *
 * @param props - The signed-in person, whether `/me` is fresh, and where the app is.
 * @param props.me - The signed-in person.
 * @param props.meConfirmed - Whether `me` came from the server during this page load (see `AppFrame`).
 * @param props.route - Where the app is: it opens only on the home screen.
 * @returns The welcome, closed unless every gate holds.
 */
export function Onboarding({
  me,
  meConfirmed,
  route,
}: {
  readonly me: MeResponse;
  readonly meConfirmed: boolean;
  readonly route: AppRoute;
}) {
  const t = useTranslations("app.onboarding");
  const more = useTranslations("app.more");
  const demoWords = useTranslations("app.demo");
  const demo = useDemoMode();
  // In the demo, each thing tried ticks with a toast wherever it's done (SITE-6).
  const onTried = useCallback(
    (id: DemoTry["id"]) => {
      // The try is already counted when this is called.
      const done = triedNow().size;
      toast(t("card.ticked", { step: t(`tries.${id}.title`) }), {
        description: t("card.detailDemo", { done, total: DEMO_TRIES.length }),
      });
    },
    [t],
  );
  useDemoTryWatch(demo, onTried);
  const stage = useOnboardingStage(me);
  const insecureNoticeOpen = useSyncExternalStore(
    subscribeInsecureContext,
    shouldShowInsecureContextNotice,
    noticeMayOpen,
  );
  const household = useHousehold();
  const pointsOn = usePointsOn();
  const mobile = useIsMobile();
  const setOnboarding = useSetOnboarding();
  // Where the focus goes once the welcome has closed, set by the way out taken: the card's heading takes it itself as
  // it shows, while after Skip, or the contributor's close, the screen's heading does.
  const focusAfterRef = useRef<"card" | "heading">("card");

  const { member } = me;
  const role = member?.role ?? null;
  // It waits for the household too, whose name the words carry, so they never show with a gap in them.
  const open =
    household.data !== undefined &&
    shouldOpenWelcome({ stage, confirmed: meConfirmed, role, insecureNoticeOpen, route });
  if (member === null) return null;

  const keys = welcomeKeys(member.role, { pointsOn, mobile, demo });
  const words = {
    name: member.name,
    household: household.data?.name ?? "",
    more: more("title"),
    startOver: demoWords("startOver"),
  };
  const start = () => {
    focusAfterRef.current = "card";
    // Asked before the write, which shows the card in the same render.
    requestCardFocus();
    setOnboarding("checklist");
  };
  const finish = () => {
    focusAfterRef.current = "heading";
    setOnboarding("done");
  };
  const skip = () => {
    finish();
    toast(t("hidden", { more: more("title") }), {
      action: {
        label: t("undo"),
        // The card comes back; Sonner returns the focus to where it was before it entered the toast.
        onClick: () => {
          setOnboarding("checklist");
        },
      },
    });
  };
  // NOTE: the screen's heading is found as the welcome closes, not before: the dialog keeps the page out of reach
  // while open, and Home and Photos each render their own `h1` inside the shell's <main>.
  const finalFocus = () =>
    focusAfterRef.current === "heading"
      ? document.querySelector<HTMLElement>("main h1")
      : // The card takes the focus itself once its steps have loaded (takeCardFocus); nothing to restore meanwhile.
        false;

  return (
    <OnboardingWelcome
      open={open}
      title={t(`welcome.${keys.title}`, words)}
      body={t(`welcome.${keys.body}`, words)}
      where={t(`welcome.${keys.where}`, words)}
      next={keys.next === null ? undefined : t(`welcome.${keys.next}`, words)}
      primary={t(`welcome.${keys.primary}`)}
      onPrimary={keys.skip ? start : finish}
      onDismiss={keys.skip ? start : finish}
      skip={
        keys.skip
          ? { label: t("welcome.skip"), later: t("welcome.later", words), onSkip: skip }
          : undefined
      }
      finalFocus={finalFocus}
    />
  );
}
