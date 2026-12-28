// getting-started.tsx: Home's Getting started card in the app: the signed-in person's first steps from the server,
// worded and pointed at their screens or the phone dialog, a toast as each ticks, and Hide and Close, which end it.
"use client";

import { nowInstant } from "@app/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { GettingStartedCard } from "@/components/getting-started-card";
import { PhoneSetupDialog } from "@/components/phone-setup-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { lanternHost } from "@/lib/host";
import { navigate } from "@/lib/navigation";
import { takeCardFocus, useSetOnboarding } from "@/lib/onboarding";
import { useOnboardingSteps, usePointsOn } from "@/lib/queries";
import { useDemoMode } from "@/lib/demo-mode";
import { isLoopbackHost, stepRows, tickedSteps, type TickBaseline } from "../../onboarding/steps";
import { DEMO_TRIES, useDemoTries } from "../../onboarding/demo-tries";

/**
 * The steps as last fetched during this page load, which each answer is compared with for the tick toasts. Kept here
 * rather than in the card, since Home, and the card with it, mounts again each time the person comes back from a
 * step's screen, which is when a step done there shows as done.
 */
let tickBaseline: TickBaseline | null = null;

/**
 * When this page loaded, near enough: before any first steps were fetched, since only the card, in this module, reads
 * them. An answer older than this was restored from the offline cache.
 */
const loadedAt = nowInstant().epochMilliseconds;

/**
 * The Getting started card (SET-7), shown by Home while the person's stage is `checklist`. It reads the steps only
 * while mounted, and shows nothing until they've loaded, or if they can't be, so it never flashes empty.
 *
 * Hide and Close both write `done`, which takes the card off Home at once (`useSetOnboarding` holds the stage in the
 * page), so the focus moves to Home's heading rather than being lost with the button. Hide's toast offers Undo, which
 * writes `checklist` again. When the welcome asked for it (`requestCardFocus`), the card's heading takes the focus
 * once it shows.
 *
 * The phone step's row opens the phone dialog from md up, and More → Notifications on a phone. The dialog gives the
 * focus back to the row as it closes, or to the card's heading if the step was the last and the row has gone; the row
 * is named outright, since a press doesn't focus a button in Safari or on an iPad, so Base UI's default, the element
 * focused as it opened, may be another. A step that turns done during the page load toasts, in sonner's polite live region; the
 * toasts happen only here, so never off Home (`tickedSteps`).
 *
 * Side effects: toasts each step ticked since the last answer fetched during this page load.
 *
 * @param props - Where the focus goes.
 * @param props.homeHeadingRef - Home's `h1`, which takes the focus once the card is gone.
 * @returns The card, or nothing while the steps load.
 */
export function GettingStarted({
  homeHeadingRef,
}: {
  readonly homeHeadingRef: RefObject<HTMLHeadingElement | null>;
}) {
  // The demo has no first steps to read; its visitor gets Things to try instead (SITE-6).
  return useDemoMode() ? (
    <ThingsToTry homeHeadingRef={homeHeadingRef} />
  ) : (
    <FirstSteps homeHeadingRef={homeHeadingRef} />
  );
}

/**
 * The browser demo's Things to try: the four tries as the card's rows, each ticked once its write succeeds this visit
 * (`demo-tries.ts`), with the demo's words, and Hide and Close as the real card has them.
 *
 * @param props - Where the focus goes once the card ends.
 * @param props.homeHeadingRef - Home's heading.
 * @returns The card.
 */
function ThingsToTry({
  homeHeadingRef,
}: {
  readonly homeHeadingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const t = useTranslations("app.onboarding");
  const more = useTranslations("app.more");
  const aisles = useTranslations("lists.aisles");
  const demo = useTranslations("app.demo");
  const tried = useDemoTries();
  const setOnboarding = useSetOnboarding();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takeCardFocus()) headingRef.current?.focus();
  }, []);
  const done = DEMO_TRIES.filter((entry) => tried.has(entry.id)).length;
  const end = () => {
    setOnboarding("done");
    homeHeadingRef.current?.focus();
  };
  return (
    <GettingStartedCard
      title={t("card.titleDemo")}
      detail={t("card.detailDemo", { done, total: DEMO_TRIES.length })}
      headingRef={headingRef}
      steps={DEMO_TRIES.map((entry) => ({
        key: entry.id,
        title: t(`tries.${entry.id}.title`),
        description: t(`tries.${entry.id}.description`, { aisle: aisles("dairy_eggs") }),
        icon: entry.icon,
        done: tried.has(entry.id),
        href: entry.href,
      }))}
      labels={{
        hide: t("card.hide"),
        hideName: t("card.hideLabelDemo"),
        toDo: t("card.toDo"),
        done: t("card.done"),
        allDoneTitle: t("card.allDoneTitleDemo"),
        allDoneText: t("card.allDoneTextDemo", { startOver: demo("startOver") }),
        close: t("card.close"),
      }}
      onNavigate={navigate}
      onHide={() => {
        end();
        toast(t("hidden", { more: more("title") }), {
          action: {
            label: t("undo"),
            onClick: () => {
              setOnboarding("checklist");
            },
          },
        });
      }}
      onClose={end}
    />
  );
}

/**
 * The real card: the signed-in person's first steps from the server.
 *
 * @param props - Where the focus goes once the card ends.
 * @param props.homeHeadingRef - Home's heading.
 * @returns The card, or nothing until the steps load.
 */
function FirstSteps({
  homeHeadingRef,
}: {
  readonly homeHeadingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const t = useTranslations("app.onboarding");
  const more = useTranslations("app.more");
  const notifications = useTranslations("app.notifications");
  const steps = useOnboardingSteps(true);
  const pointsOn = usePointsOn();
  const mobile = useIsMobile();
  const setOnboarding = useSetOnboarding();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  // The phone step's row, as its press gives it, for the dialog to give the focus back to.
  const phoneRowRef = useRef<HTMLElement | null>(null);
  // NOTE: the request is taken as the card mounts, before the steps may have loaded, and kept here until the heading
  // exists. Set only when taken, so Strict Mode's second run of the effect, which finds it already taken, keeps it.
  const focusWantedRef = useRef(false);
  useEffect(() => {
    if (takeCardFocus()) focusWantedRef.current = true;
  }, []);
  const loaded = steps.data !== undefined;
  useEffect(() => {
    if (!loaded || !focusWantedRef.current) return;
    focusWantedRef.current = false;
    headingRef.current?.focus();
  }, [loaded]);
  const { data, dataUpdatedAt } = steps;
  // The update time is a dependency too: a refetch with the same answer keeps the data's identity, and the first one
  // fetched after a restored answer still has to set the baseline.
  useEffect(() => {
    if (data === undefined) return;
    const next = tickedSteps(tickBaseline, data, dataUpdatedAt >= loadedAt);
    tickBaseline = next.baseline;
    if (next.ticked.length === 0) return;
    const rows = stepRows(data, { pointsOn, mobile });
    const done = rows.filter((row) => row.done).length;
    for (const row of rows.filter(({ id }) => next.ticked.includes(id))) {
      toast(t("card.ticked", { step: t(`steps.${row.title}`) }), {
        description: t("card.tickedDetail", { done, total: rows.length }),
      });
    }
  }, [data, dataUpdatedAt, pointsOn, mobile, t]);

  if (steps.data === undefined) return null;
  const rows = stepRows(steps.data, { pointsOn, mobile });
  // A server answering only steps this bundle doesn't know leaves nothing to show.
  if (rows.length === 0) return null;
  const done = rows.filter((row) => row.done).length;
  // Read only once there are steps, which come from the browser's own fetch, so never while rendering on the server.
  // Inside the mobile app the page's own origin is the app's (`https://localhost`), so the household's server comes
  // from the host; the demo's host adds a path to its page's origin, which `origin` drops.
  const { origin, hostname } = new URL(lanternHost()?.baseUrl ?? window.location.origin);

  const end = () => {
    setOnboarding("done");
    homeHeadingRef.current?.focus();
  };
  return (
    <>
      <GettingStartedCard
        title={t("card.title")}
        detail={t("card.detail", { done, total: rows.length })}
        headingRef={headingRef}
        steps={rows.map((row) => ({
          key: row.id,
          title: t(`steps.${row.title}`),
          description: t(`steps.${row.description}`),
          icon: row.icon,
          done: row.done,
          ...(row.href === null
            ? {
                onSelect: (element: HTMLElement) => {
                  phoneRowRef.current = element;
                  setPhoneOpen(true);
                },
              }
            : { href: row.href }),
        }))}
        labels={{
          hide: t("card.hide"),
          hideName: t("card.hideLabel"),
          toDo: t("card.toDo"),
          done: t("card.done"),
          allDoneTitle: t("card.allDoneTitle"),
          allDoneText: t("card.allDoneText"),
          close: t("card.close"),
        }}
        onNavigate={navigate}
        onHide={() => {
          end();
          // The welcome's Skip shows this same toast (SET-6), so its words sit outside the card's.
          toast(t("hidden", { more: more("title") }), {
            action: {
              label: t("undo"),
              // NOTE: no focus move here. Sonner returns the focus to where it was before it entered the toast (Home's
              // h1, just above the card coming back) once the toast goes, and pulls back any focus moved while its
              // button still has it, so focusing the card's heading would be undone.
              onClick: () => {
                setOnboarding("checklist");
              },
            },
          });
        }}
        onClose={end}
      />
      <PhoneSetupDialog
        open={phoneOpen}
        onOpenChange={setPhoneOpen}
        finalFocus={() =>
          phoneRowRef.current?.isConnected === true ? phoneRowRef.current : headingRef.current
        }
        url={`${origin}/app`}
        labels={{
          title: t("phone.title"),
          description: t("phone.description"),
          code: t("phone.code"),
          address: t("phone.address", { address: `${origin}/app` }),
          loopback: isLoopbackHost(hostname) ? t("phone.loopback", { host: hostname }) : null,
          steps: [
            t("phone.steps.signIn"),
            t("phone.steps.iphone"),
            t("phone.steps.android"),
            t("phone.steps.notifications", {
              more: more("title"),
              notifications: more("notifications"),
              turnOn: notifications("turnOn"),
            }),
          ],
          close: t("phone.close"),
        }}
      />
    </>
  );
}
