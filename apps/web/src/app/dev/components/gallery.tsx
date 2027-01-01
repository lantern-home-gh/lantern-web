// gallery.tsx: the components gallery itself: a size picker for the four display sizes, and every component in a light
// and a dark frame. Screen issues add a section when they add a component (docs/design.md).
"use client";

import {
  type Buddy,
  BUDDIES,
  DASHBOARD_CARDS,
  DEFAULT_PUSH_PREFS,
  MEMBER_COLORS,
  THEME_CHOICES,
  Temporal,
  parseIngredientLines,
  sankeyFlows,
  type Accent,
  type ImmichAlbumChoice,
  type Ingredient,
  type Member,
  type DashboardEntry,
  type PlacedEntry,
  type BudgetIcon,
  type MemberColor,
  type Occurrence,
  type Photo,
  type RecipePhoto,
  type ScheduleForm,
  type ThemeChoice,
  screensaverSettingsSchema,
  type ScreensaverSettings,
  type StorageUsage,
  type ProductPair,
  type ProductSplit,
  type WaitingUpload,
  type BudgetMerchant,
  newUuidv7,
} from "@app/shared";
import {
  BugIcon,
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  EllipsisIcon,
  ImagesIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  LockIcon,
  MonitorIcon,
  PlusIcon,
  RssIcon,
  SmartphoneIcon,
  SunIcon,
  TrashIcon,
  UsersIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { BottomBar } from "@/components/bottom-bar";
import { Chip } from "@/components/chip";
import { ColorPicker } from "@/components/color-picker";
import { FloatingActionButton } from "@/components/floating-action-button";
import { FocusableButton } from "@/components/focusable-button";
import { IconButton } from "@/components/icon-button";
import { BuddyPicker } from "@/components/buddy-picker";
import { MemberAvatar } from "@/components/member-avatar";
import { CountdownChip } from "@/components/countdown-chip";
import { Crossfade } from "@/components/crossfade";
import { ChoreCard, type ChoreCardProps } from "@/components/chores/chore-card";
import { emptyChoreDraft, type ChoreDraft } from "@/components/chores/chore-draft";
import { ChoreForm } from "@/components/chores/chore-form";
import { ChoreColumn } from "@/components/chores/chore-column";
import { ANYONE_TAB, ColumnTabs } from "@/components/chores/column-tabs";
import { CELEBRATIONS, Celebration, type CelebrationKind } from "@/components/celebration";
import { Snowfall } from "@/components/snowfall";
import { Flyby } from "@/components/flyby";
import { MemberHeading } from "@/components/chores/member-heading";
import { MemberProgress } from "@/components/chores/member-progress";
import { AlbumChips } from "@/components/photos/album-chips";
import { PhotoGrid } from "@/components/photos/photo-grid";
import { DashboardSlideshow } from "@/components/photos/dashboard-slideshow";
import { PhotoTile } from "@/components/photos/photo-tile";
import { ImmichAlbumChooser } from "@/components/photos/immich-album-chooser";
import { LinkCard } from "@/components/links/link-card";
import { LoadingImage } from "@/components/loading-image";
import {
  LoadingCards,
  LoadingColumns,
  LoadingDays,
  LoadingLines,
  LoadingPanels,
  LoadingRows,
  LoadingTiles,
} from "@/components/loading-skeletons";
import { ListSyncRow } from "@/components/list-sync/list-sync-row";
import { BoxImportProgress } from "@/components/recipe-box/box-import-progress";
import { PhotoViewer, type ViewerPhoto } from "@/components/photos/photo-viewer";
import { ScreensaverCardView } from "@/components/photos/screensaver-card";
import { ScreensaverFields } from "@/components/photos/screensaver-fields";
import { RoutineCard } from "@/components/chores/routine-card";
import { HabitCard } from "@/components/chores/habit-card";
import { emptyHabitDraft, type HabitDraft } from "@/components/chores/habit-draft";
import { HabitForm } from "@/components/chores/habit-form";
import { emptyRoutineDraft, newStep, type RoutineDraft } from "@/components/chores/routine-draft";
import { RoutineForm } from "@/components/chores/routine-form";
import { SchedulePicker } from "@/components/chores/schedule-picker";
import { NumberStepper } from "@/components/number-stepper";
import { DashboardCard, DashboardGrid } from "@/components/dashboard";
import { DashboardArranger } from "@/components/dashboard-arranger";
import { DashboardEditor } from "@/components/dashboard-editor";
import { displayFrame } from "@/components/layout-preview";
import { LayoutSettings, type LayoutSettingsProps } from "@/components/layout-settings";
import { GettingStartedCard, type GettingStartedStep } from "@/components/getting-started-card";
import { DEMO_TRIES } from "@/app/app/onboarding/demo-tries";
import { PhoneSetupDialog } from "@/components/phone-setup-dialog";
import { OnboardingWelcome } from "@/components/onboarding-welcome";
import { HighLow, WeekAhead } from "@/components/week-ahead";
import { TonightsMeal } from "@/components/meals/tonights-meal";
import { MealsChip } from "@/components/meals/meals-chip";
import { TodaysMealsList, type TodaysMealsRow } from "@/components/meals/todays-meals-list";
import { TodaysTodosList, type TodaysTodoRow } from "@/components/todos/todays-todos-list";
import { ForecastSheet } from "@/components/forecast-sheet";
import { OfflineBadge } from "@/components/offline-badge";
import { UpdateNotice } from "@/components/update-notice";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { BoardColumns } from "@/components/board-columns";
import { LanternMark } from "@/components/lantern-mark";
import { CookLog } from "@/components/meals/cook-log";
import { ImportCorrectionDialog } from "@/components/meals/import-correction-dialog";
import { IngredientList } from "@/components/meals/ingredient-list";
import { RecipeRatings } from "@/components/meals/recipe-ratings";
import { MealCard } from "@/components/meals/meal-card";
import { RecipeCard } from "@/components/meals/recipe-card";
import { StepViewer } from "@/components/step-viewer";
import { ServingsStepper } from "@/components/meals/servings-stepper";
import { StepList } from "@/components/meals/step-list";
import { AddMealCell, WeekGrid } from "@/app/app/screens/meals/week-grid";
import { OnScreenKeyboard } from "@/components/on-screen-keyboard";
import { editFor, layoutFor, type KeyPress } from "@/lib/keyboard-edit";
import { CheckedSection } from "@/components/lists/checked-section";
import { ListColumn } from "@/components/lists/list-column";
import { CommentComposer } from "@/components/lists/comment-composer";
import { CommentThread, type ThreadComment } from "@/components/lists/comment-thread";
import { LinkPreviewCard } from "@/components/lists/link-preview-card";
import { ListItemRow } from "@/components/lists/list-item-row";
import { MovingRow } from "@/components/moving-row";
import { PicturePicker, type PictureValue } from "@/components/photos/picture-picker";
import { WhoDialog } from "@/components/who-dialog";
import { useLeaving } from "@/lib/use-leaving";
import { rowPeople } from "@/components/lists/row-people";
import { QuickAddRow } from "@/components/lists/quick-add-row";
import { SuggestionStrip } from "@/components/lists/suggestion-strip";
import { AlwaysBuyHereSwitch } from "@/components/lists/always-buy-here";
import { DuplicatePairs } from "@/components/lists/duplicate-pairs";
import { SplitNames } from "@/components/lists/split-names";
import { UploadQueue } from "@/components/photos/upload-queue";
import { StoreSelect } from "@/components/lists/store-select";
import { WeatherChip } from "@/components/weather-chip";
import { WeatherIcon } from "@/components/weather-icon";
import { ThemePicker } from "@/components/theme-picker";
import { WEATHER_KINDS } from "@/lib/weather";
import { MemberFilterChips } from "@/components/member-filter-chips";
import { NavList, NavRow } from "@/components/nav-row";
import { PullRefreshIndicator } from "@/components/pull-refresh-indicator";
import { EnvironmentBanner } from "@/components/environment-banner";
import { PinPad } from "@/components/pin-pad";
import { PlaceSearch } from "@/components/place-search";
import { QrCode } from "@/components/qr-code";
import { NavRail } from "@/components/nav-rail";
import { SegmentedControl } from "@/components/segmented-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ButtonGroup } from "@/components/ui/button-group";
import { ViewMenu } from "@/app/app/screens/calendar/view-menu";
import type { CalendarView } from "@/app/app/screens/calendar/views";
import { SelectField } from "@/components/select-field";
import { OrderedSelectField } from "@/components/ordered-select-field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TabBar } from "@/components/tab-bar";
import { TextField } from "@/components/text-field";
import { Badge } from "@/components/ui/badge";
import { Amount } from "@/components/amount";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { AgendaDay } from "@/components/calendar/agenda";
import { DayView } from "@/components/calendar/day-view";
import { MonthView } from "@/components/calendar/month-view";
import { ScheduleView } from "@/components/calendar/schedule-view";
import { WeekView } from "@/components/calendar/week-view";
import { MemberPicker } from "@/components/member-picker";
import { AccentPicker } from "@/components/accent-picker";
import { AppearancePicker } from "@/components/appearance-picker";
import { DateField } from "@/components/date-field";
import { TimeField } from "@/components/time-field";
import { Textarea } from "@/components/ui/textarea";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { LIST_CARD, SettingsSection } from "@/components/settings-section";
import { PlanNotice } from "@/components/plan-notice";
import { ReleaseNotice, ReleaseSheet } from "@/components/release-notice";
import { WhatsNewItems, WhatsNewSheet, type WhatsNewRelease } from "@/components/whats-new-sheet";
import { DemoStrip } from "@/components/demo-strip";
import { DialogPresence } from "@/components/dialog-presence";
import { StorageNotice, StorageUsageView } from "@/components/storage-usage";
import { PushDevice } from "@/components/push-device";
import { PushPrefsForm } from "@/components/push-prefs";
import { GoalProgress } from "@/components/rewards/goal-progress";
import { RewardCard } from "@/components/rewards/reward-card";
import { RecapCard } from "@/components/chores/recap-card";
import { PeriodPager } from "@/components/budget/period-pager";
import { AmountInput } from "@/components/budget/amount-input";
import { CategoryIcon } from "@/components/budget/category-icon";
import { IconPicker } from "@/components/budget/icon-picker";
import { UsedBar } from "@/components/budget/used-bar";
import { SplitControl, type SplitValue } from "@/components/budget/split-control";
import {
  BudgetSankey,
  foldSlices,
  IncomeExpensesChart,
  PaceChart,
  PlannedActualChart,
  RunningLeftOverChart,
  SpendingDonut,
} from "@/components/budget/budget-charts";
import { emptyRewardDraft, type RewardDraft } from "@/components/rewards/reward-draft";
import { RewardForm } from "@/components/rewards/reward-form";
import { StarBalance } from "@/components/rewards/star-balance";
import type { PushDeviceState } from "@/lib/push";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { ConfirmDialog } from "@/app/app/screens/family/dialogs";
import { BLANK_DRAFT, problemsOf, type RecipeDraft } from "@/app/app/screens/meals/recipes/editor";
import { PlanMenu } from "@/app/app/screens/meals/plan-actions";
import { PlanAheadControl } from "@/components/meals/plan-ahead-control";
import { previewLines, previewMerge } from "@/app/app/screens/meals/to-grocery";
import { GroceryPreviewList } from "@/app/app/screens/meals/to-grocery-dialog";
import { planMenuItems } from "@/app/app/screens/meals/plan-menu";
import { SlotRow } from "@/app/app/screens/meals/slots";
import { TemplateRow } from "@/app/app/screens/meals/templates";
import { CookMode } from "@/app/app/screens/meals/recipes/cook-mode";
import { MergeSuggestion } from "@/components/budget/merge-suggestion";
import { ReceiptSuggestions } from "@/components/budget/receipt-suggestions";
import { MerchantCombobox } from "@/components/budget/merchant-combobox";
import { QuickSpendRow } from "@/components/budget/quick-spend-row";
import { ReportsChoice } from "@/components/reports/reports-choice";
import { ReportsNotice } from "@/components/reports/reports-notice";
import { ScreenError } from "@/components/screen-error";
import { TieChooser } from "@/components/budget/tie-chooser";
import {
  merchantOptions,
  resolveTyped,
  spendRequest,
  startSpend,
} from "@/components/budget/spend-draft";
import { ProportionsEditor } from "@/components/budget/proportions-editor";
import type { ProportionRow } from "@/components/budget/proportions-draft";
import { paceLine } from "@/app/app/screens/home/budget-glance";
import { TodoAdd } from "@/app/app/screens/todos/todo-add";
import { TodoListChips, TodoListPanel } from "@/components/todos/list-picker";
import { PersonChips } from "@/components/todos/person-chips";
import { RecipeForm } from "@/app/app/screens/meals/recipes/recipe-form";
import { ImportOffNotice, RecipeLinkForm } from "@/app/app/screens/meals/recipes/recipe-import";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import type { ListView } from "@/lib/offline-lists";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";

/** The display sizes of DSP-6, plus a phone, as frame dimensions. */
const SIZES = {
  "1280x800": { width: 1280, height: 800 },
  "1920x1080": { width: 1920, height: 1080 },
  "2560x1440": { width: 2560, height: 1440 },
  "1080x1920": { width: 1080, height: 1920 },
  phone: { width: 390, height: 844 },
} as const;

type SizeKey = keyof typeof SIZES;

/** Sample members for the member-coloured components. Fixture data, not copy. */
const MEMBERS: { name: string; color: MemberColor; emoji: string | null }[] = [
  { name: "Alex", color: "coral", emoji: "🦊" },
  { name: "Bea", color: "sky", emoji: "🐼" },
  { name: "Cam", color: "sunflower", emoji: null },
  { name: "Dee", color: "lavender", emoji: "🐸" },
];

/** The gallery: size picker, then each component in both themes inside a frame of the chosen size. */
export function Gallery() {
  const t = useTranslations("gallery");
  const [size, setSize] = useState<SizeKey>("1280x800");
  // The display sizes render on the display surface (1.5 scale, 56 px targets; globals.css), as /display does.
  useEffect(() => {
    const root = document.documentElement;
    if (size === "phone") delete root.dataset.surface;
    else root.dataset.surface = "display";
    return () => {
      delete root.dataset.surface;
    };
  }, [size]);
  return (
    <main className="min-h-dvh bg-bg p-6 text-text">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-date">{t("title")}</h1>
        <SegmentedControl
          label={t("sizeLabel")}
          value={size}
          onValueChange={setSize}
          size="sm"
          options={(Object.keys(SIZES) as SizeKey[]).map((key) => ({
            value: key,
            label: key === "phone" ? t("phone") : key.replace("x", " × "),
          }))}
        />
      </header>
      <Frame {...SIZES[size]}>
        <div className="grid gap-8 p-8 lg:grid-cols-2">
          <ThemeFrame theme="light">
            <Sections />
          </ThemeFrame>
          <ThemeFrame theme="dark">
            <Sections />
          </ThemeFrame>
        </div>
      </Frame>
      <Toaster position="bottom-center" />
    </main>
  );
}

/**
 * A box as wide as the display, scaled down to fit the window so a 2560 px frame is still visible on a laptop.
 * Scaling is visual only; the layout inside runs at the real width. The frame is at least the display's height and
 * grows with its content rather than scrolling: axe reads the colours of clipped elements wrongly, and the width is
 * what layouts respond to.
 */
function Frame({
  width,
  height,
  children,
}: {
  width: number;
  height: number;
  children: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [innerHeight, setInnerHeight] = useState(height);
  useEffect(() => {
    const hostElement = hostRef.current;
    const innerElement = innerRef.current;
    if (hostElement === null || innerElement === null) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === hostElement) setScale(Math.min(1, entry.contentRect.width / width));
        else setInnerHeight(entry.contentRect.height);
      }
    });
    observer.observe(hostElement);
    observer.observe(innerElement);
    return () => {
      observer.disconnect();
    };
  }, [width]);
  return (
    <div ref={hostRef} data-testid="frame" data-size={`${String(width)}x${String(height)}`}>
      <div style={{ width: width * scale, height: innerHeight * scale }}>
        <div
          ref={innerRef}
          className="rounded-card bg-surface-muted shadow-card"
          style={{
            width,
            minHeight: height,
            transform: `scale(${String(scale)})`,
            transformOrigin: "top left",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** A panel rendered in one theme, whatever the page's theme: the tokens key off data-theme on any ancestor. */
function ThemeFrame({ theme, children }: { theme: "light" | "dark"; children: ReactNode }) {
  return (
    <div data-theme={theme} className="flex flex-col gap-10 rounded-card bg-bg p-6 text-text">
      {children}
    </div>
  );
}

/** A titled group of examples. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-title">{title}</h2>
      <div className="flex flex-wrap items-center gap-4">{children}</div>
    </section>
  );
}

/** The phone's bottom bar, static here: the usual tabs with a badge on Chores, and the contributor's two. */
function BottomBarDemo() {
  const [tab, setTab] = useState<"home" | "calendar" | "chores" | "lists" | "more">("home");
  const items = [
    { value: "home", label: "Home", icon: <LayoutDashboardIcon />, href: "#" },
    { value: "calendar", label: "Calendar", icon: <CalendarDaysIcon />, href: "#" },
    {
      value: "chores",
      label: "Chores",
      icon: <ClipboardCheckIcon />,
      href: "#",
      badge: { count: 2, label: "2 reward requests waiting" },
    },
    { value: "lists", label: "Lists", icon: <ListChecksIcon />, href: "#" },
    { value: "more", label: "More", icon: <EllipsisIcon />, href: "#", opensMenu: true },
  ] as const;
  return (
    <div className="flex w-full flex-col gap-4">
      <BottomBar
        label="Tabs"
        className="static w-full"
        items={items}
        value={tab}
        onSelect={setTab}
      />
      <BottomBar
        label="The contributor's tabs"
        className="static w-full"
        items={[
          { value: "photos", label: "Photos", icon: <ImagesIcon />, href: "#" },
          { value: "more", label: "More", icon: <EllipsisIcon />, href: "#", opensMenu: true },
        ]}
        value="photos"
        onSelect={() => undefined}
      />
    </div>
  );
}

/** Every component, once per state worth seeing. */
function Sections() {
  const t = useTranslations("gallery");
  const [filter, setFilter] = useState<Set<MemberColor>>(() => new Set(["coral", "sky"]));
  const [view, setView] = useState("week");
  const [menuView, setMenuView] = useState<CalendarView>("schedule");
  const [menuDays, setMenuDays] = useState(3);
  const [menuWeeks, setMenuWeeks] = useState(3);
  const [menuSplit, setMenuSplit] = useState(false);
  const [email, setEmail] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [zone, setZone] = useState("Europe/London");
  const [accent, setAccent] = useState<Accent>("blue");
  const [date, setDate] = useState("2026-10-14");
  const [clock, setClock] = useState("16:00");
  const [color, setColor] = useState<MemberColor>("sky");
  const [tab, setTab] = useState("calendar");
  const [visible, setVisible] = useState<ReadonlySet<string> | null>(null);
  const [forecastOpen, setForecastOpen] = useState(false);
  const [themeChoice, setThemeChoice] = useState<string>("linen");
  return (
    <>
      <Section title={t("sections.brand")}>
        {/* Lantern's mark (docs/decisions/337-brand.md): the classic one at sizes, the rounded one for favicons, and on
            the sidebar's tile. Brand colours, so it looks the same whatever the household's accent. */}
        <div className="flex flex-wrap items-end gap-6">
          <LanternMark size={96} label="Lantern" />
          <LanternMark size={48} />
          <LanternMark size={32} variant="rounded" />
          <span className="flex size-8 items-center justify-center rounded-lg bg-lantern">
            <LanternMark
              size={22}
              colors={{
                body: "var(--bg)",
                window: "var(--lantern)",
                flame: "var(--lantern-flame)",
              }}
            />
          </span>
          <span className="flex items-center gap-2">
            <LanternMark size={40} />
            <span className="text-wordmark">Lantern</span>
          </span>
        </div>
      </Section>
      <Section title={t("sections.type")}>
        <div className="flex flex-col gap-1">
          <p className="text-date">Sunday, October 12</p>
          <p className="text-title">Section title, 18 px extra-bold (27 on the display)</p>
          <p className="text-event">Event title, 13 px bold (19.5)</p>
          <p className="text-body font-semibold">Chips and buttons, 14 px semibold (21)</p>
          <p className="text-body">Body text, 14 px regular (21)</p>
          <p className="text-caption text-text-muted tabular-nums">
            Caption, 12 px muted (18); times in tabular figures: 10:00 – 11:30
          </p>
        </div>
      </Section>

      <Section title={t("sections.colors")}>
        {MEMBER_COLORS.map((swatch) => (
          <div
            key={swatch}
            className="flex h-10 min-w-32 items-center justify-between rounded-event px-3 text-caption font-semibold"
            style={{
              backgroundColor: `var(--member-${swatch}-fill)`,
              color: `var(--member-${swatch}-ink)`,
            }}
          >
            {swatch}
            <span
              className="size-5 rounded-full"
              style={{ backgroundColor: `var(--member-${swatch}-accent)` }}
            />
          </div>
        ))}
      </Section>

      <Section title={t("sections.buttons")}>
        <Button>Save</Button>
        <Button variant="secondary">Cancel</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">
          <TrashIcon data-icon="inline-start" />
          Delete
        </Button>
        <Button variant="link">Link</Button>
        <Button disabled>Disabled</Button>
        <FocusableButton disabled>Unavailable, still focusable</FocusableButton>
        <Button pending>Saving…</Button>
        <Button pending variant="outline" size="sm">
          <PlusIcon data-icon="inline-start" />
          Adding…
        </Button>
        <IconButton label="Adding" variant="outline" pending>
          <PlusIcon />
        </IconButton>
        <Button size="sm">Small, phones only</Button>
        <Button size="lg">Large</Button>
        <IconButton label="Add">
          <PlusIcon />
        </IconButton>
        <IconButton label="Add" variant="outline" size="sm">
          <PlusIcon />
        </IconButton>
        <IconButton label="Add" variant="default" size="lg">
          <PlusIcon />
        </IconButton>
        <IconButton label="Add, unavailable" variant="outline" focusableWhenDisabled disabled>
          <PlusIcon />
        </IconButton>
      </Section>

      <Section title={t("sections.fab")}>
        <FloatingActionButton label="Add event" className="static">
          <PlusIcon />
        </FloatingActionButton>
      </Section>

      <Section title={t("sections.bottomBar")}>
        <BottomBarDemo />
      </Section>

      <Section title={t("sections.avatars")}>
        {MEMBERS.map((member) => (
          <MemberAvatar key={member.name} {...member} />
        ))}
        <MemberAvatar name="Alex" color="coral" emoji="🦊" size="sm" />
        <MemberAvatar name="Cam" color="sunflower" size="lg" />
        <div className="flex flex-wrap gap-2">
          {MEMBER_COLORS.map((swatch) => (
            <MemberAvatar key={swatch} name={swatch} color={swatch} size="sm" />
          ))}
        </div>
      </Section>

      <Section title={t("sections.chips")}>
        {MEMBERS.map((member) => (
          <Chip
            key={member.name}
            pressed={filter.has(member.color)}
            onPressedChange={(pressed) => {
              setFilter((current) => {
                const next = new Set(current);
                if (pressed) next.add(member.color);
                else next.delete(member.color);
                return next;
              });
            }}
            leading={<MemberAvatar {...member} size="sm" decorative />}
            color={member.color}
          >
            {member.name}
          </Chip>
        ))}
        <Chip pressed={false} onPressedChange={() => undefined}>
          Groceries
        </Chip>
        <Chip pressed={true} onPressedChange={() => undefined}>
          Everyone
        </Chip>
        <Chip pressed={true} onPressedChange={() => undefined} disabled>
          Disabled
        </Chip>
        <Badge>+3 more</Badge>
        <Badge variant="secondary">12</Badge>
      </Section>

      <Section title={t("sections.segmented")}>
        <SegmentedControl
          label="View"
          value={view}
          onValueChange={setView}
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "multi", label: "Multi" },
            { value: "month", label: "Month" },
            { value: "schedule", label: "Schedule" },
          ]}
        />
      </Section>

      <Section title={t("sections.tabs")}>
        <TabsSample />
      </Section>

      <Section title={t("sections.menus")}>
        <ButtonGroup>
          <IconButton variant="outline" label="Previous week">
            <ChevronLeftIcon />
          </IconButton>
          <Button variant="outline">Today</Button>
          <IconButton variant="outline" label="Next week">
            <ChevronRightIcon />
          </IconButton>
        </ButtonGroup>
        <ViewMenu
          view={menuView}
          onViewChange={setMenuView}
          days={{ value: menuDays, options: [1, 3, 5, 7], onChange: setMenuDays }}
          weeks={{ value: menuWeeks, options: [2, 3, 4], onChange: setMenuWeeks }}
          split={{ value: menuSplit, onChange: setMenuSplit }}
        />
      </Section>

      <Section title={t("sections.fields")}>
        <div className="flex w-full max-w-md flex-col gap-6">
          <TextField
            label="Household name"
            description="Shown on the display's header."
            placeholder="The Parkers"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
          <TextField
            label="Email"
            type="email"
            defaultValue="not an email"
            error="Enter an email address."
          />
          <SelectField
            label="Time zone"
            description="Native select, styled like a text field."
            value={zone}
            onValueChange={setZone}
            options={[
              { value: "Europe/London", label: "Europe/London" },
              { value: "America/New_York", label: "America/New York" },
              { value: "Asia/Tokyo", label: "Asia/Tokyo" },
            ]}
          />
          <OrderedSelectSample />
          <SelectSample />
          <ColorPicker
            label="Colour"
            value={color}
            onValueChange={setColor}
            colorName={(name) => name}
          />
          <AccentPicker
            label="Accent colour"
            value={accent}
            onValueChange={setAccent}
            accentName={(name) => name}
          />
          <AppearancePicker
            label="Appearance"
            modeName={(mode) => mode.charAt(0).toUpperCase() + mode.slice(1)}
          />
          <ThemePicker
            label="Household theme"
            value={themeChoice}
            onValueChange={setThemeChoice}
            options={["auto", "seasonal", ...THEME_CHOICES].map((value) => ({
              value,
              label: value === "auto" ? "Follow the device" : value,
              theme:
                value === "auto" ? null : value === "seasonal" ? "autumn" : (value as ThemeChoice),
            }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <DateField
              label="Starts"
              value={date}
              onValueChange={setDate}
              weekStart={1}
              locale="en-GB"
              pickLabel="Choose the start date"
              clearLabel="Clear the start date"
            />
            <TimeField
              label="Start time"
              value={clock}
              onValueChange={setClock}
              locale="en-GB"
              hourCycle="h24"
              pickLabel="Times for the start"
              clearLabel="Clear the start time"
            />
          </div>
          <Field>
            <FieldLabel htmlFor="gallery-notes">Notes</FieldLabel>
            <Textarea id="gallery-notes" defaultValue="Bring the blue bag." />
          </Field>
          <Field orientation="horizontal">
            <FieldContent>
              {/* Base UI puts the id on the switch's hidden input, so the switch is named by aria-labelledby. */}
              <FieldLabel id="gallery-switch-label">Rewards</FieldLabel>
              <FieldDescription>Stars, the shop, and redemptions.</FieldDescription>
            </FieldContent>
            <Switch
              aria-labelledby="gallery-switch-label"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </Field>
          {/* An off switch beside the on one: its white thumb on the field, as on the design canvas. */}
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel id="gallery-switch-off-label">Meal planning</FieldLabel>
              <FieldDescription>Recipes and a plan for each week.</FieldDescription>
            </FieldContent>
            <Switch aria-labelledby="gallery-switch-off-label" defaultChecked={false} />
          </Field>
        </div>
      </Section>

      <Section title={t("sections.memberPicker")}>
        <MemberPickerSample />
      </Section>
      <Section title={t("sections.pinPad")}>
        <PinPadSample />
      </Section>
      <Section title={t("sections.environmentBanner")}>
        {/* Positioned in its frame here; on a page it is fixed to the top of the window. */}
        <div className="relative h-10 overflow-hidden rounded-card bg-bg">
          <EnvironmentBanner environment="dev" label="Dev environment" className="absolute" />
        </div>
      </Section>
      <Section title={t("sections.placeSearch")}>
        <PlaceSearch
          // The gallery answers from memory; nothing is fetched.
          search={(query) =>
            Promise.resolve(
              query.toLowerCase().startsWith("br")
                ? [
                    {
                      id: "2654675",
                      name: "Bristol",
                      label: "Bristol, England, United Kingdom",
                      lat: 51.45523,
                      lon: -2.59665,
                      timezone: "Europe/London",
                      countryCode: "GB",
                    },
                  ]
                : [],
            )
          }
          onPick={() => undefined}
          labels={{
            query: "Search for a place",
            hint: "Nothing is sent until you press Search.",
            search: "Search",
            searching: "Searching…",
            results: "Places",
            empty: "No places found.",
            unavailable: "Place search isn't available right now.",
          }}
        />
      </Section>
      <Section title={t("sections.qrCode")}>
        <QrCode value="geo:0,0?q=Town%20pool" label="Scan to open the location in maps" />
      </Section>
      <Section title={t("sections.calendar")}>
        <CalendarSample />
      </Section>
      <Section title={t("sections.keyboard")}>
        <KeyboardSample />
      </Section>
      <Section title={t("sections.recipes")}>
        <RecipesSample />
      </Section>
      <Section title={t("sections.recipeEditor")}>
        <RecipeFormSample />
      </Section>
      <Section title={t("sections.recipeImport")}>
        <RecipeImportSample />
      </Section>
      <Section title={t("sections.stepViewer")}>
        <StepSample />
      </Section>
      <Section title={t("sections.cookMode")}>
        <CookSample />
      </Section>
      <Section title={t("sections.todaysMeals")}>
        <TodaysMealsSample />
      </Section>
      <Section title={t("sections.todaysTodos")}>
        <TodaysTodosSample />
      </Section>
      <Section title={t("sections.toGrocery")}>
        <GrocerySample />
      </Section>
      <Section title={t("sections.planAhead")}>
        <PlanAheadSample />
      </Section>
      <Section title={t("sections.planMenu")}>
        <div className="flex flex-wrap gap-4">
          {/* In the app, for an adult; on a display without a PIN, each item behind a lock, on an empty week. */}
          <PlanMenu
            entries={planMenuItems("app", true, true)}
            templates={[{ id: "usual", name: "Usual week" }]}
            onSelect={() => undefined}
          />
          <PlanMenu
            entries={planMenuItems("display", false, false)}
            templates={[]}
            onSelect={() => undefined}
          />
        </div>
        {/* Manage templates' rows: one that may be deleted, and one that may only be renamed. */}
        <ul className="flex w-full max-w-xl flex-col divide-y divide-border">
          <TemplateRow
            name="Usual week"
            meals={9}
            onRename={() => undefined}
            onDelete={() => undefined}
          />
          <TemplateRow name="Half term" meals={1} onRename={() => undefined} />
        </ul>
        {/* Meal slots' rows: a default slot under its kind's name, and a hidden one of the household's own, last. */}
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <SlotRow
            name=""
            kindName="Breakfast"
            color="sunflower"
            visible
            first
            last={false}
            onName={() => undefined}
            onColor={() => undefined}
            onVisible={() => undefined}
            onMove={() => undefined}
          />
          <SlotRow
            name="Supper"
            kindName="Other"
            color="teal"
            visible={false}
            first={false}
            last
            onName={() => undefined}
            onColor={() => undefined}
            onVisible={() => undefined}
            onMove={() => undefined}
          />
        </div>
      </Section>
      <Section title={t("sections.meals")}>
        <MealsSample />
      </Section>
      <Section title={t("sections.amounts")}>
        <AmountsSample />
      </Section>
      <Section title={t("sections.lists")}>
        <ListsSample />
      </Section>
      <Section title={t("sections.comments")}>
        <CommentsSample />
      </Section>
      <Section title={t("sections.todos")}>
        <TodoPickerSample />
        <TodosSample />
      </Section>
      <Section title={t("sections.chores")}>
        <ChoresSample />
      </Section>
      <Section title={t("sections.columnTabs")}>
        <ColumnTabsSample />
      </Section>
      <Section title={t("sections.memberProgress")}>
        <MemberProgressSample />
      </Section>
      <Section title={t("sections.photos")}>
        <PhotosSample />
      </Section>
      <Section title={t("sections.loadingImage")}>
        <LoadingImageSample />
      </Section>
      <Section title={t("sections.loadingSkeletons")}>
        <LoadingSkeletonsSample />
      </Section>
      <Section title={t("sections.immichAlbumChooser")}>
        <ImmichAlbumChooserSample />
      </Section>
      <Section title={t("sections.listSyncRow")}>
        <ListSyncRowSample />
      </Section>
      <Section title={t("sections.linkCard")}>
        <LinkCardSample />
      </Section>
      <Section title={t("sections.boxImportProgress")}>
        <ul className="flex w-full max-w-lg flex-col divide-y">
          <BoxImportProgress
            title="From Mealie at mealie.local"
            status="12 of 40: 10 added, 2 skipped, 0 couldn't be read"
            read={12}
            total={40}
            failing={false}
          />
          <BoxImportProgress
            title="From Tandoor at recipes.local"
            status="Finished: 38 added, 2 skipped, 0 couldn't be read"
            read={40}
            total={0}
            failing={false}
          />
          <BoxImportProgress
            title="From Mealie at mealie.local"
            status="The service refused the token. Make a new one and enter it."
            read={0}
            total={0}
            failing
          />
        </ul>
      </Section>
      <Section title={t("sections.screensaverFields")}>
        <ScreensaverFieldsSample />
      </Section>
      <Section title={t("sections.screensaverCard")}>
        <ScreensaverCardSample />
      </Section>
      <Section title={t("sections.crossfade")}>
        <CrossfadeSample />
      </Section>
      <Section title={t("sections.storage")}>
        <StorageSample />
      </Section>
      <Section title={t("sections.release")}>
        <ReleaseSample />
      </Section>
      <Section title={t("sections.planNotice")}>
        <PlanNotice
          title="The budget comes with Lantern Full"
          upgrade={{ label: "Upgrade to Lantern Full", href: "#" }}
        >
          Monthly budgets, splits and balances, and bank statement imports need Lantern Full.
        </PlanNotice>
      </Section>
      <Section title={t("sections.whatsNew")}>
        <WhatsNewSample />
      </Section>
      <Section title={t("sections.demoStrip")}>
        {/* In the demo it sits in the app's top bar, beside the sidebar's button; here in a bar of its own. */}
        <div className="flex h-12 w-full max-w-lg items-center rounded-card border border-border px-3">
          <DemoStrip
            text="Demo: everything stays in this browser"
            shortText="Demo"
            startOverLabel="Start over"
            onStartOver={() => undefined}
            switchTo={{ label: "Wall display", onSwitch: () => undefined }}
          />
        </div>
      </Section>
      <Section title={t("sections.pushDevice")}>
        <PushDeviceSample />
      </Section>
      <Section title={t("sections.pushPrefs")}>
        <PushPrefsSample />
      </Section>
      <Section title={t("sections.rewards")}>
        <RewardsSample />
      </Section>
      <Section title={t("sections.recapCard")}>
        <RecapCardSample />
      </Section>
      <Section title={t("sections.periodPager")}>
        <PeriodPagerSample />
      </Section>
      <Section title={t("sections.usedBar")}>
        <div className="flex max-w-sm flex-col gap-3">
          <UsedBar ratio={0.42} over={false} label="Dining out, % used" percent="42%" />
          <UsedBar ratio={1.08} over label="Groceries, % used" percent="108%" />
          <UsedBar ratio={null} over={false} label="Gifts, % used" percent="" />
        </div>
      </Section>
      <Section title={t("sections.amountInput")}>
        <AmountInputSample />
      </Section>
      <Section title={t("sections.categoryIcons")}>
        <CategoryIconsSample />
      </Section>
      <Section title={t("sections.splitControl")}>
        <SplitControlSample />
      </Section>
      <Section title={t("sections.budgetCharts")}>
        <BudgetChartsSample />
      </Section>
      <Section title={t("sections.quickSpendRow")}>
        <QuickSpendSample />
      </Section>
      <Section title={t("sections.tieChooser")}>
        <TieChooserSample />
      </Section>
      <Section title={t("sections.merchantCombobox")}>
        <MerchantComboboxSample />
      </Section>
      <Section title={t("sections.reportsChoice")}>
        <ReportsSample />
      </Section>
      <Section title={t("sections.screenError")}>
        <ScreenError
          words={{
            title: "Something went wrong",
            body: "This screen ran into a problem. Try again, or reload Lantern.",
            retry: "Try again",
            reload: "Reload",
          }}
          onRetry={() => undefined}
          onReload={() => undefined}
        />
      </Section>
      <Section title={t("sections.reportsNotice")}>
        <div className="max-w-3xl">
          <ReportsNotice
            words={{ ...SAMPLE_REPORTS_WORDS, ...SAMPLE_REPORTS_NOTICE }}
            onAnswer={() => undefined}
          />
        </div>
      </Section>
      <Section title={t("sections.merchantProportions")}>
        <ProportionsSample />
      </Section>
      <Section title={t("sections.mergeSuggestion")}>
        <ul className="max-w-xl">
          <MergeSuggestion
            keep="Costco"
            merge="Costco Wholesale"
            words={{
              looksLike: "Costco Wholesale looks like Costco",
              merge: "Merge into Costco",
              notSame: "Not the same",
              notSameLabel: "Costco Wholesale and Costco aren't the same",
            }}
            onMerge={() => undefined}
            onNotSame={() => undefined}
          />
        </ul>
      </Section>
      <Section title={t("sections.receiptSuggestions")}>
        <div className="max-w-xl">
          <ReceiptSuggestions
            rows={[
              {
                key: "amount",
                field: "Amount",
                value: "$67.94",
                now: "$60.00",
                useLabel: "Use the receipt's amount",
              },
              {
                key: "parts",
                field: "Categories",
                value: "Groceries $52.10 · Household $15.84",
                now: "Groceries $60.00",
                useLabel: "Use the receipt's categories",
              },
            ]}
            words={{
              title: "The receipt says",
              now: (value) => `now ${value}`,
              use: "Use",
              useAll: "Use all",
              skip: "Skip",
              done: "The transaction matches the receipt.",
            }}
            onUse={() => undefined}
            onUseAll={() => undefined}
            onSkip={() => undefined}
          />
        </div>
      </Section>
      <Section title={t("sections.rewardForm")}>
        <RewardFormSample />
      </Section>
      <Section title={t("sections.habitCard")}>
        <HabitCardSample />
      </Section>
      <Section title={t("sections.habitForm")}>
        <HabitFormSample />
      </Section>
      <Section title={t("sections.celebration")}>
        <CelebrationSample />
      </Section>
      <Section title={t("sections.snowfall")}>
        {/* THM-5: winter's holiday snow, falling within the box rather than over the gallery. */}
        <div className="relative h-48 w-full max-w-sm overflow-hidden rounded-card border border-border bg-bg">
          <Snowfall flakes={16} contained />
        </div>
      </Section>
      <Section title={t("sections.flyby")}>
        <FlybySample />
      </Section>
      <Section title={t("sections.pictures")}>
        <PictureSample />
      </Section>
      <Section title={t("sections.buddies")}>
        <BuddySample />
      </Section>
      <Section title={t("sections.completing")}>
        <CompletingSample />
        <WhoDidItSample />
      </Section>
      <Section title={t("sections.routineForm")}>
        <RoutineFormSample />
      </Section>
      <Section title={t("sections.routineCard")}>
        <RoutineCardsSample />
      </Section>
      <Section title={t("sections.choreForm")}>
        <ChoreFormSample />
      </Section>
      <Section title={t("sections.schedulePicker")}>
        <SchedulePickerSample />
      </Section>
      <Section title={t("sections.numberStepper")}>
        <NumberStepperSample />
      </Section>
      <Section title={t("sections.dashboardArranger")}>
        <ArrangerSample />
      </Section>
      <Section title={t("sections.dashboardEditor")}>
        <EditorSample />
        <LayoutSettingsSample />
      </Section>
      <Section title={t("sections.dashboard")}>
        {/* Home's cards (DASH-1) on the 12-column grid (DASH-2), each at its place and size, stacked in reading order
            when the section is narrower than 48rem: a long one, one with a count, and one that opens nothing, as a
            display's countdowns. */}
        <div className="w-full">
          <DashboardGrid
            cards={[
              {
                key: "agenda",
                place: { column: 1, row: 1, width: 4, height: 6 },
                node: <AgendaCardSample />,
              },
              {
                key: "meals",
                place: { column: 5, row: 1, width: 4, height: 3 },
                node: (
                  <DashboardCard title="Meals" href="#meals">
                    <TonightsMeal
                      label="Tonight"
                      title="Lemon roast chicken"
                      thumbUrl={null}
                      others="Breakfast: Porridge · Lunch: Leek soup"
                      cook={{
                        label: "Cook",
                        onCook: () => {
                          toast("Cook mode opens");
                        },
                      }}
                      recipe={{
                        label: "Recipe",
                        href: "#recipe",
                        onOpen: () => {
                          toast("The recipe opens");
                        },
                      }}
                    />
                  </DashboardCard>
                ),
              },
              {
                key: "grocery",
                place: { column: 9, row: 1, width: 4, height: 3 },
                node: (
                  <DashboardCard title="Grocery" detail="12 items" href="#grocery">
                    <p className="text-body text-text-muted">Milk · Eggs · Sourdough · Bananas</p>
                  </DashboardCard>
                ),
              },
              {
                key: "countdowns",
                place: { column: 5, row: 4, width: 4, height: 2 },
                node: (
                  <DashboardCard title="Countdowns">
                    <p className="text-body">🎂 Leo’s birthday in 9 days</p>
                  </DashboardCard>
                ),
              },
              // The photos card: a slideshow of recently added photos with their captions, and one with no photos yet.
              {
                key: "photo",
                place: { column: 9, row: 4, width: 4, height: 4 },
                node: (
                  <DashboardCard title="Photos" href="#photos">
                    <DashboardSlideshow photos={SLIDESHOW_SAMPLE} label="Recent photos" />
                  </DashboardCard>
                ),
              },
              {
                key: "no-photos",
                place: { column: 5, row: 6, width: 4, height: 2 },
                node: (
                  <DashboardCard title="Photos" href="#photos">
                    <p className="text-body text-text-muted">No photos yet</p>
                  </DashboardCard>
                ),
              },
            ]}
          />
        </div>
      </Section>
      <Section title={t("sections.gettingStarted")}>
        <GettingStartedSample />
        <PhoneSetupSample />
        <OnboardingWelcomeSample />
      </Section>
      <Section title={t("sections.suggestions")}>
        <div className="flex w-full flex-col gap-2">
          {/* Checked items to put back, then products to add (LST-10). */}
          <SuggestionStrip
            label="Suggestions"
            suggestions={[
              { id: "salt", text: "Salt", kind: "back" },
              { id: "saffron", text: "Saffron", kind: "back" },
              { id: "salmon", text: "Smoked salmon", kind: "product" },
            ]}
            pickLabel={(text, kind) =>
              kind === "back" ? `Put ${text} back on the list` : `Add ${text}`
            }
            onPick={(id, kind) => {
              toast(kind === "back" ? `Back on the list: ${id}` : `Added: ${id}`);
            }}
          />
          {/* With no matches the strip shows nothing at all. */}
          <SuggestionStrip
            label="Suggestions"
            suggestions={[]}
            pickLabel={(text) => text}
            onPick={() => undefined}
          />
        </div>
      </Section>
      <Section title={t("sections.productStores")}>
        <ProductStoresSample />
      </Section>
      <Section title={t("sections.duplicatePairs")}>
        <DuplicatePairsSample />
      </Section>
      <Section title={t("sections.splitNames")}>
        <SplitNamesSample />
      </Section>
      <Section title={t("sections.uploadQueue")}>
        <UploadQueueSample />
      </Section>
      <Section title={t("sections.navigation")}>
        <div className="flex w-full flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <CountdownChip emoji="🏖️" text="Beach in 12 days" onClick={() => undefined} />
            <CountdownChip emoji={null} text="Leo's birthday tomorrow" onClick={() => undefined} />
          </div>
          {/* Today's meals: tonight's dinner, the day's first meal without one, and in portrait the icon and count. */}
          <div className="flex flex-wrap gap-2">
            <MealsChip
              text="Tonight: Lemon roast chicken"
              count={3}
              label="Tonight: Lemon roast chicken, 3 meals today"
              onClick={() => undefined}
            />
            <MealsChip
              text="Breakfast: Porridge +1"
              count={2}
              label="Breakfast: Porridge +1, 2 meals today"
              onClick={() => undefined}
            />
            <div data-orientation="portrait">
              <MealsChip
                text="Tonight: Lemon roast chicken"
                count={3}
                label="Tonight: Lemon roast chicken, 3 meals today"
                onClick={() => undefined}
              />
            </div>
          </div>
          <UpdateNotice text="Lantern was updated" action="Reload" onReload={() => undefined} />
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              toast.error("A change made offline to “Picnic” couldn't be saved.", {
                description: "It was changed or deleted elsewhere in the meantime.",
              });
            }}
          >
            Show a notice
          </Button>
          <div className="flex flex-wrap gap-2">
            <OfflineBadge label="Offline" />
            <OfflineBadge label="Offline · 3 waiting" />
            <OfflineBadge kind="waiting" label="2 changes waiting" />
            <OfflineBadge kind="signIn" label="Sign in to send 2 changes" />
          </div>
          <div className="flex flex-wrap gap-2">
            <WeatherChip
              kind="lightRain"
              isDay
              temperature="9°"
              label="Weather: 9°C, light rain; opens the forecast"
              onClick={() => {
                setForecastOpen(true);
              }}
            />
            <WeatherChip
              kind="clear"
              isDay={false}
              temperature="-3°"
              label="Weather: -3°C, clear"
              stale
              onClick={() => {
                setForecastOpen(true);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            {WEATHER_KINDS.map((kind) => (
              <WeatherIcon key={kind} kind={kind} isDay className="size-6" />
            ))}
            {WEATHER_KINDS.slice(0, 2).map((kind) => (
              <WeatherIcon key={`${kind}-night`} kind={kind} isDay={false} className="size-6" />
            ))}
          </div>
          <ForecastSheet
            open={forecastOpen}
            onOpenChange={setForecastOpen}
            title="Forecast"
            description="Bristol, England, United Kingdom"
            days={[
              {
                key: "1",
                name: "Today",
                kind: "lightRain",
                condition: "Light rain",
                high: "14°",
                low: "9°",
                rain: "97% rain",
              },
              {
                key: "2",
                name: "Tuesday",
                kind: "partlyCloudy",
                condition: "Partly cloudy",
                high: "13°",
                low: "9°",
                rain: "20% rain",
              },
              {
                key: "3",
                name: "Wednesday",
                kind: "rain",
                condition: "Rain",
                high: "11°",
                low: "7°",
                rain: "53% rain",
              },
              {
                key: "4",
                name: "Thursday",
                kind: "clear",
                condition: "Clear",
                high: "14°",
                low: "8°",
                rain: null,
              },
              {
                key: "5",
                name: "Friday",
                kind: "thunderstorm",
                condition: "Thunderstorm",
                high: "14°",
                low: "8°",
                rain: "86% rain",
              },
            ]}
            sunrise="Sunrise 07:41"
            sunset="Sunset 18:09"
            credit="Weather data by Open-Meteo.com"
          />
          <MemberFilterChips
            label="Members"
            members={MEMBERS.map((member) => ({
              id: member.name,
              name: member.name,
              color: member.color,
              avatarEmoji: member.emoji,
            }))}
            visible={visible}
            onToggle={(id) => {
              setVisible((current) => {
                const next = new Set(current ?? MEMBERS.map((member) => member.name));
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next.size === MEMBERS.length ? null : next;
              });
            }}
          />
          {/* A portrait display's header: the avatars alone. */}
          <div data-orientation="portrait">
            <MemberFilterChips
              label="Members"
              avatarsWhenNarrow
              members={MEMBERS.map((member) => ({
                id: member.name,
                name: member.name,
                color: member.color,
                avatarEmoji: member.emoji,
              }))}
              visible={visible}
              onToggle={() => undefined}
            />
          </div>
          <NavList aria-label="Settings">
            <NavRow
              href="#"
              onNavigate={() => undefined}
              leading={<UsersIcon />}
              description="Members, colours, and PINs"
            >
              Family
            </NavRow>
            <NavRow
              href="https://example.org/feedback?version=1.0.0&surface=app"
              external
              leading={<BugIcon />}
              description="Opens Lantern Home's form in a new tab"
            >
              Report a bug
            </NavRow>
            <NavRow onClick={() => undefined}>Sign out</NavRow>
          </NavList>
          {/* Pull down to refresh's indicator: part way, past the threshold, and refreshing. */}
          <div className="grid grid-cols-3 gap-4">
            <PullRefreshIndicator
              distance={40}
              band={40}
              pulling
              refreshing={false}
              threshold={72}
              announcement=""
              reducedMotion={false}
              springMs={300}
              className="rounded-card border bg-bg"
            />
            <PullRefreshIndicator
              distance={80}
              band={80}
              pulling
              refreshing={false}
              threshold={72}
              label="Release to refresh"
              announcement=""
              reducedMotion={false}
              springMs={300}
              className="rounded-card border bg-bg"
            />
            <PullRefreshIndicator
              distance={72}
              band={64}
              pulling={false}
              refreshing
              threshold={72}
              announcement=""
              reducedMotion={false}
              springMs={300}
              className="rounded-card border bg-bg"
            />
          </div>
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MonitorIcon />
              </EmptyMedia>
              <EmptyTitle>
                <h3>Add a display or kiosk</h3>
              </EmptyTitle>
              <EmptyDescription>Pair a screen the whole family sees.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button>Pair a display</Button>
            </EmptyContent>
          </Empty>
          <SettingsSection title="PIN" description="Alex has a PIN.">
            <ConfirmSample />
          </SettingsSection>
          {/* A delete button in a card, where its tint sits on the surface rather than the page (axe checks both). */}
          <SettingsSection title="Swimming" description="Deleting a calendar takes its events.">
            <Button variant="destructive">
              <TrashIcon data-icon="inline-start" />
              Delete
            </Button>
          </SettingsSection>
          <ul aria-label="Backups" className={LIST_CARD}>
            <Item className="rounded-none" render={<li />}>
              <ItemContent>
                <ItemTitle className="text-sm">14 Oct 2026, 03:00</ItemTitle>
                <ItemDescription>Backup</ItemDescription>
              </ItemContent>
              <ItemActions className="text-caption text-text-muted">1.2 MB</ItemActions>
            </Item>
          </ul>
          <TabBar
            label="Tabs"
            className="static"
            value={tab}
            onSelect={setTab}
            items={[
              { value: "calendar", label: "Calendar", icon: <CalendarDaysIcon />, href: "#" },
              { value: "more", label: "More", icon: <EllipsisIcon />, href: "#" },
            ]}
          />
          <NavRail
            label="Sections"
            className="h-80"
            value={tab}
            onSelect={setTab}
            items={[
              { value: "calendar", label: "Calendar", icon: <CalendarDaysIcon />, href: "#" },
              { value: "more", label: "More", icon: <EllipsisIcon />, href: "#" },
            ]}
            footer={
              <IconButton label="Settings" variant="ghost" size="lg" disabled>
                <LockIcon />
              </IconButton>
            }
          />
        </div>
      </Section>

      <Section title={t("sections.overlays")}>
        <Dialog>
          <DialogTrigger render={<Button variant="outline" />}>Open dialog</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete this event?</DialogTitle>
              <DialogDescription>It disappears from every display and phone.</DialogDescription>
            </DialogHeader>
            <DialogFooter showCloseButton>
              <Button variant="destructive">Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Sheet>
          <SheetTrigger render={<Button variant="outline" />}>Open bottom sheet</SheetTrigger>
          <SheetContent side="bottom">
            <SheetHeader>
              <SheetTitle>Dentist</SheetTitle>
              <SheetDescription>Tuesday 14:30 to 15:00, with Alex.</SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>
        <ResponsiveSample />
        <PresenceSample />
        <Button variant="ghost">
          <SunIcon data-icon="inline-start" />
          With an icon
        </Button>
      </Section>
    </>
  );
}

/** The confirm dialog (shadcn's AlertDialog) behind a button. */
function ConfirmSample() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        Remove PIN
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Remove Alex's PIN?"
        description="Alex will need a new one to unlock a display."
        confirmLabel="Remove"
        onConfirm={() => Promise.resolve()}
      />
    </>
  );
}

/** A dialog mounted only while it's open, as each record's editor is, which a DialogPresence lets animate out. */
function PresenceSample() {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setEditing("Milk");
        }}
      >
        Open a dialog mounted while open
      </Button>
      <DialogPresence>
        {editing !== null && (
          <ResponsiveDialog
            open
            onOpenChange={() => {
              setEditing(null);
            }}
          >
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>Edit {editing}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                It leaves the page once its exit has played.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <ResponsiveDialogFooter>
              <Button
                className="flex-1"
                onClick={() => {
                  setEditing(null);
                }}
              >
                Save
              </Button>
            </ResponsiveDialogFooter>
          </ResponsiveDialog>
        )}
      </DialogPresence>
    </>
  );
}

/** The responsive dialog: a card here from md up, a bottom drawer on a phone, with a choice-card radio group. */
function ResponsiveSample() {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState("this");
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open responsive dialog
      </Button>
      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Edit repeating event</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>Which repeats should change?</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <RadioGroup
            value={scope}
            onValueChange={(value: string) => {
              setScope(value);
            }}
            aria-label="Which repeats should change?"
          >
            {["This event only", "This and following events", "All events"].map((label, index) => (
              <FieldLabel key={label} htmlFor={`gallery-scope-${String(index)}`}>
                <Field orientation="horizontal">
                  <RadioGroupItem value={String(index)} id={`gallery-scope-${String(index)}`} />
                  <FieldTitle>{label}</FieldTitle>
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <Button
            className="flex-1"
            onClick={() => {
              setOpen(false);
            }}
          >
            Save
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialog>
    </>
  );
}

/**
 * The recipe box's parts: a rated card with Lantern's placeholder and a favourite star, one never made without a star
 * (as a child sees it), the ratings (a half-star average, each member's, and one's own to set), the servings stepper
 * scaling a few ingredients (with a section and a line without an amount), a method in two sections numbered straight
 * through, a Made it log with a note and an entry no one is named for, and the question after a corrected import.
 */
function RecipesSample() {
  const [servings, setServings] = useState(4);
  const [rating, setRating] = useState<number | null>(4);
  const [importCorrectionOpen, setImportCorrectionOpen] = useState(false);
  const line = (fields: Partial<Ingredient>): Ingredient => ({
    text: "",
    qty: null,
    qtyMax: null,
    unit: null,
    name: "",
    note: null,
    section: null,
    productId: null,
    ...fields,
  });
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="grid w-full max-w-xl grid-cols-2 gap-4">
        <RecipeCard
          title="Lemon roast chicken"
          href="#lemon-roast-chicken"
          onOpen={() => undefined}
          thumbUrl={null}
          meta="recipes.example.com · 1 h 35 min · Serves 4"
          rating={4.5}
          ratingLabel="Rated 4.7 out of 5 by 3 people"
          made="Last made 2 weeks ago"
          tags={["dinner", "sunday"]}
          favorite
          favoriteLabel="Favourite: Lemon roast chicken"
          onFavoriteChange={() => undefined}
        />
        <RecipeCard
          title="Chickpea curry"
          href="#chickpea-curry"
          onOpen={() => undefined}
          thumbUrl={null}
          meta="35 min · Serves 4"
          made="Not made yet"
          tags={["vegan"]}
          favorite={false}
          favoriteLabel="Favourite: Chickpea curry"
        />
      </div>
      <RecipeRatings
        stars={4.5}
        averageLabel="Rated 4.3 out of 5 by 3 people"
        summary="4.3 from 3"
        rows={[
          {
            memberId: "alex",
            name: "Alex",
            color: "teal",
            emoji: null,
            photoUrl: null,
            buddy: null,
            stars: 5,
          },
          {
            memberId: "sam",
            name: "Sam",
            color: "coral",
            emoji: null,
            photoUrl: null,
            buddy: null,
            stars: 4,
          },
          {
            memberId: "maya",
            name: "Maya",
            color: "sunflower",
            emoji: null,
            photoUrl: null,
            buddy: "frog",
            stars: rating ?? 4,
          },
        ]}
        rowsLabel="Who rated it"
        rowLabel={(row) => `${row.name} rated it ${String(row.stars)} out of 5`}
        own={{
          value: rating,
          label: "Your rating",
          starLabel: (stars) => (stars === 1 ? "1 star" : `${String(stars)} stars`),
          onChange: setRating,
        }}
      />
      {/* FB-5: asked after a corrected import's save, shown here as it opens. */}
      <ImportCorrectionDialog
        open={importCorrectionOpen}
        onOpenChange={setImportCorrectionOpen}
        read={{
          title: "15 Minute Lemon Caper Cod",
          ingredientLines: ["15 Minute Lemon Caper Cod", "2 cod fillets"],
          steps: ["Our favourite weeknight fish.", "Sear the cod."],
        }}
        saved={{
          title: "Lemon Caper Cod",
          ingredientLines: ["2 cod fillets"],
          steps: ["Sear the cod."],
        }}
        note=""
        onNoteChange={() => undefined}
        onSend={() => undefined}
        sending={false}
        offline={false}
        failure={null}
      />
      <Button
        variant="outline"
        onClick={() => {
          setImportCorrectionOpen(true);
        }}
      >
        Open the import correction question
      </Button>
      <div className="flex w-full max-w-md flex-col gap-3">
        <ServingsStepper value={servings} onChange={setServings} />
        <IngredientList
          factor={servings / 4}
          ingredients={[
            line({ text: "200 g plain flour", qty: 200, unit: "g", name: "plain flour" }),
            line({ text: "2 eggs", qty: 2, name: "eggs" }),
            line({ text: "Salt to taste", name: "salt" }),
            line({
              text: "300 ml milk",
              qty: 300,
              unit: "ml",
              name: "milk",
              section: "For the batter",
            }),
          ]}
        />
      </div>
      <div className="w-full max-w-xl">
        <StepList
          steps={[
            { text: "Heat the oven to 220 °C." },
            { text: "Whisk the flour, eggs, and milk.", section: "For the batter" },
            { text: "Rest the batter for 30 minutes.", section: "For the batter" },
          ]}
        />
      </div>
      <div className="w-full max-w-md">
        <CookLog
          cooks={[
            {
              id: "cook-1",
              date: Temporal.PlainDate.from("2032-02-08"),
              note: "Twenty minutes uncovered at the end for crispy skin.",
              memberId: "jo",
              createdAt: Temporal.Instant.from("2032-02-08T19:30:00Z"),
            },
            {
              id: "cook-2",
              date: Temporal.PlainDate.from("2032-01-12"),
              note: null,
              memberId: null,
              createdAt: Temporal.Instant.from("2032-01-12T19:00:00Z"),
            },
          ]}
          label="History"
          formatDate={(cook) =>
            cook.date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric" })
          }
          recordedBy={(cook) => (cook.memberId === null ? null : "Jo")}
          removeLabel={(cook) => `Remove ${cook.date.toString()}`}
          onRemove={() => undefined}
        />
      </div>
    </div>
  );
}

/**
 * The step viewer at a first, a middle (in a section), and a last step with a finish button, the last in the large
 * type a portrait display's cook mode uses; the first one pages through them.
 */
function StepSample() {
  const steps = [
    { text: "Heat the oven to 200 °C. Pat the chicken dry and sit it in a roasting tin." },
    { text: "Push the lemons and garlic into the cavity.", section: "Prepare the chicken" },
    { text: "Whisk the flour into the tin's juices, add the stock, and simmer.", section: "Gravy" },
  ];
  const [index, setIndex] = useState(0);
  return (
    <div className="grid w-full gap-8 lg:grid-cols-3">
      <StepViewer steps={steps} index={index} onIndexChange={setIndex} />
      <StepViewer steps={steps} index={1} onIndexChange={() => undefined} />
      <StepViewer
        steps={steps}
        index={2}
        onIndexChange={() => undefined}
        finish={{ label: "Done", onFinish: () => undefined }}
        large
      />
    </div>
  );
}

/** Cook mode over the canvas's chicken, from a button: the ingredients in two sections, the steps in three. */
function CookSample() {
  const [open, setOpen] = useState(false);
  const [servings, setServings] = useState(4);
  const recipe = {
    id: "gallery-cook",
    title: "Lemon roast chicken",
    servings: 4,
    totalMinutes: 95,
    sourceUrl: "https://recipes.example.com/lemon-roast-chicken",
    sourceHost: "recipes.example.com",
    ingredients: parseIngredientLines([
      "1.6 kg whole chicken",
      "2 lemons, halved",
      "4 cloves garlic, bashed",
      "For the gravy:",
      "1 tbsp plain flour",
      "300 ml chicken stock",
    ]),
    steps: [
      { text: "Heat the oven to 200 °C. Pat the chicken dry and sit it in a roasting tin." },
      { text: "Push the lemons and garlic into the cavity.", section: "Prepare the chicken" },
      { text: "Roast for 1 hour 20 minutes, then rest for 15 minutes.", section: "Roast" },
      {
        text: "Whisk the flour into the tin's juices, add the stock, and simmer.",
        section: "Gravy",
      },
    ],
  };
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        Open cook mode
      </Button>
      <CookMode
        surface="app"
        recipe={recipe}
        servings={servings}
        onServingsChange={setServings}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

/** The Today panel's to-dos: one overdue in coral, two due today, one at a time. */
function TodaysTodosSample() {
  const rows: TodaysTodoRow[] = [
    {
      id: "plumber",
      text: "Call the plumber",
      list: "House",
      color: "teal",
      chip: { text: "Overdue: Yesterday", overdue: true },
    },
    { id: "dentist", text: "Book the dentist", list: "Errands", color: "sunflower", chip: null },
    {
      id: "cleaning",
      text: "Pick up the dry cleaning",
      list: "Errands",
      color: "sunflower",
      chip: { text: "17:30", overdue: false },
    },
  ];
  return (
    <div className="w-full max-w-xs rounded-card border bg-card p-3">
      <TodaysTodosList rows={rows} />
    </div>
  );
}

/** Today's meals as the header's dialog lists them, with Open recipe, and as the Today panel does, without. */
function TodaysMealsSample() {
  const rows: TodaysMealsRow[] = [
    {
      id: "breakfast",
      name: "Breakfast",
      tonight: false,
      meals: [{ id: "1", title: "Porridge", recipeId: null }],
    },
    {
      id: "lunch",
      name: "Lunch",
      tonight: false,
      meals: [
        { id: "2", title: "Leek soup", recipeId: "soup" },
        { id: "3", title: "Sandwiches at school", recipeId: null },
      ],
    },
    {
      id: "dinner",
      name: "Dinner",
      tonight: true,
      meals: [{ id: "4", title: "Lemon roast chicken", recipeId: "chicken" }],
    },
  ];
  return (
    <div className="grid w-full max-w-3xl gap-8 sm:grid-cols-2">
      <TodaysMealsList
        rows={rows}
        tonightLabel="Tonight"
        openLabel="Open recipe"
        onOpenRecipe={() => undefined}
      />
      <div className="rounded-card border bg-card p-3">
        <TodaysMealsList rows={rows} tonightLabel="Tonight" />
      </div>
    </div>
  );
}

/**
 * Adding meals to groceries: two recipes' milk adding to the milk already on the list, salt (a staple) unticked, and
 * the line a week without recipes shows.
 */
function GrocerySample() {
  const recipes = [
    {
      id: "pancakes",
      title: "Pancakes",
      servings: 4,
      ingredients: parseIngredientLines(["300 ml milk", "2 eggs", "Salt"]),
    },
    {
      id: "porridge",
      title: "Porridge",
      servings: 2,
      ingredients: parseIngredientLines(["200 ml milk", "80 g oats"]),
    },
  ];
  const lines = previewLines(recipes.map((recipe) => ({ recipe, factor: 1 })));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(lines.filter((line) => !line.staple).map((line) => line.key)),
  );
  const preview = previewMerge(
    lines,
    ticked,
    [{ id: "milk", text: "Milk", quantity: 1, unit: "l" }],
    "metric",
  );
  return (
    <div className="grid w-full gap-8 lg:grid-cols-2">
      <GroceryPreviewList
        lines={lines}
        ticked={ticked}
        onTickedChange={(key, on) => {
          setTicked((current) => {
            const next = new Set(current);
            if (on) next.add(key);
            else next.delete(key);
            return next;
          });
        }}
        fates={preview.fates}
      />
      <GroceryPreviewList
        lines={[]}
        ticked={new Set()}
        onTickedChange={() => undefined}
        fates={new Map()}
      />
    </div>
  );
}

/**
 * Adding a recipe from a link: the form ready, waiting on a slow site, and after a site refused it (with the offer to
 * type it in); and the line above the editor while import is off, as an admin and as an adult sees it.
 */
function RecipeImportSample() {
  const [link, setLink] = useState("https://kitchen.example.com/lemon-roast-chicken/");
  const form = (pending: boolean, failure: "forbidden" | null) => (
    <RecipeLinkForm
      link={link}
      onLinkChange={setLink}
      onImport={() => undefined}
      pending={pending}
      failure={failure}
      offline={false}
      onManual={() => undefined}
    />
  );
  return (
    <div className="grid w-full gap-8 xl:grid-cols-3">
      {form(false, null)}
      {form(true, null)}
      {form(false, "forbidden")}
      <ImportOffNotice isAdmin />
      <ImportOffNotice isAdmin={false} />
    </div>
  );
}

/**
 * The recipe editor's form: a blank one showing its title check and an empty cover photo, and one filled in, with a
 * section in its ingredients, their preview, and a cover photo with Replace and Remove.
 */
function RecipeFormSample() {
  const [blank, setBlank] = useState<RecipeDraft>(BLANK_DRAFT);
  // One of Lantern's own icons stands in for a recipe photo.
  const [photo, setPhoto] = useState<RecipePhoto | null>({
    id: "gallery-photo",
    displayUrl: "/icons/icon-512.png",
    thumbUrl: "/icons/icon-192.png",
    width: 192,
    height: 192,
  });
  const [filled, setFilled] = useState<RecipeDraft>({
    ...BLANK_DRAFT,
    title: "Pancakes",
    sourceUrl: "https://recipes.example.com/pancakes",
    prepMinutes: "10",
    cookMinutes: "20",
    totalMinutes: "30",
    ingredients: "200 g plain flour\n2 eggs\n300 ml milk\nFor the topping:\n2 tbsp maple syrup",
    steps:
      "Whisk the flour, eggs, and milk.\nFry in a hot pan.\nTo serve:\nDrizzle with the syrup.",
    tags: "breakfast, weekend",
    favorite: true,
  });
  return (
    <div className="grid w-full gap-8 xl:grid-cols-2">
      <RecipeForm
        draft={blank}
        onChange={(change) => {
          setBlank((current) => ({ ...current, ...change }));
        }}
        problems={problemsOf(blank)}
        photo={null}
        onPhotoChange={() => undefined}
      />
      <RecipeForm
        draft={filled}
        onChange={(change) => {
          setFilled((current) => ({ ...current, ...change }));
        }}
        problems={{}}
        photo={photo}
        onPhotoChange={setPhoto}
      />
    </div>
  );
}

/** Amounts with their units as one piece: the recipe column's and the list pill's, a range, a bare count, a unit alone. */
function AmountsSample() {
  const amounts = ["400\u00a0ml", "2–3\u00a0cloves", "½\u00a0cup", "6", "pinch"];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-4 text-body">
        {amounts.map((text) => (
          <Amount key={text} text={text} variant="column" />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {amounts.map((text) => (
          <Amount key={text} text={text} variant="pill" />
        ))}
      </div>
    </div>
  );
}

/**
 * Meal cards in each state (a recipe without a photo, free text with members, a deleted recipe, one waiting, one that
 * opens its editor), and two rows of a week: the grid's slot labels, today's tinted column, a cell with two meals, a
 * recipe for four members in the narrowest column, whose avatars wrap inside the card (#412), and the empty cells' "+".
 */
function MealsSample() {
  const days = Array.from({ length: 7 }, (_, index) =>
    Temporal.PlainDate.from("2032-02-09").add({ days: index }),
  );
  const slot = (
    id: string,
    kind: "breakfast" | "dinner",
    color: MemberColor,
    sortOrder: number,
  ) => ({
    id,
    kind,
    name: null,
    color,
    sortOrder,
    visible: true,
  });
  const entry = (id: string, date: string, slotId: string, freeText: string) => ({
    id,
    date: Temporal.PlainDate.from(date),
    slotId,
    recipe: null,
    freeText,
    notes: null,
    memberIds: [],
  });
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="grid w-full max-w-xl grid-cols-2 gap-2">
        <MealCard title="Lemon roast chicken" thumbUrl={null} />
        <MealCard title="Sandwiches" members={[{ name: "Bea", color: "sky", emoji: "🐼" }]} />
        <MealCard title="Spaghetti bolognese" thumbUrl={null} deleted />
        <MealCard title="Chocolate chip cookies" thumbUrl={null} pending />
        <MealCard title="Leftovers" onSelect={() => undefined} />
      </div>
      {/* The week is at least 56rem wide; it scrolls inside its panel, as it does on the screen. */}
      <div
        role="region"
        aria-label="Meals week sample"
        tabIndex={0}
        className="w-full overflow-x-auto"
      >
        <WeekGrid
          label="Meals, 9–15 Feb 2032"
          days={days}
          today={Temporal.PlainDate.from("2032-02-11")}
          slots={[
            slot("breakfast", "breakfast", "sunflower", 0),
            slot("dinner", "dinner", "coral", 1),
          ]}
          cells={
            new Map([
              ["2032-02-09/breakfast", [entry("pancakes", "2032-02-09", "breakfast", "Pancakes")]],
              ["2032-02-10/breakfast", [entry("porridge", "2032-02-10", "breakfast", "Porridge")]],
              [
                "2032-02-11/dinner",
                [
                  entry("curry", "2032-02-11", "dinner", "Chickpea curry"),
                  entry("rice", "2032-02-11", "dinner", "Rice"),
                ],
              ],
            ])
          }
          locale="en-GB"
          timeZone="Europe/London"
          slotName={(row) => (row.kind === "breakfast" ? "Breakfast" : "Dinner")}
          card={(meal) =>
            meal.id === "porridge" ? (
              // A recipe for the whole family, which once ran past the card's edge.
              <MealCard
                key={meal.id}
                title={meal.freeText}
                thumbUrl={null}
                members={MEMBERS.map((member) => ({
                  name: member.name,
                  color: member.color,
                  emoji: member.emoji,
                }))}
              />
            ) : (
              <MealCard key={meal.id} title={meal.freeText} />
            )
          }
          empty={(day, row) => (
            <AddMealCell label={`Add ${row.kind} on ${day.toString()}`} onClick={() => undefined} />
          )}
        />
      </div>
    </div>
  );
}

/**
 * The display's keyboard, typing into a line of text above it: both pages, shift on by itself at the start.
 */
function KeyboardSample() {
  const [text, setText] = useState("");
  const [shift, setShift] = useState(true);
  const [page, setPage] = useState<"letters" | "symbols">("letters");
  const press = (key: KeyPress) => {
    const edit = editFor(
      { value: text, start: text.length, end: text.length, multiline: false },
      key,
    );
    if (edit.kind !== "replace") return;
    const next = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    setText(next);
    setShift(next === "");
  };
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="min-h-6 text-body" aria-live="polite">
        {text === "" ? "Type with the keys below" : text}
      </p>
      <OnScreenKeyboard
        layout={layoutFor("en-GB")}
        page={page}
        shift={shift}
        labels={{
          keyboard: "Keyboard",
          shift: "Shift",
          backspace: "Backspace",
          space: "Space",
          enter: "Enter",
          hide: "Hide the keyboard",
          symbols: "?123",
          letters: "ABC",
        }}
        onKey={press}
        onShift={() => {
          setShift((current) => !current);
        }}
        onPage={setPage}
        onHide={() => {
          setText("");
        }}
      />
    </div>
  );
}

/**
 * Two list columns on the board: a grocery list with aisle headings, an amount, an assignee, a row for one store, a
 * row waiting for the server, a disabled row, and its checked section open; and an empty list, waiting itself, with quick add off.
 */
function ListsSample() {
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(["Apples"]));
  const [added, setAdded] = useState<string[]>([]);
  const row = (text: string, extra: Partial<ComponentProps<typeof ListItemRow>> = {}) => (
    <ListItemRow
      key={text}
      text={text}
      color="lime"
      checked={checked.has(text)}
      onCheckedChange={(next) => {
        setChecked((current) => {
          const copy = new Set(current);
          if (next) copy.add(text);
          else copy.delete(text);
          return copy;
        });
      }}
      {...extra}
    />
  );
  const unchecked = [
    "Bananas",
    "Milk",
    "Diced tomatoes",
    "Paper towels",
    "Sourdough",
    ...added,
  ].filter((text) => !checked.has(text));
  return (
    <BoardColumns className="w-full">
      <ListColumn
        id="gallery-grocery"
        name="Grocery"
        icon="🛒"
        color="lime"
        count={unchecked.length}
        countLabel={`${String(unchecked.length)} left`}
      >
        <QuickAddRow
          className="p-2.5 pb-1.5"
          inputId="gallery-grocery-add"
          label="Add an item to Grocery"
          placeholder="Add item"
          addLabel="Add"
          onAdd={(line) => {
            setAdded((current) => [...current, line]);
          }}
        />
        <div className="flex flex-col px-1.5 pb-1.5">
          <h3 className="mx-2 mt-2.5 mb-1 text-xs font-extrabold tracking-wider text-text-muted uppercase">
            Fruit and vegetables
          </h3>
          {unchecked.includes("Bananas") && row("Bananas", { amount: "6" })}
          <h3 className="mx-2 mt-2.5 mb-1 text-xs font-extrabold tracking-wider text-text-muted uppercase">
            Dairy and eggs
          </h3>
          {unchecked.includes("Milk") &&
            row("Milk", {
              amount: "2 litres",
              assignees: [{ id: "bea", name: "Bea", color: "sky", emoji: "🐼" }],
            })}
          <h3 className="mx-2 mt-2.5 mb-1 text-xs font-extrabold tracking-wider text-text-muted uppercase">
            Other
          </h3>
          {unchecked.includes("Diced tomatoes") &&
            row("Diced tomatoes", { amount: "2 tins", pending: true })}
          {unchecked.includes("Paper towels") &&
            row("Paper towels", { amount: "12", store: "Warehouse club" })}
          {row("Sourdough", { disabled: true })}
          {added.filter((text) => !checked.has(text)).map((text) => row(text))}
          <CheckedSection
            title={`Checked (${String(checked.size)})`}
            clearLabel="Clear"
            onClear={() => {
              setChecked(new Set());
            }}
            defaultOpen
          >
            {[...checked].map((text) => row(text))}
          </CheckedSection>
        </div>
      </ListColumn>
      <ListColumn
        id="gallery-trip"
        name="Lake trip"
        icon="🏕️"
        color="teal"
        count={0}
        countLabel="nothing left"
        pending
      >
        <QuickAddRow
          className="p-2.5 pb-1.5"
          inputId="gallery-trip-add"
          label="Add an item to Lake trip"
          placeholder="Add item"
          addLabel="Add"
          disabled
          onAdd={() => undefined}
        />
        <p className="px-3.5 py-3 text-sm text-text-muted">Nothing on this list yet.</p>
      </ListColumn>
    </BoardColumns>
  );
}

/** A link whose page gave a picture, one whose page is on its way, and one that refused, named by its address. */
const SAMPLE_LINKS = {
  ready: {
    url: "https://www.example.com/products/isaac-sconce",
    status: "ready" as const,
    title: "Isaac sconce, brushed brass",
    description: "A wall light with an opal glass shade, made to order in 2 to 3 weeks.",
    siteName: "Example Lighting",
    image: { url: "/icons/icon-512.png", width: 512, height: 512 },
  },
  waiting: {
    url: "https://www.example.org/rugs/hall-runner",
    status: "waiting" as const,
    title: null,
    description: null,
    siteName: null,
    image: null,
  },
  failed: {
    url: "https://www.example.net/p/Arc-Floor-Lamp-in-Bronze/312345678",
    status: "failed" as const,
    title: null,
    description: null,
    siteName: null,
    image: null,
  },
};

/**
 * An item's comments (LST-13): the row with its count, then the thread with a link's card, a page still being fetched,
 * a comment waiting for the server, the field, an empty thread, and the card as a display shows it, with a code.
 */
function CommentsSample() {
  const [sent, setSent] = useState<readonly ThreadComment[]>([]);
  const alex = { id: "alex", name: "Alex", color: "teal" as const, emoji: "🦊" };
  const bea = { id: "bea", name: "Bea", color: "sky" as const, emoji: "🐼" };
  const comments: ThreadComment[] = [
    {
      id: "1",
      author: alex,
      when: "12 Dec, 7:15 PM",
      text: SAMPLE_LINKS.ready.url,
      links: [SAMPLE_LINKS.ready],
      onDelete: () => undefined,
    },
    {
      id: "2",
      author: bea,
      when: "9:02 AM",
      text: `Love that one. What about ${SAMPLE_LINKS.failed.url} for the corner?`,
      links: [SAMPLE_LINKS.failed],
    },
    {
      id: "3",
      author: alex,
      when: "9:10 AM",
      text: SAMPLE_LINKS.waiting.url,
      links: [SAMPLE_LINKS.waiting],
      fetching: true,
      onDelete: () => undefined,
    },
    {
      id: "4",
      author: alex,
      when: "9:11 AM",
      text: "I'll measure the hall tonight.",
      links: [],
      pending: true,
      onDelete: () => undefined,
    },
    ...sent,
  ];
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="max-w-md">
        <ListItemRow
          text="Sconces"
          checked={false}
          color="lavender"
          assignees={[alex]}
          comments={{
            count: comments.length,
            label: `Sconces: ${String(comments.length)} comments`,
            onOpen: () => undefined,
          }}
          onCheckedChange={() => undefined}
        />
      </div>
      <div className="flex max-w-lg flex-col gap-4 rounded-card bg-surface p-4">
        <CommentThread comments={comments} surface="app" />
        <CommentComposer
          onSend={(text) => {
            setSent([
              ...sent,
              {
                id: `sent-${String(sent.length)}`,
                author: bea,
                when: "9:12 AM",
                text,
              },
            ]);
          }}
        />
      </div>
      <div className="max-w-lg rounded-card bg-surface p-4">
        <CommentThread comments={[]} surface="app" />
      </div>
      <LinkPreviewCard link={SAMPLE_LINKS.ready} surface="display" />
    </div>
  );
}

/** The household's stores in the samples below. */
const SAMPLE_STORES = [
  { id: "costco", name: "Costco" },
  { id: "market", name: "Corner market" },
];

/**
 * A grocery item's store with Always buy here under it, which follows the choice: on for the product's own store
 * (Costco), off for another, hidden for any store, and one whose change failed; then a product's store as a Products
 * page row has it, its label for screen readers only.
 */
function ProductStoresSample() {
  const [productStore, setProductStore] = useState<string | null>("costco");
  const [itemStore, setItemStore] = useState<string | null>("costco");
  const storeName = (id: string | null) => SAMPLE_STORES.find((store) => store.id === id)?.name;
  const here = itemStore ?? productStore;
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <StoreSelect
        label="Store"
        anyLabel="Any store"
        stores={SAMPLE_STORES}
        value={itemStore}
        onChange={setItemStore}
      />
      {here !== null && (
        <AlwaysBuyHereSwitch
          label="Always buy here"
          description={
            here === productStore
              ? `Every Guacamole is added for ${storeName(here) ?? ""}, on every list.`
              : `Turn it on to add every Guacamole for ${storeName(here) ?? ""}, on every list.`
          }
          checked={here === productStore}
          onCheckedChange={(on) => {
            setProductStore(on ? here : null);
            if (!on) setItemStore(null);
          }}
        />
      )}
      <AlwaysBuyHereSwitch
        label="Always buy here"
        description="Turn it on to add every Oat milk for Corner market, on every list."
        checked={false}
        error="That couldn't be saved. Check the connection and try again."
        onCheckedChange={() => undefined}
      />
      <div className="w-40">
        <StoreSelect
          hideLabel
          label="Store for Guacamole"
          anyLabel="Any store"
          stores={SAMPLE_STORES}
          value={productStore}
          onChange={setProductStore}
        />
      </div>
    </div>
  );
}

/** Two pairs the AI found close (AI-7): one used on both sides, one with a product without a category. */
const SAMPLE_PAIRS: ProductPair[] = [
  {
    id: "0199a7d2-0000-7000-8000-000000000101",
    products: [
      {
        id: "0199a7d2-0000-7000-8000-000000000102",
        name: "Parmesan",
        category: "dairy_eggs",
        uses: 3,
      },
      {
        id: "0199a7d2-0000-7000-8000-000000000103",
        name: "Parmesan cheese",
        category: "dairy_eggs",
        uses: 1,
      },
    ],
  },
  {
    id: "0199a7d2-0000-7000-8000-000000000104",
    products: [
      {
        id: "0199a7d2-0000-7000-8000-000000000105",
        name: "Unsalted butter",
        category: "produce",
        uses: 2,
      },
      { id: "0199a7d2-0000-7000-8000-000000000106", name: "Butter", category: null, uses: 0 },
    ],
  },
];

/** Possibly the same: each decision takes its pair off, as the Products page's would once sent. */
function DuplicatePairsSample() {
  const aisles = useTranslations("lists.aisles");
  const [pairs, setPairs] = useState(SAMPLE_PAIRS);
  const drop = (pair: ProductPair) => {
    setPairs((current) => current.filter((other) => other.id !== pair.id));
  };
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <DuplicatePairs
        pairs={pairs}
        categoryName={(category) => aisles(category)}
        onKeep={drop}
        onNotSame={drop}
      />
    </div>
  );
}

/** Names that may be two things (LST-12): one joined by "and", one a choice. */
const SAMPLE_SPLITS: ProductSplit[] = [
  {
    id: "0199a7d2-0000-7000-8000-000000000401",
    productId: "0199a7d2-0000-7000-8000-000000000402",
    name: "chicken and dumplings",
    category: "meat_seafood",
    parts: ["chicken", "dumplings"],
    joiner: "and",
    uses: 2,
  },
  {
    id: "0199a7d2-0000-7000-8000-000000000403",
    productId: "0199a7d2-0000-7000-8000-000000000404",
    name: "ghee or butter",
    category: null,
    parts: ["ghee", "butter"],
    joiner: "or",
    uses: 0,
  },
];

/** Possibly two things: each decision takes its name off, as the Products page's would once sent. */
function SplitNamesSample() {
  const aisles = useTranslations("lists.aisles");
  const [splits, setSplits] = useState(SAMPLE_SPLITS);
  const drop = (split: ProductSplit) => {
    setSplits((current) => current.filter((other) => other.id !== split.id));
  };
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <SplitNames
        splits={splits}
        categoryName={(category) => aisles(category)}
        onSplit={drop}
        onKeep={drop}
      />
    </div>
  );
}

/**
 * Sent by family: one waiting with a note, one being added, and one whose approval failed for want of an uploads
 * album; previews are a drawn placeholder, and each decision takes its upload off.
 */
function UploadQueueSample() {
  const [uploads, setUploads] = useState<WaitingUpload[]>([
    {
      id: "0199a7d2-0000-7000-8000-000000000301",
      linkName: "Grandma",
      note: "Ana's birthday, from Grandma",
      mimeType: "image/jpeg",
      bytes: 812_000,
      createdAt: Temporal.Instant.from("2032-03-14T16:20:00Z"),
      approving: false,
      errorCode: null,
    },
    {
      id: "0199a7d2-0000-7000-8000-000000000302",
      linkName: "Uncle Joe",
      note: null,
      mimeType: "image/heic",
      bytes: 2_400_000,
      createdAt: Temporal.Instant.from("2032-03-14T12:05:00Z"),
      approving: true,
      errorCode: null,
    },
    {
      id: "0199a7d2-0000-7000-8000-000000000303",
      linkName: "Aunt May",
      note: "The lake, last summer",
      mimeType: "image/png",
      bytes: 1_100_000,
      createdAt: Temporal.Instant.from("2032-03-13T09:40:00Z"),
      approving: false,
      errorCode: "no_uploads_album",
    },
  ]);
  const drop = (upload: WaitingUpload) => {
    setUploads((current) => current.filter((other) => other.id !== upload.id));
  };
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <UploadQueue
        uploads={uploads}
        previewUrl={() => "/icons/icon-192.png"}
        onApprove={drop}
        onDecline={drop}
      />
    </div>
  );
}

/** Two to-do lists for the To-dos sample's quick add. */
const TODO_LISTS: ListView[] = [
  {
    id: "house",
    name: "House",
    color: "teal",
    icon: "✅",
    type: "todo",
    isDefaultGrocery: false,
    sortOrder: 0,
    uncheckedCount: 3,
    items: [],
  },
  {
    id: "errands",
    name: "Errands",
    color: "sunflower",
    icon: "✅",
    type: "todo",
    isDefaultGrocery: false,
    sortOrder: 1,
    uncheckedCount: 1,
    items: [],
  },
];

/** The sample household as members, for the To-dos sample's quick add and rows; each one's id is their name. */
const TODO_PEOPLE: Member[] = MEMBERS.map((member, index) => ({
  id: member.name,
  name: member.name,
  color: member.color,
  avatarEmoji: member.emoji,
  role: "adult",
  birthday: null,
  sortOrder: index,
  active: true,
  email: null,
  hasPin: false,
}));

/**
 * To-dos' choosers: the person chips, one chosen at a time, then the list panel, as beside the to-dos on a wide
 * screen, and the chips a narrow one shows instead, sharing which list is open.
 */
function TodoPickerSample() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [whose, setWhose] = useState<string | null>(null);
  const picker = {
    label: "Which to-dos",
    allLabel: "All to-dos",
    total: 4,
    lists: TODO_LISTS.map((list) => ({ ...list, count: list.uncheckedCount })),
    openId,
    onChoose: setOpenId,
  };
  return (
    <div className="flex w-full flex-col gap-4">
      <PersonChips
        label="Whose to-dos"
        everyoneLabel="Everyone"
        members={MEMBERS.map((member) => ({
          id: member.name,
          name: member.name,
          color: member.color,
          avatarEmoji: member.emoji,
        }))}
        selected={whose}
        onSelect={setWhose}
      />
      <div className="flex w-full flex-wrap items-start gap-6">
        <TodoListPanel {...picker} hrefOf={(id) => `#${id ?? "all"}`} className="w-56" />
        <TodoListChips {...picker} className="max-w-sm" />
      </div>
    </div>
  );
}

/**
 * The To-dos page's column: quick add with its list picker, its people (Bea's, as under her chip), and due day, then
 * to-dos from two lists under due headings, each naming its list, with a note, one person, two, or four (two and a
 * "+2"), and the chips each heading shows (Overdue in coral, a time today, a date under Later), then Done.
 */
function TodosSample() {
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set(["Feed the fish"]));
  const heading = (title: string, sub?: string, overdue = false) => (
    <h3
      className={cn(
        "px-2 pt-3 pb-1 text-caption font-extrabold tracking-wide uppercase",
        overdue ? "text-member-coral-ink" : "text-text-muted",
      )}
    >
      {title}
      {sub !== undefined && (
        <span className="ml-2 font-semibold tracking-normal normal-case">{sub}</span>
      )}
    </h3>
  );
  const row = (
    text: string,
    list: "House" | "Errands",
    extra: Partial<ComponentProps<typeof ListItemRow>> = {},
  ) => (
    <ListItemRow
      key={text}
      text={text}
      color={list === "House" ? "teal" : "sunflower"}
      list={list}
      checked={done.has(text)}
      onCheckedChange={(next) => {
        setDone((current) => {
          const copy = new Set(current);
          if (next) copy.add(text);
          else copy.delete(text);
          return copy;
        });
      }}
      {...extra}
    />
  );
  const open = (text: string) => !done.has(text);
  return (
    <div className="flex w-full max-w-xl flex-col">
      <TodoAdd
        lists={TODO_LISTS}
        open={undefined}
        members={TODO_PEOPLE}
        whose="Bea"
        today={Temporal.PlainDate.from("2026-10-22")}
        weekStart={1}
        onAdd={(_listId, todo) => {
          toast(
            `Added “${todo.text}” for ${todo.assigneeIds.join(", ") || "no one"}${todo.dueDate === null ? "" : `, due ${todo.dueDate.toString()}`}`,
          );
        }}
      />
      {heading("Overdue", undefined, true)}
      {open("Call the plumber") &&
        row("Call the plumber", "House", {
          due: { text: "Overdue: Yesterday", overdue: true },
          note: "Ask about the boiler too",
          assignees: rowPeople(["Bea"], TODO_PEOPLE),
        })}
      {heading("Today", "22 October")}
      {open("Book the vet") &&
        row("Book the vet", "Errands", {
          due: { text: "18:30", overdue: false },
          assignees: rowPeople(["Alex", "Bea"], TODO_PEOPLE),
        })}
      {open("Plan the party") &&
        row("Plan the party", "House", {
          due: { text: "Today", overdue: false },
          assignees: rowPeople(["Alex", "Bea", "Cam", "Dee"], TODO_PEOPLE),
        })}
      {heading("Later")}
      {open("Renew the passports") &&
        row("Renew the passports", "House", { due: { text: "5 Nov", overdue: false } })}
      {heading("No date")}
      {open("Clear the gutters") && row("Clear the gutters", "House")}
      <CheckedSection
        title={`Done (${String(done.size)})`}
        clearLabel="Clear"
        onClear={() => {
          setDone(new Set());
        }}
        defaultOpen
      >
        {[...done].map((text) => row(text, "Errands"))}
      </CheckedSection>
    </div>
  );
}

/**
 * A week of sample events (overlapping, nested, all-day, multi-day, several members, and one with none) on the
 * week view, the day view split by member, the month, and the schedule.
 */
/**
 * The chore components (CHR-3): Maya's column with a chore owed from Thursday, one waiting for approval, one waiting to
 * be sent, one an adult skipped (#2033), and her bed done; anyone's cats, the morning's done. Pressing a check moves a card to Done and back; holding
 * the evening cats' fills its ring and does it, as choosing who did it would (#789).
 */
function ChoresSample() {
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set(["bed", "cats-am"]));
  const card = (id: string, props: Omit<ChoreCardProps, "state" | "onToggle">) => (
    <ChoreCard
      key={id}
      {...props}
      state={done.has(id) ? "done" : "open"}
      onToggle={(next) => {
        setDone((current) => {
          const copy = new Set(current);
          if (next) copy.add(id);
          else copy.delete(id);
          return copy;
        });
      }}
    />
  );
  const maya = [
    card("bins", {
      title: "Bins out",
      emoji: "🗑️",
      time: "7:00 PM",
      stars: 5,
      overdue: "Overdue · Thu",
      color: "lime",
    }),
    card("bag", { title: "Pack your bag", emoji: "🎒", stars: 1, color: "lime", pending: true }),
    card("bed", {
      title: "Make your bed",
      emoji: "🛏️",
      stars: 2,
      doneBy: "Maya, 7:15",
      color: "lime",
    }),
  ];
  const anyone = [
    card("cats-am", {
      title: "Feed the cats",
      emoji: "🐈",
      time: "7:30 AM",
      stars: 1,
      doneBy: "7:30 AM · Sam, 7:42",
      color: null,
    }),
    card("cats-pm", {
      title: "Feed the cats",
      emoji: "🐈",
      time: "6:00 PM",
      stars: 1,
      color: null,
      onHold: () => {
        setDone((current) => new Set([...current, "cats-pm"]));
      },
    }),
  ];
  const ids = { maya: ["bins", "bag", "bed"], anyone: ["cats-am", "cats-pm"] };
  const split = (cards: readonly ReactNode[], keys: readonly string[]) => ({
    open: cards.filter((_, index) => !done.has(keys[index] ?? "")),
    closed: cards.filter((_, index) => done.has(keys[index] ?? "")),
  });
  const mine = split(maya, ids.maya);
  const theirs = split(anyone, ids.anyone);
  return (
    <div className="flex w-full gap-4 overflow-x-auto">
      <ChoreColumn
        name="Maya"
        color="lime"
        avatar={<MemberAvatar name="Maya" color="lime" emoji="🦄" />}
        stars="★ 26"
        done={mine.closed.length}
        total={maya.length + 2}
        progressLabel={`${String(mine.closed.length)} of ${String(maya.length + 2)} done`}
        doneHeading="Done"
        doneCards={mine.closed.length === 0 ? undefined : mine.closed}
      >
        {mine.open}
        <ChoreCard
          title="Tidy your room"
          emoji="🧸"
          stars={3}
          state="pending"
          doneBy="Waiting for a grown-up"
          color="lime"
        />
        <ChoreCard
          title="Water the plants"
          emoji="🪴"
          stars={1}
          state="skipped"
          doneBy="Skipped"
          color="lime"
        />
      </ChoreColumn>
      <ChoreColumn
        name="Anyone"
        color={null}
        avatar={
          <span
            aria-hidden
            className="flex size-9 items-center justify-center rounded-full bg-surface text-text-muted"
          >
            ★
          </span>
        }
        done={theirs.closed.length}
        total={anyone.length}
        progressLabel={`${String(theirs.closed.length)} of ${String(anyone.length)} done`}
        doneHeading="Done"
        doneCards={theirs.closed.length === 0 ? undefined : theirs.closed}
      >
        {theirs.open}
      </ChoreColumn>
      {/* A member with nothing on the day says so, rather than "0 / 0" over an empty box. */}
      <ChoreColumn
        name="Theo"
        color="sky"
        avatar={<MemberAvatar name="Theo" color="sky" emoji="🦖" />}
        done={0}
        total={0}
        progressLabel="0 of 0 done"
        doneHeading="Done"
        empty="Nothing today"
      />
    </div>
  );
}

/** shadcn/ui's stock Tabs, both of its looks: the pill track and the underlined row. */
function TabsSample() {
  return (
    <>
      {(["default", "line"] as const).map((variant) => (
        <Tabs key={variant} defaultValue="week" className="w-72">
          <TabsList variant={variant}>
            <TabsTrigger value="day">Day</TabsTrigger>
            <TabsTrigger value="week">Week</TabsTrigger>
            <TabsTrigger value="month">Month</TabsTrigger>
          </TabsList>
          <TabsContent value="day">The day's events.</TabsContent>
          <TabsContent value="week">The week's events.</TabsContent>
          <TabsContent value="month">The month's events.</TabsContent>
        </Tabs>
      ))}
    </>
  );
}

/** The Chores screen's tabs on a phone (#1663): a tab per member and Anyone's, over the chosen column, at a phone's width. */
function ColumnTabsSample() {
  const members = MEMBERS.map((member) => ({
    id: member.name.toLowerCase(),
    name: member.name,
    color: member.color,
    avatarEmoji: member.emoji,
    avatarUrl: null,
    buddyId: null,
  }));
  const [chosen, setChosen] = useState("bea");
  const member = members.find((entry) => entry.id === chosen);
  return (
    <div className="flex h-80 w-full max-w-sm flex-col">
      <ColumnTabs
        label="Whose chores"
        members={members}
        anyoneLabel="Anyone"
        value={chosen}
        onValueChange={setChosen}
      >
        <ChoreColumn
          name={member?.name ?? "Anyone"}
          color={member?.color ?? null}
          avatar={
            member === undefined ? (
              <span
                aria-hidden
                className="flex size-9 items-center justify-center rounded-full bg-surface text-text-muted"
              >
                ★
              </span>
            ) : (
              <MemberAvatar name={member.name} color={member.color} emoji={member.avatarEmoji} />
            )
          }
          done={chosen === ANYONE_TAB ? 1 : 0}
          total={chosen === ANYONE_TAB ? 2 : 0}
          progressLabel={chosen === ANYONE_TAB ? "1 of 2 done" : "0 of 0 done"}
          doneHeading="Done"
          empty={chosen === ANYONE_TAB ? undefined : "Nothing today"}
        >
          {chosen === ANYONE_TAB && (
            <ChoreCard
              title="Feed the cats"
              emoji="🐈"
              time="6:00 PM"
              stars={1}
              state="open"
              color={null}
            />
          )}
        </ChoreColumn>
      </ColumnTabs>
    </div>
  );
}

/** The ordered select (#1666), as the meal editor has it: a week's days and the mealtimes, side by side. */
function OrderedSelectSample() {
  const [day, setDay] = useState("2026-11-10");
  const [mealtime, setMealtime] = useState("dinner");
  return (
    <div className="grid grid-cols-2 gap-3">
      <OrderedSelectField
        label="Day"
        value={day}
        onValueChange={setDay}
        options={[
          { value: "2026-11-09", label: "Monday, November 9" },
          { value: "2026-11-10", label: "Tuesday, November 10" },
          { value: "2026-11-11", label: "Wednesday, November 11" },
          { value: "2026-11-12", label: "Thursday, November 12" },
          { value: "2026-11-13", label: "Friday, November 13" },
          { value: "2026-11-14", label: "Saturday, November 14" },
          { value: "2026-11-15", label: "Sunday, November 15" },
        ]}
      />
      <OrderedSelectField
        label="Mealtime"
        value={mealtime}
        onValueChange={setMealtime}
        options={[
          { value: "breakfast", label: "Breakfast" },
          { value: "lunch", label: "Lunch" },
          { value: "dinner", label: "Dinner" },
          { value: "snack", label: "Snack" },
        ]}
      />
    </div>
  );
}

/** shadcn/ui's stock Select: its trigger, and a list of two groups under their labels, a line between them. */
function SelectSample() {
  const items = [
    { value: "apples", label: "Apples" },
    { value: "pears", label: "Pears" },
    { value: "carrots", label: "Carrots" },
  ];
  const [value, setValue] = useState("pears");
  return (
    <Select
      value={value}
      onValueChange={(next: unknown) => {
        if (typeof next === "string") setValue(next);
      }}
      items={items}
    >
      <SelectTrigger aria-label="Something to eat" className="w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Fruit</SelectLabel>
          <SelectItem value="apples">Apples</SelectItem>
          <SelectItem value="pears">Pears</SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Vegetables</SelectLabel>
          <SelectItem value="carrots">Carrots</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

/** The Immich album chooser (PHO-5): a chosen album, one not chosen, and one Immich no longer lists. */
function ImmichAlbumChooserSample() {
  const [albums, setAlbums] = useState<ImmichAlbumChoice[]>([
    { id: "a1", name: "Camping trip", assetCount: 42, albumId: "chosen", inImmich: true },
    { id: "a2", name: "Grandma's garden", assetCount: 7, albumId: null, inImmich: true },
    { id: "a3", name: "Old phone backup", assetCount: null, albumId: "gone", inImmich: false },
  ]);
  return (
    <div className="w-full max-w-lg">
      <ImmichAlbumChooser
        albums={albums}
        onChange={(id, chosen) => {
          setAlbums((current) =>
            current.map((album) =>
              album.id === id ? { ...album, albumId: chosen ? id : null } : album,
            ),
          );
        }}
      />
    </div>
  );
}

/** A list sync's row in Settings (LST-6): healthy, syncing, and failing. */
function ListSyncRowSample() {
  const labels = {
    syncNow: "Sync now",
    syncing: "Syncing…",
    remove: "Remove",
    syncNowFor: "Sync now",
    syncingFor: "Syncing…",
    removeFor: "Remove",
  };
  const ignore = () => undefined;
  return (
    <ul className="flex w-full max-w-lg flex-col divide-y">
      <ListSyncRow
        title="Grocery → Shopping List in Home Assistant"
        status="Synced 5 minutes ago"
        failing={false}
        syncing={false}
        labels={labels}
        onSyncNow={ignore}
        onRemove={ignore}
      />
      <ListSyncRow
        title="Costco run → Costco in Mealie"
        status="Not synced yet"
        failing={false}
        syncing
        labels={labels}
        onSyncNow={ignore}
        onRemove={ignore}
      />
      <ListSyncRow
        title="Hardware → Shopping list in Grocy"
        status="The service refused the token. Make a new one and enter it."
        failing
        syncing={false}
        labels={labels}
        onSyncNow={ignore}
        onRemove={ignore}
      />
    </ul>
  );
}

/**
 * A linked household in Settings (LNK-2): one sharing both ways and heard from, one that can't be reached, and one
 * waiting to be linked again after a restore (#1938).
 */
function LinkCardSample() {
  const [shared, setShared] = useState<string[]>(["0190f3a0-0000-7000-8000-0000000000c1"]);
  const calendars = [
    { id: "0190f3a0-0000-7000-8000-0000000000c1", name: "Family" },
    { id: "0190f3a0-0000-7000-8000-0000000000c2", name: "School" },
  ];
  const albums = [{ id: "0190f3a0-0000-7000-8000-0000000000a1", name: "Summer 2032" }];
  const base = {
    peerAddress: "https://lantern.garcia.example",
    sharedAlbumIds: [],
    createdAt: Temporal.Instant.from("2032-03-01T10:00:00Z"),
  };
  const ignore = () => undefined;
  return (
    <ul className="flex w-full max-w-2xl flex-col divide-y divide-border rounded-card border bg-card">
      <LinkCard
        link={{
          ...base,
          id: "0190f3a0-0000-7000-8000-0000000000e1",
          peerName: "Garcia",
          sharedCalendarIds: shared,
          received: {
            calendars: [{ id: "0190f3a0-0000-7000-8000-0000000000d1", name: "Garcia's Family" }],
            albums: [{ id: "0190f3a0-0000-7000-8000-0000000000d2", name: "Garcia's Grandkids" }],
          },
          lastContactAt: Temporal.Instant.from("2032-03-08T10:00:00Z"),
          errorCode: null,
          relinkNeeded: false,
        }}
        calendars={calendars}
        albums={albums}
        contact="5 minutes ago"
        busy={false}
        onShare={(_kind, id, on) => {
          setShared((now) => (on ? [...now, id] : now.filter((each) => each !== id)));
        }}
        onUnlink={ignore}
      />
      <LinkCard
        link={{
          ...base,
          id: "0190f3a0-0000-7000-8000-0000000000e2",
          peerName: "Okafor",
          peerAddress: "http://192.168.1.40:3000",
          sharedCalendarIds: [],
          received: { calendars: [], albums: [] },
          lastContactAt: null,
          errorCode: "link_unreachable",
          relinkNeeded: false,
        }}
        calendars={calendars}
        albums={albums}
        contact={null}
        busy={false}
        onShare={ignore}
        onUnlink={ignore}
      />
      <LinkCard
        link={{
          ...base,
          id: "0190f3a0-0000-7000-8000-0000000000e3",
          peerName: "Nguyen",
          peerAddress: "https://lantern.nguyen.example",
          sharedCalendarIds: [],
          received: {
            calendars: [{ id: "0190f3a0-0000-7000-8000-0000000000d3", name: "Nguyen's Family" }],
            albums: [],
          },
          lastContactAt: Temporal.Instant.from("2032-03-08T09:00:00Z"),
          errorCode: null,
          relinkNeeded: true,
        }}
        calendars={calendars}
        albums={albums}
        contact="an hour ago"
        busy={false}
        onShare={ignore}
        onUnlink={ignore}
      />
    </ul>
  );
}

/** The screensaver's dashboard cards (PHO-3) on black, as over a dark photo: the agenda, then countdowns and to-dos. */
function ScreensaverCardSample() {
  return (
    <div className="flex w-full flex-col items-end gap-8 rounded-card bg-black p-8">
      <ScreensaverCardView
        card={{
          kind: "agenda",
          groups: [
            {
              title: "Today",
              lines: [
                { lead: "All day", text: "Grandma visits" },
                { lead: "4:30 PM", text: "Swimming" },
              ],
            },
          ],
        }}
      />
      <ScreensaverCardView
        card={{
          kind: "countdowns",
          groups: [
            { title: "Countdowns", lines: [{ lead: "🏖️", text: "Beach trip in 12 days" }] },
            { title: "To-dos", lines: [{ lead: null, text: "Call the dentist" }] },
          ],
        }}
      />
    </div>
  );
}

/** The screensaver's caption line on black, crossfading to the next every three seconds, as it does with each photo. */
function CrossfadeSample() {
  const captions = ["Beach day · 12 June 2024", "5 March 2024", "Grandma's birthday · 2 May 2025"];
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setStep((current) => current + 1);
    }, 3_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const caption = captions[step % captions.length] ?? "";
  return (
    <div className="w-full rounded-card bg-black p-8 text-white">
      <Crossfade id={caption} ms={1_500} className="max-w-full">
        <p className="truncate text-body text-white/80">{caption}</p>
      </Crossfade>
    </div>
  );
}

/** LoadingImage (#1956): a box pulsing as an image waits for it, one loaded, and one whose address fails. */
function LoadingImageSample() {
  const frame = "aspect-[4/3] w-32 rounded-xl object-cover";
  return (
    <div className="flex flex-wrap items-end gap-4">
      <span aria-hidden className={cn("loading-pulse block", frame)} />
      <LoadingImage src="/icons/icon-512.png" alt="" width={512} height={512} className={frame} />
      <LoadingImage
        src="/dev/no-such-image.png"
        alt=""
        width={480}
        height={360}
        className={frame}
      />
    </div>
  );
}

/** The screens' skeletons while they load (#1957), each shape with the words a screen reader hears. */
function LoadingSkeletonsSample() {
  return (
    <div className="flex w-full flex-col gap-6">
      <LoadingLines label="Loading today's events…" />
      <LoadingRows label="Loading the to-dos…" rows={3} circle />
      <LoadingColumns label="Loading the lists…" cards={2} />
      <LoadingCards label="Loading the recipe box…" cards={3} />
      <LoadingTiles label="Loading the photos…" tiles={6} />
      <LoadingDays label="Loading the calendar…" rows={2} />
      <LoadingPanels label="Loading Home…" panels={3} />
    </div>
  );
}

/** A display's screensaver settings (PHO-3), two albums to choose from. */
function ScreensaverFieldsSample() {
  const [value, setValue] = useState<ScreensaverSettings>(() =>
    screensaverSettingsSchema.parse({}),
  );
  return (
    <div className="w-full max-w-lg">
      <ScreensaverFields
        value={value}
        onChange={setValue}
        albums={[
          { id: "recent", name: "Recently added" },
          { id: "camping", name: "Camping trip" },
        ]}
      />
    </div>
  );
}

/**
 * Settings → Storage (PHO-6): a disk past its threshold with the top bar's notice, one with room and no photos, and a
 * hosted household's limit, the last two with a storage bucket.
 */
function StorageSample() {
  const full: StorageUsage = {
    photos: [
      { source: "immich", count: 1240, bytes: 412_000_000 },
      { source: "recipe", count: 18, bytes: 5_300_000 },
    ],
    backups: { count: 14, bytes: 96_000_000 },
    disk: { freeBytes: 6_400_000_000, totalBytes: 64_000_000_000, usedPercent: 90 },
    warningPercent: 90,
    warning: true,
  };
  const roomy: StorageUsage = {
    ...full,
    photos: [],
    disk: { freeBytes: 410_000_000_000, totalBytes: 500_000_000_000, usedPercent: 18 },
    warning: false,
  };
  // A hosted household's: a limit on uploaded photos, and no disk.
  const hosted: StorageUsage = {
    ...roomy,
    disk: null,
    limit: {
      totalBytes: 1_000_000_000,
      usedBytes: 962_000_000,
      usedPercent: 96,
      warning: true,
      uploads: {
        family: { count: 410, bytes: 890_000_000 },
        waiting: { count: 6, bytes: 64_000_000 },
        recipes: { count: 21, bytes: 7_000_000 },
        avatars: { count: 4, bytes: 1_000_000 },
      },
    },
  };
  return (
    <div className="flex w-full max-w-lg flex-col gap-6">
      <StorageNotice text="Disk 90% full" onOpen={() => undefined} />
      <StorageUsageView usage={full} />
      <StorageUsageView usage={{ ...roomy, bucket: { waiting: 0, error: null } }} />
      <StorageNotice text="Photo storage 96% full" onOpen={() => undefined} />
      <StorageUsageView usage={{ ...hosted, bucket: { waiting: 3, error: "s3_unreachable" } }} />
      <StorageUsageView
        usage={hosted}
        libraryOff={
          <PlanNotice title="Photos come with Lantern Full">
            The photo library and family upload links need Lantern Full.
          </PlanNotice>
        }
      />
    </div>
  );
}

/** Two releases' entries, newest first, as an upgrade that skipped one shows them. */
const WHATS_NEW_SAMPLE: readonly WhatsNewRelease[] = [
  {
    version: "1.0.0-beta.2",
    heading: "Lantern 1.0.0-beta.2",
    items: [
      "Chores can wait for a grown-up's OK before the stars are added.",
      "Lots of small fixes, so things work the way you'd expect.",
    ],
  },
  {
    version: "1.0.0-beta.1",
    heading: "Lantern 1.0.0-beta.1",
    items: [
      "Anyone new now gets a short welcome and a Getting started card on Home.",
      "Lists, chores, and meals keep working without a signal.",
      "After each update, a note like this one says what changed.",
    ],
  },
];

/**
 * What's new (OPS-8): the sheet that opens once after an upgrade, behind a trigger since its portal escapes the
 * gallery's theme frame, and one release's items as More → What's new shows them, in its card.
 */
function WhatsNewSample() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex w-full max-w-lg flex-col gap-3">
      <Button
        variant="outline"
        className="self-start"
        onClick={() => {
          setOpen(true);
        }}
      >
        After an upgrade that skipped a release
      </Button>
      <WhatsNewSheet
        open={open}
        title="What's new"
        description="Lantern was updated. Here's what changed for your family."
        releases={WHATS_NEW_SAMPLE}
        closeLabel="Close"
        onClose={() => {
          setOpen(false);
        }}
      />
      <SettingsSection title="Lantern 1.0.0-beta.1">
        <WhatsNewItems items={WHATS_NEW_SAMPLE[1]?.items ?? []} />
      </SettingsSection>
    </div>
  );
}

/** A newer release (OPS-4): the top bar's notice, opening its sheet with notes as the release workflow writes them. */
function ReleaseSample() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <ReleaseNotice
        text="Lantern 1.1.0 is available"
        onOpen={() => {
          setOpen(true);
        }}
      />
      <ReleaseSheet
        open={open}
        onOpenChange={setOpen}
        title="Lantern 1.1.0"
        description="You're running 1.0.0. This release came out on 3 Mar 2031."
        notesTitle="What's new"
        notes={
          "## Changes since v1.0.0\n\n- OPS-4: The update notice (#892)\n- LST-4: Voice entry on the display (#314)\n\nImage: GITEA_HOST/OWNER/lantern-web:1.1.0"
        }
        page={{ label: "Open the release page", url: "https://example.com/releases/tag/v1.1.0" }}
        howTitle="How to update"
        howText="On the server, set APP_IMAGE in .env to version 1.1.0, then run this where docker-compose.yml is. Migrations run first, after a backup."
        command="docker compose pull && docker compose up -d"
        hideLabel="Hide until the next version"
        onHide={() => {
          setOpen(false);
        }}
        closeLabel="Close"
      />
    </div>
  );
}

/** The habit form (RWD-6): a stored weekly habit with its stars, and a new one missing its title. */
function HabitFormSample() {
  const member = (id: string, name: string, color: MemberColor): Member => ({
    id,
    name,
    color,
    avatarEmoji: null,
    role: "child",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  const members = [member("bea", "Bea", "sky"), member("nova", "Nova", "lime")];
  const [stored, setStored] = useState<HabitDraft>(() => ({
    ...emptyHabitDraft("bea"),
    title: "Read 20 minutes",
    emoji: "📚",
    target: "5",
    period: "week",
    points: 1,
  }));
  const [fresh, setFresh] = useState<HabitDraft>(() => emptyHabitDraft("nova"));
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <HabitForm
        draft={stored}
        onChange={setStored}
        members={members}
        error={null}
        stored
        showPoints
      />
      <HabitForm
        draft={fresh}
        onChange={setFresh}
        members={members}
        error="title"
        stored={false}
        showPoints
      />
    </div>
  );
}

/** The habit card (RWD-6): one under way with a streak, one met, and one waiting to be sent. */
function HabitCardSample() {
  const ignore = () => undefined;
  const labels = { addLabel: "Log", takeLabel: "Take one off", onAdd: ignore, onTake: ignore };
  return (
    <div className="grid max-w-md gap-2.5">
      <HabitCard
        title="Read 20 minutes"
        emoji="📚"
        progress="3 of 5 this week"
        streak="2 weeks in a row"
        met={false}
        color="lime"
        canTakeOne
        {...labels}
      />
      <HabitCard
        title="Practise piano"
        emoji="🎹"
        progress="1 of 1 today"
        streak="12 days in a row"
        met
        color="sky"
        canTakeOne
        {...labels}
      />
      <HabitCard
        title="Stretch"
        emoji={null}
        progress="0 of 3 this week"
        streak={null}
        met={false}
        color="coral"
        canTakeOne={false}
        pending
        {...labels}
      />
    </div>
  );
}

/** The reward form (RWD-3): a new reward, and a stored one with a limit, out of reach, its title missing. */
function RewardFormSample() {
  const member = (id: string, name: string, color: MemberColor, emoji: string | null): Member => ({
    id,
    name,
    color,
    avatarEmoji: emoji,
    role: "child",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  const members = [member("bea", "Bea", "sky", "🐼"), member("nova", "Nova", "lime", "🦄")];
  const [fresh, setFresh] = useState<RewardDraft>(emptyRewardDraft);
  const [stored, setStored] = useState<RewardDraft>(() => ({
    ...emptyRewardDraft(),
    emoji: "🤸",
    cost: "120",
    limited: true,
    quantity: "1",
    memberIds: ["bea", "nova"],
    active: false,
  }));
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <RewardForm draft={fresh} onChange={setFresh} members={members} error={null} stored={false} />
      <RewardForm draft={stored} onChange={setStored} members={members} error="title" stored />
    </div>
  );
}

/** The recap card (RWD-7): a busy week with a habit's streak, and a quiet one. */
function RecapCardSample() {
  const member = (id: string, name: string, color: MemberColor, emoji: string | null): Member => ({
    id,
    name,
    color,
    avatarEmoji: emoji,
    role: "child",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  const empty = {
    earned: 0,
    spent: 0,
    choresDue: 0,
    choresDone: 0,
    anyone: 0,
    routinesFinished: 0,
    habits: [],
  };
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RecapCard
        member={member("bea", "Bea", "sky", "🐼")}
        recap={{
          ...empty,
          memberId: "bea",
          earned: 24,
          spent: 15,
          choresDue: 14,
          choresDone: 12,
          anyone: 2,
          routinesFinished: 5,
          habits: [
            {
              habitId: "read",
              title: "Read 20 minutes",
              emoji: "📚",
              period: "week",
              streak: { current: 3, longest: 4 },
            },
          ],
        }}
        showPoints
      />
      <RecapCard
        member={member("nova", "Nova", "lime", "🦄")}
        recap={{ ...empty, memberId: "nova" }}
        showPoints
      />
    </div>
  );
}

/** The reward parts (RWD-3 to RWD-5): balances, above and below zero, a goal's progress, and a card in each state. */
function RewardsSample() {
  const request = () => undefined;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-8">
        <StarBalance balance={42} />
        <StarBalance balance={-6} />
      </div>
      <div className="grid max-w-md gap-4">
        <GoalProgress title="Movie night pick" balance={12} cost={40} />
        <GoalProgress title="Pick tonight's dessert" balance={18} cost={15} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <RewardCard
          title="Pick tonight's dessert"
          emoji="🍨"
          photoUrl={null}
          cost={15}
          state={{ kind: "available" }}
          onRequest={request}
        />
        <RewardCard
          title="Movie night pick"
          emoji="🎬"
          photoUrl={null}
          cost={40}
          state={{ kind: "short", short: 28 }}
          onRequest={request}
        />
        <RewardCard
          title="30 minutes of screen time"
          emoji="🎮"
          photoUrl={null}
          cost={20}
          state={{ kind: "requested" }}
          onRequest={request}
        />
        <RewardCard
          title="Trip to the trampoline park"
          emoji="🤸"
          photoUrl={null}
          cost={120}
          state={{ kind: "soldOut" }}
          onRequest={request}
        />
        <RewardCard
          title="Stay up late"
          emoji={null}
          photoUrl={null}
          cost={30}
          state={{ kind: "unavailable" }}
          onRequest={request}
        />
      </div>
    </div>
  );
}

/** The kinds a device gets (APP-4): an adult's, with event reminders on and their lead time, and a child's. */
function PushPrefsSample() {
  const [prefs, setPrefs] = useState({ ...DEFAULT_PUSH_PREFS, eventReminders: true });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <PushPrefsForm prefs={prefs} memberRole="adult" disabled={false} onChange={setPrefs} />
      <PushPrefsForm
        prefs={DEFAULT_PUSH_PREFS}
        memberRole="child"
        disabled
        onChange={() => undefined}
      />
    </div>
  );
}

/** More → Notifications' device card (APP-4), in each state a browser can be in. */
function PushDeviceSample() {
  const states: PushDeviceState[] = [
    "off",
    "on",
    "blocked",
    "home-screen",
    "no-worker",
    "unsupported",
  ];
  const ignore = () => undefined;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {states.map((state) => (
        <div key={state} className="rounded-card border border-border p-4">
          <PushDevice
            state={state}
            busy={false}
            onTurnOn={ignore}
            onTurnOff={ignore}
            onTest={ignore}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * The photo components (PHO-4, PHO-5, PHO-7): each tile's state, a clip's among them, a grid, the album chips, and the
 * viewer over it.
 */
function PhotosSample() {
  const [album, setAlbum] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const photos: ViewerPhoto[] = [
    "Pancake Sunday",
    "Sunset over the lake",
    "Leo and the giant pumpkin",
  ].map((caption, index) => ({
    id: `sample-${String(index)}`,
    displayUrl: "/icons/icon-512.png",
    width: 512,
    height: 512,
    caption,
    credit: "4 July 2031",
  }));
  // A clip's player: no clip ships with Lantern, so it shows its poster and controls, and plays nothing.
  photos.push({
    id: "sample-clip",
    displayUrl: "/icons/icon-512.png",
    clipUrl: "/dev/no-such-clip.mp4",
    width: 512,
    height: 512,
    caption: "Splash pad",
    credit: "5 July 2031",
  });
  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      <AlbumChips
        albums={[
          { id: "recent", name: "", kind: "recent" },
          { id: "camping", name: "Camping trip", kind: "album" },
          { id: "gran", name: "For Grandma Rose", kind: "album" },
        ]}
        selected={album}
        onSelect={setAlbum}
      />
      <PhotoGrid
        label="Photos"
        photos={[
          { id: "ready", status: "ready" as const, isNew: true },
          { id: "plain", status: "ready" as const, isNew: false },
          { id: "clip", status: "ready" as const, isNew: false },
          { id: "failed", status: "failed" as const, isNew: false },
        ]}
        keyOf={(photo) => photo.id}
        tile={(photo) => (
          <PhotoTile
            thumbUrl={photo.status === "ready" ? "/icons/icon-512.png" : null}
            caption={photo.id === "plain" ? null : "Pancake Sunday"}
            day="4 July 2031"
            status={photo.status}
            error={photo.status === "failed" ? "unsupported" : null}
            isNew={photo.isNew}
            durationMs={photo.id === "clip" ? 12_000 : null}
            onOpen={() => {
              setOpen(photo.id === "clip" ? "sample-clip" : "sample-0");
            }}
          />
        )}
      />
      <PhotoViewer photos={photos} photoId={open} onPhotoChange={setOpen} />
    </div>
  );
}

/** Each member's day of chores (DASH-1): as the Today panel shows it, and as Home's card heads their chores. */
function MemberProgressSample() {
  const member = (id: string, name: string, color: MemberColor, emoji: string | null): Member => ({
    id,
    name,
    color,
    avatarEmoji: emoji,
    role: "child",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  const bea = {
    member: member("bea", "Bea", "sky", "🐼"),
    done: 2,
    total: 3,
    caption: "Next: Bins out",
    label: "2 of 3 done",
  };
  return (
    <div className="flex w-full flex-wrap items-start gap-4">
      <div className="w-full max-w-xs rounded-card border border-border bg-surface p-3">
        <MemberProgress
          rows={[
            bea,
            {
              member: member("nova", "Nova", "lime", "🦄"),
              done: 4,
              total: 4,
              caption: "All done!",
              label: "4 of 4 done",
            },
            {
              member: member("ada", "Ada", "coral", null),
              done: 0,
              total: 0,
              caption: "Nothing today",
              label: "0 of 0 done",
            },
          ]}
        />
      </div>
      <section
        aria-label="Bea"
        className="flex w-full max-w-sm flex-col gap-1 rounded-card border border-border bg-surface p-3"
      >
        <MemberHeading row={bea} />
        <ul className="flex flex-col">
          <li>
            <ChoreCard
              compact
              title="Bins out"
              emoji="🗑️"
              time="7:00 PM"
              stars={5}
              state="open"
              color="sky"
            />
          </li>
          <li>
            <ChoreCard
              compact
              title="Make your bed"
              emoji="🛏️"
              state="done"
              doneBy="Bea, 7:15 AM"
              color="sky"
            />
          </li>
        </ul>
      </section>
    </div>
  );
}

/**
 * Completing (#693): checking a to-do bursts stars from its check, then its row leaves and the rows below close up;
 * Undo brings the to-dos back, growing in. A chore's check bursts as well (see Chores above).
 */
function CompletingSample() {
  const all = ["Call the plumber", "Book the dentist", "Return library books"];
  const [open, setOpen] = useState(all);
  const rows = useLeaving(open, (text) => text);
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <ul className="flex flex-col rounded-card border border-border bg-surface p-1.5">
        {rows.map((row) => (
          <li key={row.key}>
            <MovingRow motion={row.motion}>
              <ListItemRow
                burst
                text={row.item}
                checked={row.motion === "leaving"}
                color="sky"
                onCheckedChange={(checked) => {
                  if (checked) setOpen(open.filter((text) => text !== row.item));
                }}
              />
            </MovingRow>
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setOpen(all);
        }}
      >
        Undo
      </Button>
    </div>
  );
}

/**
 * Who did a to-do (#702): hold the check for half a second (a ring fills around it) to choose who did it; done, the
 * row names them and when. A tap checks it as nobody, here.
 */
function WhoDidItSample() {
  const people = (["sky", "lime", "coral"] as const).map((color, index): Member => ({
    id: `who-${String(index)}`,
    name: ["Bea", "Nova", "Ada"][index] ?? "",
    color,
    avatarEmoji: null,
    role: "child",
    birthday: null,
    sortOrder: index,
    active: true,
    email: null,
    hasPin: false,
  }));
  const [doneBy, setDoneBy] = useState<string | null | undefined>(undefined);
  const [choosing, setChoosing] = useState(false);
  return (
    <div className="flex w-full max-w-sm flex-col rounded-card border border-border bg-surface p-1.5">
      <ListItemRow
        burst
        text="Water the plants"
        checked={doneBy !== undefined}
        color="lime"
        doneBy={doneBy === undefined ? null : `${doneBy ?? "Nobody"}, 7:15 PM`}
        onCheckedChange={(checked) => {
          setDoneBy(checked ? null : undefined);
        }}
        onHold={() => {
          setChoosing(true);
        }}
      />
      <WhoDialog
        open={choosing}
        onOpenChange={setChoosing}
        title="Who did it?"
        members={people}
        nobody="Nobody"
        onPick={(memberId) => {
          setDoneBy(people.find((person) => person.id === memberId)?.name ?? null);
          setChoosing(false);
        }}
      />
    </div>
  );
}

/**
 * Pictures from the library (PHO-1): a photo avatar on a member's circle, with its emoji as the fallback, and the
 * picker a routine step uses, where Choose opens the library; then an avatar's, which also uploads a photo.
 */
function PictureSample() {
  const [picture, setPicture] = useState<PictureValue>({
    id: "sample",
    url: "/icons/icon-512.png",
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <MemberAvatar name="Bea" color="sky" emoji="🐼" photoUrl="/icons/icon-512.png" />
        <MemberAvatar name="Bea" color="sky" emoji="🐼" />
      </div>
      <PicturePicker label="Photo" value={picture} onChange={setPicture} />
      <PicturePicker label="Photo" value={picture} onChange={setPicture} round upload />
    </div>
  );
}

/** The buddy set (THM-3): each buddy on an avatar, in a member's colours, with its name, and the picker. */
function BuddySample() {
  const names = useTranslations("common.buddies");
  const [picked, setPicked] = useState<Buddy | null>("owl");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-4">
        {BUDDIES.map((buddy, index) => (
          <div key={buddy} className="flex flex-col items-center gap-1">
            <MemberAvatar
              name={names(buddy)}
              color={MEMBER_COLORS[index % MEMBER_COLORS.length] ?? "sky"}
              buddy={buddy}
              size="lg"
            />
            <span className="text-caption text-text-muted">{names(buddy)}</span>
          </div>
        ))}
      </div>
      <BuddyPicker label="Buddy" value={picked} color="sky" onChange={setPicked} />
    </div>
  );
}

/** Two photos for the photos card's slideshow sample, the app's icons standing in for pictures. */
const SLIDESHOW_SAMPLE: readonly Photo[] = [
  ["Leo and the giant pumpkin", "/icons/icon-512.png"],
  ["Pancake Sunday", "/icons/icon-192.png"],
].map(([caption, url], index) => ({
  id: `0190f3a0-0000-7000-8000-00000000000${String(index)}`,
  status: "ready",
  error: null,
  source: "immich",
  caption: caption ?? null,
  takenAt: null,
  createdAt: Temporal.Instant.from("2031-03-12T09:00:00Z"),
  width: 512,
  height: 512,
  displayUrl: url ?? null,
  thumbUrl: url ?? null,
  kind: "image",
  clipUrl: null,
  durationMs: null,
  hidden: false,
}));

/** The celebrations (THM-2): each plays over the box when its button is pressed. */
function CelebrationSample() {
  const [playing, setPlaying] = useState<{ kind: CelebrationKind; turn: number } | null>(null);
  return (
    <div className="relative flex h-48 w-full max-w-sm items-end gap-2 rounded-card border border-border bg-surface p-3">
      {CELEBRATIONS.map((kind, turn) => (
        <Button
          key={kind}
          variant="outline"
          size="sm"
          onClick={() => {
            setPlaying({ kind, turn });
          }}
        >
          {kind}
        </Button>
      ))}
      {playing !== null && (
        <Celebration
          key={playing.turn}
          kind={playing.kind}
          onDone={() => {
            setPlaying(null);
          }}
        />
      )}
    </div>
  );
}

/** A holiday's fly-by (THM-5): winter's sleigh crosses the box once each time its button is pressed. */
function FlybySample() {
  const [turn, setTurn] = useState<number | null>(null);
  return (
    <div className="relative flex h-48 w-full max-w-lg items-end rounded-card border border-border bg-bg p-3">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setTurn((last) => (last ?? 0) + 1);
        }}
      >
        winter
      </Button>
      {turn !== null && (
        <Flyby
          key={turn}
          holiday="winter"
          contained
          onDone={() => {
            setTurn(null);
          }}
        />
      )}
    </div>
  );
}

/** An adult's first steps (SET-7), as Home's Getting started card shows them. */
const GETTING_STARTED_STEPS: readonly GettingStartedStep[] = [
  {
    key: "password",
    title: "Choose your own password",
    description:
      "Whoever gave you your login picked your first password. Change it to one only you know.",
    icon: KeyRoundIcon,
    done: true,
    href: "#password",
  },
  {
    key: "phone",
    title: "Get Lantern on your phone",
    description: "Open Lantern on your phone and turn on notifications, so reminders reach you.",
    icon: SmartphoneIcon,
    done: false,
    href: "#phone",
  },
  {
    key: "feed",
    title: "Put the family calendar on your phone",
    description:
      "Make a calendar feed, and your phone's calendar app shows the family's plans beside your own.",
    icon: RssIcon,
    done: false,
    href: "#feed",
  },
];

/** The Getting started card (SET-7) one column wide: one step of three done, and every step done. */
function GettingStartedSample() {
  const labels = {
    hide: "Hide",
    hideName: "Hide Getting started",
    toDo: "To do",
    done: "Done",
    allDoneTitle: "You're all set",
    allDoneText: "That's every first step done. Enjoy Lantern!",
    close: "Close",
  };
  const handlers = {
    onNavigate: (href: string) => {
      toast(`Opens ${href}`);
    },
    onHide: () => {
      toast("Getting started is hidden. You can bring it back from More.");
    },
    onClose: () => {
      toast("Getting started closed");
    },
  };
  return (
    <div className="grid w-full items-start gap-4 md:grid-cols-2">
      <GettingStartedCard
        title="Getting started"
        detail="1 of 3 done"
        steps={GETTING_STARTED_STEPS}
        labels={labels}
        {...handlers}
      />
      <GettingStartedCard
        title="Getting started"
        detail="3 of 3 done"
        steps={GETTING_STARTED_STEPS.map((step) => ({ ...step, done: true }))}
        labels={labels}
        {...handlers}
      />
      {/* The browser demo's variant, Things to try (SITE-6): one tried of four. */}
      <GettingStartedCard
        title="Things to try"
        detail="1 of 4 tried"
        steps={DEMO_TRIES.map((entry, index) => ({
          key: entry.id,
          title:
            ["Tick off a chore", "Add to the grocery list", "Plan a dinner", "Add an event"][
              index
            ] ?? "",
          description:
            [
              "Tick off one of the children's chores and watch the stars.",
              'Type "2 litres milk" and watch it land under Dairy and eggs.',
              "Pick a night this week and choose a recipe from the box.",
              "Put something on the family calendar, like a dentist visit on Friday.",
            ][index] ?? "",
          icon: entry.icon,
          done: index === 0,
          href: `#${entry.id}`,
        }))}
        labels={{
          ...labels,
          hideName: "Hide Things to try",
          allDoneTitle: "You've tried the main things",
        }}
        {...handlers}
      />
    </div>
  );
}

/**
 * The phone dialog (SET-7) behind a button, since its portal leaves the gallery's theme frame, opened from a computer
 * that reached Lantern as `localhost`, so its note shows.
 */
function PhoneSetupSample() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open the phone dialog
      </Button>
      <PhoneSetupDialog
        open={open}
        onOpenChange={setOpen}
        url="http://localhost:3000/app"
        labels={{
          title: "Get Lantern on your phone",
          description:
            "Scan this code with your phone's camera, or type the address into your phone's browser.",
          code: "Opens Lantern on your phone",
          address: "Address: http://localhost:3000/app",
          loopback:
            "Your phone can't open “localhost”. Use the address your family's devices use, as the install guide explains.",
          steps: [
            "Sign in with your email and password.",
            "On an iPhone, tap Share, then Add to Home Screen.",
            "On an Android phone, open the browser's menu, then Add to Home screen or Install app.",
            "Then open More, choose Notifications, and choose Turn on.",
          ],
          close: "Close",
        }}
      />
    </>
  );
}

/** The welcome's words for each role (SET-6), as `app.onboarding.welcome` has them for the E2E household. */
const WELCOME_SAMPLES = {
  admin: {
    title: "Welcome to Lantern, Jo",
    body: "Lantern keeps your family's calendar, chores, meals and lists in one place: on everyone's phone, and on a screen on the wall.",
    next: "Home now has a few first steps for your household. Do them in any order, whenever it suits you.",
    primary: "Get started",
  },
  adult: {
    title: "Welcome to Lantern, Sam",
    body: "This is The Does's Lantern: the family calendar, chores, meals and lists, all in one place.",
    next: "Home has a few first steps to make Lantern yours.",
    primary: "Get started",
  },
  child: {
    title: "Hi, Kit!",
    body: "This is where The Does keeps its calendar, chores and lists. Tick off your chores to earn stars.",
    next: "Home has a few things to try first.",
    primary: "Let's go",
  },
  contributor: {
    title: "Welcome, Gran",
    body: "The Does shares their photos with you here. New ones appear by themselves. Choose a photo to see it bigger.",
    next: undefined,
    primary: "See the photos",
  },
} as const;

/**
 * The welcome (SET-6) in each role's words, behind a trigger each, since its portal escapes the gallery's theme frame.
 * The contributor's has its one button.
 */
function OnboardingWelcomeSample() {
  // The role stays as the welcome closes, so its words don't empty during the closing animation.
  const [role, setRole] = useState<keyof typeof WELCOME_SAMPLES>("admin");
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  const sample = WELCOME_SAMPLES[role];
  const contributor = role === "contributor";
  return (
    <div className="flex flex-wrap gap-2">
      {(Object.keys(WELCOME_SAMPLES) as (keyof typeof WELCOME_SAMPLES)[]).map((each) => (
        <Button
          key={each}
          variant="outline"
          onClick={() => {
            setRole(each);
            setOpen(true);
          }}
        >
          {`The ${each}'s welcome`}
        </Button>
      ))}
      <OnboardingWelcome
        open={open}
        title={sample.title}
        body={sample.body}
        where={
          contributor
            ? "Your own settings, such as your password, are in More, under your name in the menu."
            : "Everything is in the list on the left. Your name, at its foot, opens More, with your own settings."
        }
        next={sample.next}
        primary={sample.primary}
        onPrimary={close}
        onDismiss={close}
        skip={
          contributor
            ? undefined
            : {
                label: "Skip",
                later:
                  "Skip hides the first steps too. You can bring them back any time from More.",
                onSkip: () => {
                  close();
                  toast("Getting started is hidden. You can bring it back from More.");
                },
              }
        }
      />
    </div>
  );
}

/** The routine form (CHR-5) over a draft: Bea's school mornings, three steps for three stars. */
function RoutineFormSample() {
  const member = (id: string, name: string, color: MemberColor, emoji: string | null): Member => ({
    id,
    name,
    color,
    avatarEmoji: emoji,
    role: "child",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  const [draft, setDraft] = useState<RoutineDraft>(() => ({
    ...emptyRoutineDraft("bea"),
    name: "Morning",
    windowStart: "06:30",
    windowEnd: "08:30",
    days: [1, 2, 3, 4, 5],
    points: 3,
    steps: [
      { ...newStep(), title: "Get dressed", emoji: "👕" },
      { ...newStep(), title: "Eat breakfast", emoji: "🥣" },
      { ...newStep(), title: "Brush teeth", emoji: "🦷" },
    ],
  }));
  return (
    <div className="w-full max-w-md">
      <RoutineForm
        draft={draft}
        onChange={setDraft}
        members={[member("bea", "Bea", "sky", "🐼"), member("nova", "Nova", "lime", "🦄")]}
        weekStart={1}
        hourCycle="h12"
      />
    </div>
  );
}

/** The routine card (CHR-5): one to start in its window, one under way after it, and one done. */
function RoutineCardsSample() {
  const open = () => undefined;
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <RoutineCard
        name="Morning"
        progress="0 of 4 steps · until 8:30 AM"
        complete={false}
        now
        color="lime"
        action="Start"
        onOpen={open}
      />
      <RoutineCard
        name="Bedtime"
        progress="2 of 5 steps · until 8:00 PM"
        complete={false}
        now={false}
        color="sky"
        action="Keep going"
        onOpen={open}
      />
      <RoutineCard
        name="Morning"
        progress="4 of 4 steps · until 8:30 AM"
        complete
        now={false}
        color="orchid"
        action="See it"
        onOpen={open}
      />
    </div>
  );
}

/** The chore form (CHR-1) over a draft: the cats fed twice a day by Bea and Nova taking turns, for a star. */
function ChoreFormSample() {
  const today = Temporal.PlainDate.from("2031-03-12");
  const member = (id: string, name: string, color: MemberColor, emoji: string | null): Member => ({
    id,
    name,
    color,
    avatarEmoji: emoji,
    role: "child",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  const [draft, setDraft] = useState<ChoreDraft>(() => ({
    ...emptyChoreDraft(today),
    title: "Feed the cats",
    emoji: "🐈",
    assigneeIds: ["bea", "nova"],
    takeTurns: true,
    dueTimes: ["07:30", "18:00"],
  }));
  return (
    <div className="w-full max-w-md">
      <ChoreForm
        draft={draft}
        onChange={setDraft}
        members={[
          member("ada", "Ada", "coral", null),
          member("bea", "Bea", "sky", "🐼"),
          member("nova", "Nova", "lime", "🦄"),
        ]}
        today={today}
        weekStart={1}
        hourCycle="h12"
      />
    </div>
  );
}

/** The schedule picker (CHR-1) over a draft, from every other Tuesday, in a Monday-first week. */
function SchedulePickerSample() {
  const [schedule, setSchedule] = useState<ScheduleForm>({ kind: "weekly", every: 2, days: [2] });
  return (
    <div className="w-full max-w-md">
      <SchedulePicker
        value={schedule}
        onChange={setSchedule}
        startsOn={Temporal.PlainDate.from("2031-03-11")}
        weekStart={1}
      />
    </div>
  );
}

/** The number stepper, as a chore's stars use it: 0 to 10, stopping at each end. */
function NumberStepperSample() {
  const [stars, setStars] = useState(2);
  return (
    <NumberStepper
      value={stars}
      onChange={setStars}
      min={0}
      max={10}
      label="Stars"
      valueText={`★ ${String(stars)}`}
      fewerLabel="One fewer"
      moreLabel="One more"
    />
  );
}

/** The dashboard arranger over a draft: Countdowns hidden, To-dos moved up. */
function ArrangerSample() {
  const [entries, setEntries] = useState<DashboardEntry[]>([
    { card: "agenda", visible: true },
    { card: "todos", visible: true },
    { card: "meals", visible: true },
    { card: "grocery", visible: true },
    { card: "countdowns", visible: false },
    { card: "chores", visible: true },
  ]);
  const names: Readonly<Record<DashboardEntry["card"], string>> = {
    agenda: "Today",
    meals: "Meals",
    grocery: "Grocery",
    todos: "To-dos",
    countdowns: "Countdowns",
    chores: "Chores",
    photos: "Photos",
    budget: "This month",
  };
  return (
    <div className="w-full max-w-md">
      <DashboardArranger
        label="Home's cards"
        entries={entries}
        nameOf={(card) => names[card]}
        labels={{
          show: (name) => `Show ${name}`,
          up: (name) => `Move ${name} up`,
          down: (name) => `Move ${name} down`,
        }}
        onChange={setEntries}
      />
    </div>
  );
}

/**
 * The layout editor (DASH-2) at a scale the slider sets: four plain cards to drag by their handles, resize from their
 * corners, move and resize from the keyboard, and hide into the list below, with the countdowns there to show again.
 * The grid shows from 48rem of the section's width; narrower, the cards stack, as Home's do.
 */
function EditorSample() {
  const [scale, setScale] = useState(100);
  const [layout, setLayout] = useState<PlacedEntry[]>([
    { card: "agenda", visible: true, column: 1, row: 1, width: 4, height: 6 },
    { card: "meals", visible: true, column: 5, row: 1, width: 4, height: 3 },
    { card: "grocery", visible: true, column: 9, row: 1, width: 4, height: 3 },
    { card: "todos", visible: true, column: 5, row: 4, width: 4, height: 4 },
    { card: "countdowns", visible: false, column: 9, row: 4, width: 4, height: 2 },
  ]);
  const names: Readonly<Record<DashboardEntry["card"], string>> = {
    agenda: "Today",
    meals: "Meals",
    grocery: "Grocery",
    todos: "To-dos",
    countdowns: "Countdowns",
    chores: "Chores",
    photos: "Photos",
    budget: "This month",
  };
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex max-w-md items-center gap-3">
        <span aria-hidden className="text-body font-semibold">
          Size
        </span>
        <Slider
          thumbLabel="Size"
          valueText={(value) => `${String(value)}%`}
          min={75}
          max={150}
          step={5}
          value={scale}
          onValueChange={(value: number | readonly number[]) => {
            setScale(typeof value === "number" ? value : (value[0] ?? scale));
          }}
        />
        <span className="w-12 text-body font-semibold tabular-nums">{scale}%</span>
      </div>
      <DashboardEditor
        layout={layout}
        scale={scale}
        render={(card) => (
          <DashboardCard title={names[card]}>
            <p className="text-body text-text-muted">What {names[card]} shows today.</p>
          </DashboardCard>
        )}
        nameOf={(card) => names[card]}
        labels={{
          grid: "Home's cards",
          handle: (name) => `Move or resize ${name}`,
          show: (name) => `Show ${name}`,
          hidden: "Hidden cards",
          place: ({ name, column, row, width, height }) =>
            `${name}, column ${String(column)}, row ${String(row)}, ${String(width)} wide, ${String(height)} tall`,
        }}
        onChange={setLayout}
      />
    </div>
  );
}

/**
 * A display's own layout in its settings (#1801): the editor on a preview of a reported 1920 × 1080 screen, zoomed to
 * fit, and the list a portrait display gets, with its note; neither has This month, which no display shows.
 */
function LayoutSettingsSample() {
  const [value, setValue] = useState<{ cards: DashboardEntry[] | undefined; scale: number }>({
    cards: undefined,
    scale: 100,
  });
  const names: Readonly<Record<DashboardEntry["card"], string>> = {
    agenda: "Today",
    meals: "Meals",
    grocery: "Grocery",
    todos: "To-dos",
    countdowns: "Countdowns",
    chores: "Chores",
    photos: "Photos",
    budget: "This month",
  };
  const cards = new Set(DASHBOARD_CARDS.filter((card) => card !== "budget"));
  const labels = {
    grid: "Home's cards",
    handle: (name: string) => `Move or resize ${name}`,
    show: (name: string) => `Show ${name}`,
    up: (name: string) => `Move ${name} up`,
    down: (name: string) => `Move ${name} down`,
    hidden: "Hidden cards",
    place: ({
      name,
      column,
      row,
      width,
      height,
    }: Parameters<LayoutSettingsProps["labels"]["place"]>[0]) =>
      `${name}, column ${String(column)}, row ${String(row)}, ${String(width)} wide, ${String(height)} tall`,
    scale: "Size",
    scaleValue: (scale: number) => `${String(scale)}%`,
    cardHint: "What this card shows today.",
    portrait:
      "This display stands in portrait, where it shows its cards in one column. Their order here is the order they stand in, top to bottom.",
    fallback: "Shown at a 1920 × 1080 screen until this display reports its own.",
  };
  return (
    <div className="flex w-full flex-col gap-6">
      <LayoutSettings
        value={value}
        onChange={setValue}
        cards={cards}
        frame={displayFrame({ width: 1920, height: 1080 }, "auto", "default")}
        nameOf={(card) => names[card]}
        labels={labels}
      />
      <div className="max-w-md">
        <LayoutSettings
          value={value}
          onChange={setValue}
          cards={cards}
          frame={displayFrame({ width: 1080, height: 1920 }, "auto", "default")}
          nameOf={(card) => names[card]}
          labels={labels}
        />
      </div>
    </div>
  );
}

/** Home's agenda card, drawn from sample events: what's left of today, then the week ahead with weather. */
function AgendaCardSample() {
  const timeZone = "Europe/London";
  const today = Temporal.PlainDate.from("2026-10-14");
  const timed = (
    id: string,
    title: string,
    start: string,
    end: string,
    color: MemberColor,
  ): Occurrence => ({
    eventId: id,
    calendarId: "cal",
    sourceEventId: id,
    recurring: false,
    originalStart: start,
    title,
    description: null,
    location: null,
    when: {
      allDay: false,
      start: Temporal.PlainDateTime.from(start).toZonedDateTime(timeZone).toInstant(),
      end: Temporal.PlainDateTime.from(end).toZonedDateTime(timeZone).toInstant(),
      tzid: timeZone,
    },
    memberIds: [],
    color,
    source: "local",
  });
  const sunny = {
    kind: "clear",
    high: "18°",
    low: "9°",
    description: "Clear, high 18°, low 9°",
  } as const;
  return (
    <DashboardCard
      title="Today"
      detail="3 events"
      href="#today"
      aside={<HighLow forecast={sunny} />}
    >
      <AgendaDay
        day={today}
        today={today}
        occurrences={[
          timed("a", "School run", "2026-10-14T08:15", "2026-10-14T08:45", "sky"),
          timed("b", "Swimming", "2026-10-14T15:30", "2026-10-14T16:30", "lime"),
          timed("c", "Piano", "2026-10-14T18:00", "2026-10-14T18:45", "orchid"),
        ]}
        memberColors={new Map()}
        timeZone={timeZone}
        locale="en-GB"
        hourCycle="h24"
        labels={{ allDay: "All day", empty: "Nothing planned today" }}
        heading={false}
      />
      <WeekAhead
        title="The week ahead"
        nothing="Nothing planned"
        days={[
          { key: "thu", label: "Thu", summary: "Dentist 10:00 · Pizza night", forecast: sunny },
          {
            key: "fri",
            label: "Fri",
            summary: "Football 10:00",
            forecast: {
              kind: "rain",
              high: "14°",
              low: "8°",
              description: "Rain, high 14°, low 8°",
            },
          },
          { key: "sat", label: "Sat", summary: null },
        ]}
      />
    </DashboardCard>
  );
}

function CalendarSample() {
  const timeZone = "Europe/London";
  const today = Temporal.PlainDate.from("2026-10-14");
  const first = Temporal.PlainDate.from("2026-10-12");
  const days = Array.from({ length: 7 }, (_, index) => first.add({ days: index }));
  const timed = (
    id: string,
    title: string,
    start: string,
    end: string,
    color: MemberColor,
    memberIds: string[],
  ): Occurrence => ({
    eventId: id,
    calendarId: "cal",
    sourceEventId: id,
    recurring: false,
    originalStart: start,
    title,
    description: null,
    location: null,
    when: {
      allDay: false,
      start: Temporal.PlainDateTime.from(start).toZonedDateTime(timeZone).toInstant(),
      end: Temporal.PlainDateTime.from(end).toZonedDateTime(timeZone).toInstant(),
      tzid: timeZone,
    },
    memberIds,
    color,
    source: "local",
  });
  const allDay = (id: string, title: string, startDate: string, endDate: string): Occurrence => ({
    ...timed(id, title, "2026-10-12T00:00", "2026-10-12T01:00", "lime", ["nova"]),
    when: {
      allDay: true,
      startDate: Temporal.PlainDate.from(startDate),
      endDate: Temporal.PlainDate.from(endDate),
    },
  });
  // Made offline and waiting for the server (DSP-8): drawn with a dashed outline.
  const picnic: Occurrence & { readonly pending: true } = {
    ...timed("p", "Picnic", "2026-10-16T12:00", "2026-10-16T14:00", "lime", ["nova"]),
    pending: true,
  };
  const occurrences: Occurrence[] = [
    timed("a", "School run", "2026-10-12T08:15", "2026-10-12T08:45", "coral", ["ada"]),
    timed("b", "Dentist", "2026-10-13T10:00", "2026-10-13T11:00", "sky", ["ben"]),
    timed("c", "Piano", "2026-10-14T16:00", "2026-10-14T16:30", "lime", ["nova"]),
    timed("d", "Team call", "2026-10-14T09:00", "2026-10-14T12:00", "coral", ["ada"]),
    timed("e", "Coffee", "2026-10-14T10:00", "2026-10-14T10:30", "sky", ["ben"]),
    timed("f", "Family dinner", "2026-10-16T18:30", "2026-10-16T20:00", "coral", [
      "ada",
      "ben",
      "nova",
    ]),
    timed("g", "Bins out", "2026-10-15T19:00", "2026-10-15T19:15", "slate", []),
    picnic,
    allDay("h", "Half term", "2026-10-17", "2026-10-19"),
  ];
  const memberColors = new Map<string, MemberColor>([
    ["ada", "coral"],
    ["ben", "sky"],
    ["nova", "lime"],
  ]);
  const shared = { today, memberColors, timeZone, locale: "en-GB", hourCycle: "h24" } as const;
  const monthLabels = {
    more: (count: number) => `+${String(count)} more`,
    moreOn: (count: number, day: string) => `+${String(count)} more events on ${day}`,
    allDay: "All day",
    empty: "Nothing planned",
    openDay: "Open day",
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="h-[32rem] rounded-card bg-surface shadow-card">
        <WeekView
          {...shared}
          days={days}
          occurrences={occurrences}
          labels={{ allDay: "All day" }}
        />
      </div>
      <div className="h-[28rem] rounded-card bg-surface shadow-card">
        <DayView
          {...shared}
          day={today}
          occurrences={occurrences}
          splitBy={[
            { id: "ada", name: "Ada", color: "coral", avatarEmoji: null },
            { id: "ben", name: "Ben", color: "sky", avatarEmoji: "🚀" },
            { id: "nova", name: "Nova", color: "lime", avatarEmoji: null },
          ]}
          labels={{ allDay: "All day", everyone: "Everyone" }}
        />
      </div>
      <div className="rounded-card bg-surface shadow-card">
        <MonthView
          {...shared}
          weeks={Array.from({ length: 6 }, (_, row) =>
            Array.from({ length: 7 }, (_day, column) =>
              Temporal.PlainDate.from("2026-09-28").add({ days: row * 7 + column }),
            ),
          )}
          month={Temporal.PlainYearMonth.from("2026-10")}
          occurrences={occurrences}
          labels={monthLabels}
        />
      </div>
      <div className="h-[20rem] rounded-card bg-surface shadow-card">
        <ScheduleView
          {...shared}
          days={days.slice(0, 5)}
          occurrences={occurrences}
          labels={{ allDay: "All day", empty: "Nothing planned" }}
        />
      </div>
      {/* The phone's layouts: the schedule as an agenda and the compact month. */}
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="h-[28rem] rounded-card bg-surface p-3 shadow-card">
          <ScheduleView
            {...shared}
            layout="agenda"
            days={days.slice(0, 3)}
            occurrences={occurrences}
            labels={{ allDay: "All day", empty: "Nothing planned" }}
          />
        </div>
        <div className="h-[28rem] rounded-card bg-surface p-3 shadow-card">
          <MonthView
            {...shared}
            compact
            weeks={Array.from({ length: 6 }, (_, row) =>
              Array.from({ length: 7 }, (_day, column) =>
                Temporal.PlainDate.from("2026-09-28").add({ days: row * 7 + column }),
              ),
            )}
            month={Temporal.PlainYearMonth.from("2026-10")}
            occurrences={occurrences}
            labels={monthLabels}
          />
        </div>
      </div>
    </div>
  );
}

/** The avatar toggles with two of three members chosen. */
/** The PIN pad with a wrong-PIN shake on every submit, so the motion can be seen. */
function PinPadSample() {
  const [value, setValue] = useState("");
  const [errors, setErrors] = useState(0);
  return (
    <PinPad
      value={value}
      onChange={setValue}
      onSubmit={() => {
        setValue("");
        setErrors((count) => count + 1);
      }}
      errorCount={errors}
      labels={{
        entered: (count, max) => `${String(count)} of ${String(max)} digits`,
        submit: "Unlock",
        backspace: "Delete the last digit",
      }}
    />
  );
}

function MemberPickerSample() {
  const [selected, setSelected] = useState<string[]>(["ada", "nova"]);
  const member = (id: string, name: string, color: MemberColor, emoji: string | null): Member => ({
    id,
    name,
    color,
    avatarEmoji: emoji,
    role: "adult",
    birthday: null,
    sortOrder: 0,
    active: true,
    email: null,
    hasPin: false,
  });
  return (
    <MemberPicker
      label="Members"
      members={[
        member("ada", "Ada", "coral", null),
        member("ben", "Ben", "sky", "🦊"),
        member("nova", "Nova", "lime", "🦄"),
      ]}
      selected={selected}
      onChange={setSelected}
    />
  );
}

/** The budget's pager, a month at a time, with sample words (the gallery isn't translated). */
function PeriodPagerSample() {
  const [back, setBack] = useState(0);
  return (
    <PeriodPager
      label={Temporal.PlainYearMonth.from("2031-03").subtract({ months: back }).toString()}
      previousLabel="Previous month"
      nextLabel="Next month"
      onPrevious={() => {
        setBack(back + 1);
      }}
      onNext={() => {
        setBack(back - 1);
      }}
    />
  );
}

/** The budget's amount field: type a sum such as 12.93+100/12 and leave it to see what it reads as. */
function AmountInputSample() {
  const [value, setValue] = useState<{ minor: bigint; expression: string | null } | null>({
    minor: 45_000n,
    expression: null,
  });
  return (
    <div className="flex items-center gap-3">
      <AmountInput
        label="Groceries, planned"
        minor={value?.minor ?? null}
        expression={value?.expression ?? null}
        money={{ currency: "GBP", locale: "en-GB" }}
        onCommit={setValue}
      />
      <span className="text-caption text-text-muted">
        {value === null ? "Cleared" : `${String(value.minor)} pence`}
      </span>
    </div>
  );
}

/** The transaction editor's split, on a 200.01 bill, with sample words (the gallery isn't translated). */
function SplitControlSample() {
  const [value, setValue] = useState<SplitValue>({ with: ["sam"], mode: "equal", entered: {} });
  return (
    <div className="max-w-sm">
      <SplitControl
        total={20_001n}
        payerId="jo"
        adults={[
          { id: "sam", name: "Sam", color: "mint" },
          { id: "ash", name: "Ash", color: "sky" },
        ]}
        value={value}
        onChange={setValue}
        money={{ currency: "GBP", locale: "en-GB" }}
        words={{
          splitWith: "Split with",
          modeLabel: "How to split",
          modes: { equal: "Equally", amounts: "Amounts", percent: "%" },
          shareOf: (name) => `${name}'s share`,
          payer: "You",
          invalid: "The others' shares come to more than the total.",
        }}
      />
    </div>
  );
}

/** The budget's charts on a sample year, in pounds, with sample words (the gallery isn't translated). */
function BudgetChartsSample() {
  const money = (minor: number) => `£${Math.round(minor / 100).toLocaleString("en-GB")}`;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"].map((name, index) => ({
    name,
    income: 320_000,
    expenses: 240_000 + index * 18_000,
  }));
  let running = 0;
  const [kind, setKind] = useState<"bar" | "pie" | "sankey">("sankey");
  const [short, setShort] = useState(false);
  const flows = sankeyFlows([
    { categoryId: "Salary", kind: "income", actual: 280_000 },
    { categoryId: "Side work", kind: "income", actual: short ? 0 : 40_000 },
    { categoryId: "Rent", kind: "expense", actual: 120_000 },
    { categoryId: "Groceries", kind: "expense", actual: short ? 190_000 : 48_620 },
    { categoryId: "Transport", kind: "expense", actual: 9_000 },
  ]);
  const flowNames = { budget: "Budget", leftOver: "Left over", shortfall: "Shortfall" } as const;
  return (
    <div className="grid max-w-4xl gap-6">
      {/* The category chart's switch, and the Sankey with left over or a shortfall. */}
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          size="sm"
          label="Chart"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: "bar", label: "Bar" },
            { value: "pie", label: "Pie" },
            { value: "sankey", label: "Sankey" },
          ]}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setShort(!short);
          }}
        >
          {short ? "Show left over" : "Show a shortfall"}
        </Button>
      </div>
      <BudgetSankey
        flows={flows}
        nameOf={(node) => ("categoryId" in node ? node.categoryId : flowNames[node.kind])}
        summary="Money in and out"
        money={money}
        tipOf={(node) =>
          node.kind === "expense" ? (
            <p>Largest in {node.categoryId}: Tesco £48, Lidl £31, +6 more</p>
          ) : null
        }
      />
      <PlannedActualChart
        rows={[
          { name: "Groceries", planned: 45_000, actual: 48_620 },
          { name: "Dining out", planned: 12_000, actual: 8_450 },
          { name: "Transport", planned: 9_000, actual: 9_000 },
        ]}
        words={{ planned: "Planned", actual: "Actual", summary: "Planned and actual by category" }}
        money={money}
      />
      <IncomeExpensesChart
        months={months}
        words={{ income: "Income", expenses: "Expenses", summary: "Income and expenses by month" }}
        money={money}
      />
      <RunningLeftOverChart
        months={months.map((month) => {
          running += month.income - month.expenses;
          return { name: month.name, total: running };
        })}
        words={{ total: "Left over so far", summary: "The running total left over" }}
        money={money}
      />
      <div>
        <SpendingDonut
          slices={foldSlices(
            [
              { name: "Rent", value: 720_000 },
              { name: "Groceries", value: 290_000 },
              { name: "Transport", value: 54_000 },
              { name: "Dining out", value: 50_700 },
              { name: "Gifts", value: 21_000 },
              { name: "Books", value: 9_000 },
              { name: "Garden", value: 6_500 },
            ],
            "Other",
          )}
          otherName="Other"
          summary="Where the money went"
          money={money}
        />
      </div>
      <div className="max-w-sm">
        <PaceChart
          points={
            paceLine(
              [3, 3, 7, 12, 14].map((day, index) => ({
                date: Temporal.PlainDate.from({ year: 2031, month: 4, day }),
                categoryId: "food",
                amount: [24_000, 8_000, 31_000, 12_500, 40_000][index] ?? 0,
              })),
              new Set(["food"]),
              200_000,
              Temporal.PlainDate.from("2031-04-15"),
            ).points
          }
          words={{
            spent: "Spent",
            plan: "Plan's pace",
            summary: "Spent £1,155 of £2,000 planned, 58%, with 50% of the month gone.",
          }}
          money={money}
          height="8rem"
        />
      </div>
    </div>
  );
}

/** Usage and error reports' words, as en.json has them. */
const SAMPLE_REPORTS_WORDS = {
  sendsTitle: "A report carries",
  sends: [
    "Which screens are opened and which features are used, such as a chore checked off",
    "Errors, with any quoted text, numbers, and email addresses taken out",
    "Lantern's version, the browser and system (such as Safari on iOS), and the household's language",
  ],
  neverTitle: "A report never carries",
  never: [
    "Names, email addresses, or IP addresses",
    "Your address, location, or time zone",
    "Anything in your household's records: events, lists, notes, amounts, photos, or messages",
  ],
  privacy: "How Lantern Home handles reports",
  switchLabel: "Send usage and error reports",
  alwaysOn:
    "On Lantern Free, usage and error reports are always sent. With Lantern Full, an admin can turn them off.",
  upgrade: "Upgrade",
};

/** The one-time notice's own words. */
const SAMPLE_REPORTS_NOTICE = {
  title: "Send usage and error reports?",
  lead: "Lantern can now tell Lantern Home which screens and features your household uses, and the errors it hits, so they can be fixed. Nothing is sent until you choose.",
  send: "Send reports",
  dontSend: "Don't send",
  failed: "Your choice wasn't saved. Check your connection and try again.",
};

/** The reports choice as the setup step and Settings show it, and as the free plan does. */
function ReportsSample() {
  const [on, setOn] = useState(true);
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <ReportsChoice words={SAMPLE_REPORTS_WORDS} mode="ask" on={on} onChange={setOn} />
      <ReportsChoice
        words={SAMPLE_REPORTS_WORDS}
        mode="always"
        on
        upgradeUrl="https://my.lanternhome.app/account"
      />
    </div>
  );
}

/** The paid-back chooser: an income choosing the expense it pays back, searched by payee. */
function TieChooserSample() {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const choices = [
    { id: "tres", payee: "Tres Amigos", when: "15 Nov", amount: "£300.00" },
    { id: "cinema", payee: "Cinema", when: "12 Nov", amount: "£24.00" },
    { id: "taxi", payee: "Taxi", when: "20 Nov", amount: "£18.50" },
  ].filter((choice) => choice.payee.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="flex max-w-md flex-col gap-2">
      <TieChooser
        words={{
          title: "Pays back…",
          search: "Search by payee",
          none: "Nothing of yours to choose around this day.",
          choose: (choice) => `Tie to ${choice.payee}, ${choice.when}, ${choice.amount}`,
        }}
        query={query}
        onQuery={setQuery}
        choices={choices}
        onChoose={setChosen}
      />
      {chosen !== null && <p className="text-caption text-text-muted">Chose {chosen}</p>}
    </div>
  );
}

/** Meals' Plan ahead: the week known, and its choice to open Meals there; then unavailable while the week isn't known. */
function PlanAheadSample() {
  const [openOnIt, setOpenOnIt] = useState(false);
  const [went, setWent] = useState(0);
  const words = {
    planAhead: "Plan ahead",
    options: "Plan ahead options",
    openOnIt: "Open Meals on the week to plan",
  };
  return (
    <div className="flex flex-wrap items-center gap-4">
      <PlanAheadControl
        words={words}
        available
        onPlanAhead={() => {
          setWent(went + 1);
        }}
        openOnIt={openOnIt}
        onOpenOnItChange={setOpenOnIt}
      />
      <PlanAheadControl
        words={words}
        available={false}
        onPlanAhead={() => undefined}
        openOnIt={false}
        onOpenOnItChange={() => undefined}
      />
      <p className="text-caption text-text-muted">
        Went ahead {went} times; opens on it: {openOnIt ? "yes" : "no"}
      </p>
    </div>
  );
}

/** The gallery's merchants: Costco across two categories with a split, Tesco in one, and one that only groups. */
const SAMPLE_MERCHANTS: BudgetMerchant[] = [
  {
    id: "costco",
    name: "Costco",
    archived: false,
    aliases: [{ id: "a1", kind: "exact", pattern: "costco whse", learned: false }],
    parts: [
      { categoryId: "groceries", share: 8000 },
      { categoryId: "shopping", share: 2000 },
    ],
    split: { mode: "equal", others: [{ memberId: "sam" }] },
  },
  {
    id: "tesco",
    name: "Tesco",
    archived: false,
    aliases: [],
    parts: [{ categoryId: "groceries", share: 10_000 }],
    split: null,
  },
  { id: "corner", name: "Corner Shop", archived: false, aliases: [], parts: [], split: null },
];

/** The gallery's categories for a bill's parts. */
const SAMPLE_CATEGORIES = [
  { id: "groceries", name: "Groceries", kind: "expense" as const },
  { id: "shopping", name: "Shopping", kind: "expense" as const },
  { id: "dining", name: "Dining out", kind: "expense" as const },
];

/** The merchant combobox's and the parts editor's words, as en.json has them. */
const SAMPLE_BILL_WORDS = {
  merchant: {
    label: "Merchant",
    placeholder: "Search or add",
    newMerchant: (name: string) => `New merchant “${name}”…`,
    suggested: "Suggested",
    recent: "Recent",
  },
  parts: {
    category: "Category",
    categories: "Categories",
    chooseCategory: "Choose a category",
    partCategory: (row: number) => `Category ${String(row)}`,
    partAmount: (row: number) => `Amount ${String(row)}`,
    removePart: (row: number) => `Remove category ${String(row)}`,
    splitByCategory: "Split by category",
    left: (amount: string) => `${amount} left to file`,
    over: (amount: string) => `${amount} more than the total`,
    kind: (kind: string) => (kind === "expense" ? "Spending" : "Income"),
  },
};

/**
 * Quick add's row: try "200 costco", Tab, and Enter.
 */
function QuickSpendSample() {
  const money = { currency: "GBP", locale: "en-GB" };
  const [draft, setDraft] = useState(() => startSpend("2026-11-15", "first"));
  const [added, setAdded] = useState<string | null>(null);
  return (
    <div className="@container flex max-w-3xl flex-col gap-2">
      <QuickSpendRow
        draft={draft}
        onChange={setDraft}
        onSubmit={(row) => {
          const request = spendRequest(resolveTyped(row, SAMPLE_MERCHANTS, money, newUuidv7), {
            id: newUuidv7(),
            payerId: "me",
            merchants: SAMPLE_MERCHANTS,
            kindOf: (id) => SAMPLE_CATEGORIES.find((category) => category.id === id)?.kind,
            money,
            online: true,
          });
          setAdded("problem" in request ? request.problem : JSON.stringify(request.entry));
        }}
        merchants={SAMPLE_MERCHANTS}
        recent={["tesco"]}
        online
        categories={SAMPLE_CATEGORIES}
        money={money}
        weekStart={1}
        locale="en-GB"
        newKey={newUuidv7}
        words={{
          amount: "Amount",
          amountPlaceholder: "42.50",
          date: "Day",
          pickDate: "Choose the day",
          memo: "Memo",
          add: "Add",
          ...SAMPLE_BILL_WORDS,
        }}
        splitLine={
          draft.merchantId === "costco"
            ? "Your split for Costco: equally with Sam, on each part."
            : null
        }
        error={null}
      />
      {added !== null && <p className="break-all text-caption text-text-muted">{added}</p>}
    </div>
  );
}

/** The merchant combobox alone: the suggestion first as you type, recent ones first while empty. */
function MerchantComboboxSample() {
  const [query, setQuery] = useState("");
  const { options, highlight } = merchantOptions(query, SAMPLE_MERCHANTS, ["tesco"], true);
  return (
    <div className="max-w-sm">
      <MerchantCombobox
        value={query}
        onValueChange={setQuery}
        options={options}
        highlight={highlight}
        onChoose={(option) => {
          setQuery(option.kind === "new" ? option.name : option.merchant.name);
        }}
        words={SAMPLE_BILL_WORDS.merchant}
      />
    </div>
  );
}

/** A merchant's proportions as their editor shows them: Costco at 80% Groceries and 20% Shopping. */
function ProportionsSample() {
  const [rows, setRows] = useState<ProportionRow[]>([
    { key: "a", categoryId: "groceries", percent: "80" },
    { key: "b", categoryId: "shopping", percent: "20" },
  ]);
  return (
    <div className="max-w-md">
      <ProportionsEditor
        rows={rows}
        categories={[
          { id: "groceries", name: "Groceries" },
          { id: "shopping", name: "Shopping" },
          { id: "dining", name: "Dining out" },
        ]}
        onChange={setRows}
        locale="en-GB"
        words={{
          legend: "Categories",
          none: "No categories: each transaction's category is chosen as it's added.",
          category: (row) => `Category ${String(row)}`,
          chooseCategory: "Choose a category",
          percent: (row) => `Share ${String(row)} (%)`,
          remove: (row) => `Remove category ${String(row)}`,
          add: "Add a category",
          total: (percent) => `Adds up to ${percent}`,
        }}
      />
    </div>
  );
}

/** Budget categories' icons beside their names, and the picker that chooses one. */
function CategoryIconsSample() {
  const [icon, setIcon] = useState<BudgetIcon | null>("shopping-cart");
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2 text-body">
        {(["house", "lightbulb", "utensils", null] as const).map((key) => (
          <li key={key ?? "none"} className="flex items-center gap-2 font-semibold">
            <CategoryIcon icon={key} />
            {key ?? "Uncategorised (the default tag)"}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 text-body">
        <IconPicker value={icon} label="Groceries's icon" onChange={setIcon} />
        Groceries
      </div>
    </div>
  );
}
