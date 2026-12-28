// home.tsx: Home, the dashboard: the day's main features as cards, in the arrangement the signed-in member made for this
// device or for all of theirs, or the household's. The app opens on it, under a greeting.
"use client";

import {
  DASHBOARD_CARDS,
  DASHBOARD_SCALE,
  layoutCards,
  type DashboardCard as Card,
  type MeResponse,
} from "@app/shared";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { DashboardGrid, useGridShown } from "@/components/dashboard";
import { LoadingPanels } from "@/components/loading-skeletons";
import { Flyby, useFlyby, useTapsOn, useTypedFlyby } from "@/components/flyby";
import { HolidayAmbience } from "@/components/holiday-ambience";
import { useHolidayMode } from "@/lib/holiday-mode";
import type { Surface } from "@/lib/navigation";
import { useOnboardingStage } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import { useAiStatus, useDashboard, usePointsOn } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { useBudgetOn, usePlanOffers } from "@/lib/plan";
import { AgendaCard } from "./agenda-card";
import { BudgetCard } from "./budget-card";
import { homeArrangement, partOfDay, shownCards, showsGettingStarted } from "./cards";
import { ChoresCard } from "./chores-card";
import { CountdownsCard } from "./countdowns-card";
import { CustomiseHome, HomeLayoutEditor } from "./customise";
import { useDeviceLayout } from "./device-arrangement";
import { GettingStarted } from "./getting-started";
import { GroceryCard } from "./grocery-card";
import { MealsCard } from "./meals-card";
import { PhotosCard } from "./photos-card";
import { QuickAdd, quickAddKinds } from "./quick-add";
import { TodosCard } from "./todos-card";

/**
 * Home: the shown cards of the caller's layout, each at its place and size on the grid at the layout's scale (DASH-2),
 * each opening its screen; in the app, led by the Getting started card while the person's first run is at it (SET-7).
 *
 * @param props - The surface, and on the app the signed-in person.
 * @param props.surface - The app, under a greeting, or a display, whose header already names the day.
 * @param props.me - The signed-in person, whom the greeting names.
 * @param props.meConfirmed - On the app, whether `me` came from the server during this page load, which Getting
 *   started waits for.
 * @param props.memberIds - The members a display shows, or null (and on the app) for everyone.
 * @param props.canEdit - Whether list writes, such as checking a to-do, go through at once; on the app, anyone who
 *   sees the to-dos may.
 * @param props.requestPin - On a display without that right, asks for a PIN first.
 * @param props.quickAdd - Whether to offer the quick add button; a display nobody touches turns it off (#864).
 */
export function HomeScreen({
  surface,
  me,
  meConfirmed = false,
  memberIds = null,
  canEdit = true,
  requestPin,
  quickAdd = true,
}: {
  readonly surface: Surface;
  readonly me?: MeResponse;
  readonly meConfirmed?: boolean;
  readonly memberIds?: readonly string[] | null;
  readonly canEdit?: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly quickAdd?: boolean;
}) {
  const t = useTranslations("app.home");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const now = useNow(timeZone);
  const dashboard = useDashboard();
  // In the app, the member's arrangement for this device comes first, kept in this browser (#1677); a display's own is
  // in its settings, which the server answers with.
  const memberId = surface === "app" ? me?.member?.id : undefined;
  const deviceLayout = useDeviceLayout(memberId);
  const device = deviceLayout?.cards ?? null;
  // Otherwise the arrangement read, kept through a failed refetch; the default only when there is none to show, offline
  // too. Each card is placed: the server's already are, and `layoutCards` keeps them as they are.
  const arranged = device ?? homeArrangement(dashboard.data, dashboard.isError, dashboard.isPaused);
  const cards = useMemo(
    () => (arranged === undefined ? undefined : layoutCards(arranged)),
    [arranged],
  );
  const scale = deviceLayout?.scale ?? dashboard.data?.scale ?? DASHBOARD_SCALE.initial;
  const name = me?.member?.name;
  const part = partOfDay(now.hour);
  // Rewards join the choice while points are on (RWD-8).
  const pointsOn = usePointsOn();
  const role = me?.member?.role;
  // Import with AI joins the choice in the app while AI is on (AI-1).
  const aiOn =
    useAiStatus(surface === "app" && (role === "admin" || role === "adult")).data?.enabled === true;
  const kinds = quickAddKinds(surface, role, pointsOn, aiOn);
  // This month is the app's alone, for adults and admins while the budget is on (BUD-6); never a display's.
  const budgetOn = useBudgetOn() && surface === "app" && (role === "admin" || role === "adult");
  // The photos card only where the plan offers photos (HOST-1).
  const photosOn = usePlanOffers("photos");
  // The holiday mode's effect (THM-5) moves over Home alone in the app, the screen people glance at; a display's shell
  // draws its own over every tab.
  const holiday = useHolidayMode();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The holiday's fly-by in the app (THM-5): three taps on the greeting, or the holiday's word typed outside a field.
  // A display's shell sends its own, from the clock.
  const appHoliday = surface === "app" ? holiday : null;
  const flyby = useFlyby(appHoliday, true);
  useTapsOn(headingRef, appHoliday === null ? undefined : flyby.tap);
  useTypedFlyby(appHoliday, flyby.send);
  // Customise edits Home in place where it draws its grid (#1800); a phone keeps the list.
  const [gridRef, gridShown] = useGridShown();
  const [editing, setEditing] = useState(false);
  // Getting started (SET-7) leads Home in the app while the person is at it, once `/me` has come from the server
  // during this page load, so a stale offline cache never flashes it (showsGettingStarted).
  const stage = useOnboardingStage(surface === "app" ? me : undefined);
  // Each card's own component; a card added to DASHBOARD_CARDS needs one here before it builds.
  const render: Readonly<Record<Card, () => ReactNode>> = {
    agenda: () => <AgendaCard surface={surface} memberIds={memberIds} />,
    meals: () => <MealsCard surface={surface} memberIds={memberIds} />,
    grocery: () => <GroceryCard surface={surface} canEdit={canEdit} requestPin={requestPin} />,
    todos: () => (
      <TodosCard
        surface={surface}
        memberIds={memberIds}
        canEdit={canEdit}
        requestPin={requestPin}
        selfId={surface === "app" ? me?.member?.id : undefined}
      />
    ),
    countdowns: () => <CountdownsCard surface={surface} memberIds={memberIds} />,
    chores: () => (
      <ChoresCard
        surface={surface}
        memberIds={memberIds}
        role={surface === "app" ? me?.member?.role : undefined}
        selfId={surface === "app" ? me?.member?.id : undefined}
      />
    ),
    photos: () => <PhotosCard surface={surface} />,
    budget: () => <BudgetCard />,
  };
  return (
    // On a display Home scrolls within itself, under a header that stays, so the region takes the focus for keyboard
    // scrolling (WCAG 2.1.1).
    <div
      role="region"
      aria-label={t("title")}
      tabIndex={surface === "display" ? 0 : undefined}
      className={cn(
        "flex flex-col gap-4",
        surface === "display" &&
          "min-h-0 flex-1 overflow-y-auto rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
      )}
    >
      {appHoliday !== null && <HolidayAmbience holiday={appHoliday} surface="app" />}
      {flyby.flying && appHoliday !== null && <Flyby holiday={appHoliday} onDone={flyby.done} />}
      {surface === "app" && (
        <header className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col gap-0.5">
            {/* Takes the focus once Getting started is hidden or closed, so it isn't lost with the button. */}
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="rounded-sm text-date outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {name === undefined ? t("greetingNoName", { part }) : t("greeting", { part, name })}
            </h1>
            <p className="text-body font-semibold text-text-muted">
              {new Intl.DateTimeFormat(locale, {
                weekday: "long",
                month: "long",
                day: "numeric",
                timeZone,
              }).format(now.epochMilliseconds)}
            </p>
          </div>
          {/* A login without a member has no arrangement of its own to keep (DASH-2); with nothing read yet, as
              offline with an empty cache, there's none to start from. */}
          {dashboard.data !== undefined && memberId !== undefined && !editing && (
            <div className="ml-auto">
              <CustomiseHome
                dashboard={dashboard.data}
                device={deviceLayout}
                memberId={memberId}
                budget={budgetOn}
                onEdit={
                  gridShown
                    ? () => {
                        setEditing(true);
                      }
                    : undefined
                }
              />
            </div>
          )}
        </header>
      )}
      {/* Getting started is no card of the layout: it leads above the grid, full width, at its natural height. */}
      {showsGettingStarted(surface, stage, role, meConfirmed) && (
        <GettingStarted homeHeadingRef={headingRef} />
      )}
      {editing && dashboard.data !== undefined && memberId !== undefined && (
        <HomeLayoutEditor
          dashboard={dashboard.data}
          device={deviceLayout}
          memberId={memberId}
          // The cards this person can have, shown or not: the others keep their entries as they are.
          cards={
            new Set(
              shownCards(
                DASHBOARD_CARDS.map((card) => ({ card, visible: true })),
                role,
                budgetOn,
                photosOn,
              ),
            )
          }
          render={(card) => render[card]()}
          onDone={() => {
            setEditing(false);
          }}
        />
      )}
      {!editing && cards !== undefined && (
        <div ref={gridRef}>
          <DashboardGrid
            surface={surface}
            scale={scale}
            cards={shownCards(cards, me?.member?.role, budgetOn, photosOn).flatMap((card) => {
              const entry = cards.find((placed) => placed.card === card);
              return entry === undefined
                ? []
                : [
                    {
                      key: card,
                      node: render[card](),
                      place: {
                        column: entry.column,
                        row: entry.row,
                        width: entry.width,
                        height: entry.height,
                      },
                    },
                  ];
            })}
          />
        </div>
      )}
      {!editing && cards === undefined && <LoadingPanels label={t("loading")} />}
      {quickAdd && kinds.length > 0 && <QuickAdd surface={surface} kinds={kinds} />}
    </div>
  );
}
