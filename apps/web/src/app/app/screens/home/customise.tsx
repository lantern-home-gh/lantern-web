// customise.tsx: Customise on the app's Home: where Home draws its grid, an editing mode on Home itself; on a phone, a
// list of the cards in order, shown or hidden.

// The editing mode moves, resizes, hides, and scales the cards. Either way the layout is for all the member's devices,
// kept on the server, or for this device alone, kept in this browser.
"use client";

import {
  DASHBOARD_SCALE,
  apiFetch,
  dashboardSchema,
  layoutCards,
  type Dashboard,
  type DashboardCard,
  type DashboardEntry,
  type PlacedEntry,
} from "@app/shared";
import { PencilIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { sameArrangement } from "@/components/dashboard-arrange";
import { DashboardArranger } from "@/components/dashboard-arranger";
import { keepPlaces, phoneList, sameLayout } from "@/components/dashboard-edit";
import { DashboardEditor } from "@/components/dashboard-editor";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useApiMutation } from "@/lib/api-mutation";
import { reportEvent } from "@/lib/reports";
import { homeEvent } from "@/lib/report-events";
import { setDeviceArrangement, type DeviceLayout } from "./device-arrangement";

/** Where a layout is kept: on the server for every device the member signs in on, or on this device alone. */
type Scope = "everywhere" | "device";

/** A layout being edited, with its scale. */
interface Draft {
  readonly layout: PlacedEntry[];
  readonly scale: number;
}

/**
 * The server's writes of a member's own layout: PUT keeps it, DELETE drops it for the household's. Online only: a
 * layout isn't worth queueing, and the screens say so when a write fails.
 *
 * @returns The two mutations.
 */
function useLayoutWrites() {
  const save = useApiMutation(
    (input: { cards: DashboardEntry[]; scale?: number }, headers) =>
      apiFetch(dashboardSchema, "/me/dashboard", { method: "PUT", body: input, headers }),
    ["dashboard"],
  );
  const reset = useApiMutation(
    (_input: object, headers) =>
      apiFetch(dashboardSchema, "/me/dashboard", { method: "DELETE", headers }),
    ["dashboard"],
  );
  return { save, reset };
}

/**
 * What each choice starts from: the server's layout for all devices, and this device's own, or else what the server
 * gives, so a first layout for the device starts from what it shows.
 *
 * @param dashboard - The member's layout from the server.
 * @param device - Their layout on this device, or null.
 * @returns Each choice's layout and scale.
 */
function startingDrafts(dashboard: Dashboard, device: DeviceLayout | null): Record<Scope, Draft> {
  const everywhere = { layout: layoutCards(dashboard.cards), scale: dashboard.scale };
  return {
    everywhere,
    device: device === null ? everywhere : { layout: device.cards, scale: device.scale },
  };
}

/**
 * The note under the choice: where this layout shows.
 *
 * @param t - Customise's messages.
 * @param scope - The choice.
 * @param deviceOwn - Whether this device keeps its own.
 * @returns The words.
 */
function scopeNote(
  t: ReturnType<typeof useTranslations<"app.home.customise">>,
  scope: Scope,
  deviceOwn: boolean,
): string {
  if (scope === "device") return t("deviceNote");
  return deviceOwn ? t("everywhereNoteDeviceOwn") : t("everywhereNote");
}

/**
 * The Customise button. Where Home draws its grid it opens the editing mode in place (`onEdit`); on a phone it opens
 * the list (shown and order only), whose saves keep the wide layout's places for the cards it didn't change
 * (`keepPlaces`), so a phone never scrambles the desktop's layout. This device's layout is kept at once, offline too
 * (docs/decisions/1677-device-home.md).
 *
 * @param props - What Home shows now.
 * @param props.dashboard - The caller's layout from the server and whose it is.
 * @param props.device - Their layout on this device, or null for none.
 * @param props.memberId - The signed-in member, whom this device's layout is kept for.
 * @param props.budget - Whether This month can show for them (BUD-6); otherwise it's left out of the list, keeping the
 *   state it has.
 * @param props.onEdit - Opens the editing mode on Home; none where Home stacks its cards, which opens the list.
 */
export function CustomiseHome({
  dashboard,
  device,
  memberId,
  budget,
  onEdit,
}: {
  readonly dashboard: Dashboard;
  readonly device: DeviceLayout | null;
  readonly memberId: string;
  readonly budget: boolean;
  readonly onEdit?: () => void;
}) {
  const t = useTranslations("app.home.customise");
  const cards = useTranslations("app.home.cards");
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<Scope>("everywhere");
  const start = startingDrafts(dashboard, device);
  const startLists: Record<Scope, DashboardEntry[]> = {
    everywhere: phoneList(start.everywhere.layout),
    device: phoneList(start.device.layout),
  };
  const [lists, setLists] = useState(startLists);
  const list = lists[scope];
  const { save, reset } = useLayoutWrites();
  const busy = save.isPending || reset.isPending;
  const close = () => {
    setOpen(false);
  };
  const keepOnDevice = (entries: readonly DashboardEntry[] | null) => {
    setDeviceArrangement(memberId, entries);
    close();
  };
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          if (onEdit !== undefined) {
            onEdit();
            return;
          }
          // Opens on the layout this device shows: its own when it has one.
          setScope(device === null ? "everywhere" : "device");
          setLists(startLists);
          save.reset();
          reset.reset();
          setOpen(true);
        }}
      >
        <PencilIcon data-icon="inline-start" />
        {t("button")}
      </Button>
      <ResponsiveDialog open={open} onOpenChange={setOpen} className="sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="text-title">{t("title")}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{t("description")}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <SegmentedControl
              label={t("scope")}
              value={scope}
              onValueChange={setScope}
              options={[
                { value: "everywhere", label: t("everywhere") },
                { value: "device", label: t("device") },
              ]}
              className="w-full *:flex-1"
            />
            <p className="text-body text-text-muted">{scopeNote(t, scope, device !== null)}</p>
          </div>
          <DashboardArranger
            label={t("list")}
            entries={budget ? list : list.filter((entry) => entry.card !== "budget")}
            nameOf={(card) => cards(card)}
            labels={{
              show: (name) => t("show", { name }),
              up: (name) => t("up", { name }),
              down: (name) => t("down", { name }),
            }}
            onChange={(next) => {
              setLists({
                ...lists,
                [scope]: budget
                  ? next
                  : [...next, ...list.filter((entry) => entry.card === "budget")],
              });
            }}
          />
          {scope === "everywhere" && (save.isError || reset.isError) && (
            <p role="alert" className="text-body text-member-coral-ink">
              {t("failed")}
            </p>
          )}
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          {scope === "device" && device !== null && (
            <Button
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => {
                keepOnDevice(null);
              }}
            >
              {t("deviceReset")}
            </Button>
          )}
          {scope === "everywhere" && dashboard.source === "member" && (
            <Button
              variant="ghost"
              className="sm:mr-auto"
              pending={reset.isPending}
              disabled={busy}
              onClick={() => {
                reset.mutate({}, { onSuccess: close });
              }}
            >
              {t("reset")}
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            {t("cancel")}
          </Button>
          <Button
            pending={save.isPending}
            disabled={busy || sameArrangement(list, startLists[scope])}
            onClick={() => {
              // The wide layout's places stay for every card the list didn't move or show; the scale stays as kept.
              const kept = keepPlaces(list, start[scope].layout);
              reportEvent(homeEvent(scope === "device" ? "this-device" : "all", kept));
              if (scope === "device") keepOnDevice(kept);
              else save.mutate({ cards: kept }, { onSuccess: close });
            }}
          >
            {t("save")}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialog>
    </>
  );
}

/**
 * Home's editing mode (DASH-2, #1800), in place of its grid: above it the choice of all devices or this one, the
 * scale's slider, and Save, Cancel, and the way back to the household's or the member's usual layout; below it the
 * `DashboardEditor`. Each choice keeps its own draft, starting from its own layout. Cancel leaves everything as it was.
 *
 * @param props - What Home shows now, and how to draw its cards.
 * @param props.dashboard - The caller's layout from the server and whose it is.
 * @param props.device - Their layout on this device, or null for none.
 * @param props.memberId - The signed-in member, whom this device's layout is kept for.
 * @param props.cards - The cards this person can have on Home, which the editor lays out; the others keep their
 *   entries as they are.
 * @param props.render - What a card shows, as Home draws it.
 * @param props.onDone - Ends the editing mode, after a save or Cancel.
 */
export function HomeLayoutEditor({
  dashboard,
  device,
  memberId,
  cards,
  render,
  onDone,
}: {
  readonly dashboard: Dashboard;
  readonly device: DeviceLayout | null;
  readonly memberId: string;
  readonly cards: ReadonlySet<DashboardCard>;
  readonly render: (card: DashboardCard) => ReactNode;
  readonly onDone: () => void;
}) {
  const t = useTranslations("app.home.customise");
  const names = useTranslations("app.home.cards");
  // Read once as the editor opens: a refetch of the dashboard or a change notice while editing changes neither the
  // draft nor what Save compares it with (#1824).
  const [start] = useState(() => startingDrafts(dashboard, device));
  // Opens on the layout this device shows: its own when it has one.
  const [scope, setScope] = useState<Scope>(device === null ? "everywhere" : "device");
  const [drafts, setDrafts] = useState(start);
  const draft = drafts[scope];
  const { save, reset } = useLayoutWrites();
  const busy = save.isPending || reset.isPending;
  const change = (next: Partial<Draft>) => {
    setDrafts({ ...drafts, [scope]: { ...draft, ...next } });
  };
  const unchanged =
    sameLayout(draft.layout, start[scope].layout) && draft.scale === start[scope].scale;
  return (
    <section aria-label={t("title")} className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex min-w-60 flex-col gap-1.5">
            <SegmentedControl
              label={t("scope")}
              value={scope}
              onValueChange={setScope}
              options={[
                { value: "everywhere", label: t("everywhere") },
                { value: "device", label: t("device") },
              ]}
            />
            <p className="text-caption text-text-muted">{scopeNote(t, scope, device !== null)}</p>
          </div>
          <div className="flex min-w-60 flex-1 items-center gap-3">
            <span aria-hidden className="text-body font-semibold">
              {t("scale")}
            </span>
            <Slider
              thumbLabel={t("scale")}
              valueText={(value) => t("scaleValue", { value })}
              min={DASHBOARD_SCALE.min}
              max={DASHBOARD_SCALE.max}
              step={DASHBOARD_SCALE.step}
              value={draft.scale}
              onValueChange={(value: number | readonly number[]) => {
                change({ scale: typeof value === "number" ? value : (value[0] ?? draft.scale) });
              }}
              className="max-w-80"
            />
            <span className="w-12 text-body font-semibold tabular-nums">
              {t("scaleValue", { value: draft.scale })}
            </span>
          </div>
        </div>
        <p className="text-body text-text-muted">{t("editHint")}</p>
        {scope === "everywhere" && (save.isError || reset.isError) && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("failed")}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {scope === "device" && device !== null && (
            <Button
              variant="ghost"
              onClick={() => {
                setDeviceArrangement(memberId, null);
                onDone();
              }}
            >
              {t("deviceReset")}
            </Button>
          )}
          {scope === "everywhere" && dashboard.source === "member" && (
            <Button
              variant="ghost"
              pending={reset.isPending}
              disabled={busy}
              onClick={() => {
                reset.mutate({}, { onSuccess: onDone });
              }}
            >
              {t("reset")}
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="outline" onClick={onDone}>
            {t("cancel")}
          </Button>
          <Button
            pending={save.isPending}
            disabled={busy || unchanged}
            onClick={() => {
              reportEvent(homeEvent(scope === "device" ? "this-device" : "all", draft.layout));
              if (scope === "device") {
                setDeviceArrangement(memberId, draft.layout, draft.scale);
                onDone();
              } else {
                save.mutate({ cards: draft.layout, scale: draft.scale }, { onSuccess: onDone });
              }
            }}
          >
            {t("save")}
          </Button>
        </div>
      </div>
      <DashboardEditor
        layout={draft.layout.filter((entry) => cards.has(entry.card))}
        scale={draft.scale}
        render={render}
        nameOf={(card) => names(card)}
        labels={{
          grid: t("list"),
          handle: (name) => t("handle", { name }),
          show: (name) => t("show", { name }),
          hidden: t("hidden"),
          place: (values) => t("place", values),
        }}
        onChange={(layout) => {
          // The cards this person can't have keep their entries as they are.
          const edited = new Map(layout.map((entry) => [entry.card, entry]));
          change({ layout: draft.layout.map((entry) => edited.get(entry.card) ?? entry) });
        }}
      />
    </section>
  );
}
