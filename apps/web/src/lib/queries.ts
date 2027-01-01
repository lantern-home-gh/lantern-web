// queries.ts: the hooks screens read server data through. Each wraps one endpoint with its key from query-keys.ts and
// its response schema from @app/shared, so screens never build requests themselves.

"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import * as z from "zod";
import {
  mealSlotsResponseSchema,
  mealTemplatesResponseSchema,
  mealWeekSchema,
  recipeSchema,
  recipesResponseSchema,
  type MealSlot,
  type MealTemplate,
  type MealWeek,
  type Recipe,
  type RecipeSummary,
  type Temporal,
  listsResponseSchema,
  listSyncsResponseSchema,
  recipeBoxImportsResponseSchema,
  productPairsResponseSchema,
  productSplitsResponseSchema,
  productsResponseSchema,
  uploadLinksResponseSchema,
  linksResponseSchema,
  waitingUploadsResponseSchema,
  storesResponseSchema,
  budgetsResponseSchema,
  budgetTieCandidatesResponseSchema,
  budgetCategoriesResponseSchema,
  budgetMonthSchema,
  budgetYearSchema,
  type BudgetYear,
  budgetEntriesResponseSchema,
  budgetBalancesResponseSchema,
  budgetRepeatsResponseSchema,
  budgetImportsResponseSchema,
  budgetMerchantPairsResponseSchema,
  budgetMerchantsResponseSchema,
  budgetImportCheckResponseSchema,
  type BudgetBalance,
  type BudgetRepeat,
  type BudgetImportsResponse,
  type BudgetMerchant,
  type BudgetMerchantPair,
  type BudgetImportCheckBody,
  type BudgetImportCheckResponse,
  type BudgetEntry,
  budgetPlanSchema,
  type BudgetCategory,
  type BudgetMonth,
  type BudgetPlan,
  type BudgetsResponse,
  type BudgetTieCandidate,
  dashboardSchema,
  balanceSchema,
  choreApprovalsSchema,
  choreDaySchema,
  choreHistorySchema,
  choresResponseSchema,
  ledgerResponseSchema,
  habitsResponseSchema,
  recapSchema,
  redemptionsResponseSchema,
  rewardsResponseSchema,
  routinesResponseSchema,
  type Chore,
  type Balance,
  type ChoreApproval,
  type ChoreDay,
  type ChoreHistory,
  type LedgerResponse,
  type Habit,
  type Recap,
  type Redemption,
  type RedemptionStatus,
  type Reward,
  type Routine,
  type Dashboard,
  type List,
  type Product,
  type UploadLink,
  type LinkView,
  type WaitingUpload,
  type ProductPair,
  type ProductSplit,
  type Store,
  apiFetch,
  calendarsResponseSchema,
  countdownsResponseSchema,
  deviceSchema,
  appTokensResponseSchema,
  devicesResponseSchema,
  eventSchema,
  holidayPlacesResponseSchema,
  householdSchema,
  integrationsStatusSchema,
  meResponseSchema,
  onboardingStepsSchema,
  type OnboardingSteps,
  memberRulesResponseSchema,
  membersResponseSchema,
  occurrencesResponseSchema,
  outboundFeedsResponseSchema,
  weatherCurrentResponseSchema,
  weatherForecastResponseSchema,
  type Calendar,
  type CalendarEvent,
  type Countdown,
  type AppToken,
  type Device,
  type HolidayPlace,
  type Household,
  type IntegrationsStatus,
  type ListSyncView,
  type RecipeBoxImport,
  type MeResponse,
  type Member,
  type MemberRule,
  type Occurrence,
  type OutboundFeed,
  type WeatherCurrentResponse,
  type WeatherForecastResponse,
  albumSchema,
  MAX_PHOTO_PAGE,
  photosResponseSchema,
  type Album,
  type PhotoOrder,
  type PhotosResponse,
  storageUsageSchema,
  keyHealthSchema,
  type KeyHealth,
  type StorageUsage,
  updateStatusSchema,
  type UpdateStatus,
  versionResponseSchema,
  type VersionResponse,
  immichAlbumsResponseSchema,
  immichConnectionResponseSchema,
  aiImportSchema,
  aiProviderResponseSchema,
  aiImportsResponseSchema,
  aiStatusSchema,
  inboxConnectionResponseSchema,
  type AiImport,
  type AiProviderView,
  type AiStatus,
  inboxMessagesResponseSchema,
  type InboxConnectionView,
  type InboxMessage,
  type ImmichAlbumChoice,
  type ImmichConnectionView,
} from "@app/shared";
import { fromWindow } from "./offline-window";
import { queryKeys } from "./query-keys";

/**
 * The signed-in person and their member.
 *
 * @param enabled - Whether to read it: false on a shared screen shown on a display, which `/me` answers with a 403.
 * @returns The query; its error is an `ApiError` with status 401 when the session has gone.
 */
export function useMe(enabled = true) {
  return useQuery<MeResponse>({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => apiFetch(meResponseSchema, "/me", { signal }),
    enabled,
  });
}

/**
 * The signed-in member's first steps for the Getting started card (`/me/onboarding`, SET-7), each done or not, worked
 * out by the server from the household's data. Always stale, so Home's remount on coming back from a step's screen,
 * and the window's focus, read it again and tick a step done there or on another device.
 *
 * @param enabled - Whether to read them: only while the card shows (never on a display, which gets a 403).
 * @returns The query; its data is the steps in order, ids the client doesn't know included.
 */
export function useOnboardingSteps(enabled: boolean) {
  return useQuery<OnboardingSteps["steps"]>({
    queryKey: queryKeys.onboarding,
    queryFn: async ({ signal }) =>
      (await apiFetch(onboardingStepsSchema, "/me/onboarding", { signal })).steps,
    enabled,
    staleTime: 0,
  });
}

/**
 * The list syncs (LST-6), never their tokens. Admins only.
 *
 * @param enabled - Whether to read them: only for an admin.
 * @returns The query.
 */
export function useListSyncs(enabled: boolean) {
  return useQuery<ListSyncView[]>({
    queryKey: queryKeys.listSyncs,
    queryFn: async ({ signal }) =>
      (await apiFetch(listSyncsResponseSchema, "/list-syncs", { signal })).syncs,
    enabled,
  });
}

/**
 * The newest recipe box imports (MEAL-3) with their progress. Admins only.
 *
 * @param enabled - Whether to read them: only for an admin.
 * @returns The query.
 */
export function useRecipeBoxImports(enabled: boolean) {
  return useQuery<RecipeBoxImport[]>({
    queryKey: queryKeys.recipeBoxImports,
    queryFn: async ({ signal }) =>
      (await apiFetch(recipeBoxImportsResponseSchema, "/recipe-box/imports", { signal })).imports,
    enabled,
  });
}

/**
 * The `active` filter a members list asks for: everyone is the filter left out. A sentinel rather than `undefined`,
 * which a default parameter takes for "not given" and turned into active members only, so Settings → Family never
 * listed the deactivated (#1390).
 *
 * @param active - `true`, `false`, or `"all"`.
 * @returns The filter, or `undefined` for everyone.
 */
export function membersFilter(active: boolean | "all"): boolean | undefined {
  return active === "all" ? undefined : active;
}

/**
 * The household's members in display order.
 *
 * @param active - `true` for the people on the display and in pickers (the default), `false` for the deactivated
 *   ones, `"all"` for everyone.
 * @returns The query.
 */
export function useMembers(active: boolean | "all" = true) {
  const filter = membersFilter(active);
  return useQuery<Member[]>({
    queryKey: queryKeys.members.list(filter),
    queryFn: ({ signal }) =>
      apiFetch(membersResponseSchema, "/members", { query: { active: filter }, signal }),
  });
}

/**
 * The household's settings (`/household`): time zone, week start, and clock format.
 *
 * @returns The query.
 */
export function useHousehold() {
  return useQuery<Household>({
    queryKey: queryKeys.household,
    queryFn: ({ signal }) => apiFetch(householdSchema, "/household", { signal }),
  });
}

/**
 * Whether chores earn points (RWD-8): the household's switch, read as on until the household has loaded.
 *
 * @returns True while points are on.
 */
export function usePointsOn(): boolean {
  return useHousehold().data?.settings.points ?? true;
}

/**
 * The occurrences of a range (`/events`), expanded on the server. On a display, a range inside its offline window
 * (DSP-8) starts from the window's copy, so it shows at once and without the server.
 *
 * @param range - Half-open UTC instants as ISO text.
 * @param range.start - Where it starts.
 * @param range.end - Where it ends.
 * @returns The query; the data is kept while the next range loads, so paging never blanks the grid.
 */
export function useOccurrences(range: { start: string; end: string }) {
  const client = useQueryClient();
  return useQuery<Occurrence[]>({
    queryKey: queryKeys.events.range(range.start, range.end),
    queryFn: ({ signal }) =>
      apiFetch(occurrencesResponseSchema, "/events", { query: range, signal }),
    initialData: () => fromWindow(client, range)?.occurrences,
    initialDataUpdatedAt: () => fromWindow(client, range)?.updatedAt,
    placeholderData: (previous) => previous,
  });
}

/**
 * The local calendars (`/calendars`).
 *
 * @returns The query.
 */
export function useCalendars() {
  return useQuery<Calendar[]>({
    queryKey: queryKeys.calendars.list,
    queryFn: ({ signal }) => apiFetch(calendarsResponseSchema, "/calendars", { signal }),
  });
}

/**
 * The countries Lantern has holidays for (`/holidays/countries`, CAL-9), named in the household's language.
 *
 * @returns The query; the list doesn't change, so it is never refetched.
 */
export function useHolidayCountries() {
  return useQuery<HolidayPlace[]>({
    queryKey: queryKeys.holidays.countries,
    queryFn: ({ signal }) =>
      apiFetch(holidayPlacesResponseSchema, "/holidays/countries", { signal }),
    staleTime: Infinity,
  });
}

/**
 * A country's regions with their own holidays (`/holidays/countries/:country/regions`).
 *
 * @param country - The country code, or `null` before one is chosen.
 * @returns The query, idle until there is a country.
 */
export function useHolidayRegions(country: string | null) {
  return useQuery<HolidayPlace[]>({
    queryKey: queryKeys.holidays.regions(country ?? ""),
    queryFn: ({ signal }) =>
      apiFetch(holidayPlacesResponseSchema, `/holidays/countries/${country ?? ""}/regions`, {
        signal,
      }),
    enabled: country !== null,
    staleTime: Infinity,
  });
}

/**
 * The integrations status (`/integrations/status`, OPS-3); admins only. Refetched every minute as well, since a feed
 * being fetched by a calendar app announces nothing.
 *
 * @param enabled - Whether to ask (false for anyone but an admin, who would get a 403).
 * @returns The query.
 */
export function useIntegrationsStatus(enabled: boolean) {
  return useQuery<IntegrationsStatus>({
    queryKey: queryKeys.calendars.integrations,
    queryFn: ({ signal }) => apiFetch(integrationsStatusSchema, "/integrations/status", { signal }),
    enabled,
    refetchInterval: 60_000,
  });
}

/**
 * The household's Immich connection (PHO-1), never its key; null while Immich isn't connected. Admins only.
 *
 * @param enabled - Whether to read it: only for an admin.
 * @returns The query.
 */
export function useImmichConnection(enabled: boolean) {
  return useQuery<ImmichConnectionView | null>({
    queryKey: queryKeys.immich.connection,
    queryFn: async ({ signal }) =>
      (await apiFetch(immichConnectionResponseSchema, "/integrations/immich", { signal }))
        .connection,
    enabled,
  });
}

/**
 * Whether AI is on (AI-1): with the provider at None, no screen shows any AI. Read only where AI could show, and off
 * for the contributor, who can't read it.
 *
 * @param enabled - Whether to read it.
 * @returns The query; off until it has answered.
 */
export function useAiStatus(enabled: boolean) {
  return useQuery<AiStatus>({
    queryKey: queryKeys.ai.status,
    queryFn: ({ signal }) => apiFetch(aiStatusSchema, "/ai/status", { signal }),
    enabled,
  });
}

/**
 * The household's AI provider (AI-1), never its key; null for None. Admins only.
 *
 * @param enabled - Whether to read it: only for an admin.
 * @returns The query.
 */
export function useAiProvider(enabled: boolean) {
  return useQuery<AiProviderView | null>({
    queryKey: queryKeys.ai.provider,
    queryFn: async ({ signal }) =>
      (await apiFetch(aiProviderResponseSchema, "/settings/ai", { signal })).provider,
    enabled,
  });
}

/**
 * The newest AI imports (AI-2), newest first. Adults and admins.
 *
 * @param enabled - Whether to read them.
 * @returns The query.
 */
export function useAiImports(enabled: boolean) {
  return useQuery<AiImport[]>({
    queryKey: queryKeys.aiImports.list,
    queryFn: async ({ signal }) =>
      (await apiFetch(aiImportsResponseSchema, "/ai/imports", { signal })).imports,
    enabled,
  });
}

/**
 * One AI import, for its review (AI-4).
 *
 * @param id - The import.
 * @returns The query.
 */
export function useAiImport(id: string) {
  return useQuery<AiImport>({
    queryKey: queryKeys.aiImports.one(id),
    queryFn: ({ signal }) => apiFetch(aiImportSchema, `/ai/imports/${id}`, { signal }),
  });
}

/**
 * The household's mailbox (EML-1), never its password; null while none is connected. Admins only.
 *
 * @param enabled - Whether to read it: only for an admin.
 * @returns The query.
 */
export function useInboxConnection(enabled: boolean) {
  return useQuery<InboxConnectionView | null>({
    queryKey: queryKeys.inbox.connection,
    queryFn: async ({ signal }) =>
      (await apiFetch(inboxConnectionResponseSchema, "/settings/inbox", { signal })).connection,
    enabled,
  });
}

/**
 * The inbox's processing log (EML-4), newest first, a page of 50 at a time. Admins only.
 *
 * @param enabled - Whether to read it: only for an admin.
 * @returns The infinite query; each page's `next` is the id the following page starts after.
 */
export function useInboxMessages(enabled: boolean) {
  return useInfiniteQuery<
    { messages: InboxMessage[]; next: string | null },
    Error,
    { pages: { messages: InboxMessage[]; next: string | null }[] },
    readonly unknown[],
    string | null
  >({
    queryKey: queryKeys.inbox.messages,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) =>
      apiFetch(inboxMessagesResponseSchema, "/inbox/messages", {
        query: pageParam === null ? {} : { after: pageParam },
        signal,
      }),
    getNextPageParam: (page) => page.next,
    enabled,
  });
}

/**
 * The Immich albums an admin can choose (PHO-5): every one the stored key sees, and chosen ones it no longer does.
 *
 * @param enabled - Whether to read them: only while Immich is connected, for an admin.
 * @returns The query.
 */
export function useImmichAlbums(enabled: boolean) {
  return useQuery<ImmichAlbumChoice[]>({
    queryKey: queryKeys.immich.albums,
    queryFn: async ({ signal }) =>
      (await apiFetch(immichAlbumsResponseSchema, "/integrations/immich/albums", { signal }))
        .albums,
    enabled,
  });
}

/**
 * Whether the push and link key pairs read under the server's APP_SECRET_KEY (`/settings/keys`, #1942); admins only.
 * It changes only with a restore, a changed key, or an admin's reset, which refreshes it itself.
 *
 * @param enabled - Whether to ask (false for anyone but an admin, who would get a 403).
 * @returns The query.
 */
export function useKeyHealth(enabled: boolean) {
  return useQuery<KeyHealth>({
    queryKey: queryKeys.keyHealth,
    queryFn: ({ signal }) => apiFetch(keyHealthSchema, "/settings/keys", { signal }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/**
 * How full Lantern's storage is (`/storage`, PHO-6); admins only. It fills slowly, so it is read again only every few
 * minutes, when a screen asks; a threshold changed in Settings refreshes it through its `household` key.
 *
 * @param enabled - Whether to ask (false for anyone but an admin, who would get a 403).
 * @param staleTime - How old an answer may be as the caller opens, in milliseconds: five minutes by default, for the top
 *   bar, and 0 for the Storage screen, where someone may have just made room.
 * @returns The query.
 */
export function useStorageUsage(enabled: boolean, staleTime: number = 5 * 60_000) {
  return useQuery<StorageUsage>({
    queryKey: queryKeys.storage,
    queryFn: ({ signal }) => apiFetch(storageUsageSchema, "/storage", { signal }),
    enabled,
    staleTime,
  });
}

/**
 * The update check's answer (`/updates`, OPS-4); admins only. The worker reads Gitea twice a day and sends an `update`
 * notice after each check, so the query refetches only on that notice or once an hour.
 *
 * @param enabled - Whether to ask (false for anyone but an admin, who would get a 403).
 * @returns The query.
 */
export function useUpdateStatus(enabled: boolean) {
  return useQuery<UpdateStatus>({
    queryKey: queryKeys.update,
    queryFn: ({ signal }) => apiFetch(updateStatusSchema, "/updates", { signal }),
    enabled,
    staleTime: 60 * 60_000,
  });
}

/**
 * The server's release (`/version`, public), for What's new (OPS-8). Kept to the usual freshness, so one restored from
 * the offline cache is read again as the app mounts.
 *
 * @param enabled - Whether to ask: not in the browser demo, which shows no What's new.
 * @returns The query.
 */
export function useVersion(enabled: boolean) {
  return useQuery<VersionResponse>({
    queryKey: queryKeys.version,
    queryFn: ({ signal }) => apiFetch(versionResponseSchema, "/version", { signal }),
    enabled,
  });
}

/**
 * The household's outbound feeds, without their links (`/calendar-feeds`, CAL-12); admins and adults.
 *
 * @returns The query.
 */
export function useOutboundFeeds() {
  return useQuery<OutboundFeed[]>({
    queryKey: queryKeys.outboundFeeds.list,
    queryFn: ({ signal }) => apiFetch(outboundFeedsResponseSchema, "/calendar-feeds", { signal }),
  });
}

/**
 * The countdowns still to come, soonest first (`/countdowns`, CAL-10).
 *
 * @returns The query.
 */
export function useCountdowns() {
  return useQuery<Countdown[]>({
    queryKey: queryKeys.countdowns.list,
    queryFn: ({ signal }) => apiFetch(countdownsResponseSchema, "/countdowns", { signal }),
  });
}

/**
 * The keyword rules that assign members to events (`/member-rules`, CAL-2), in the order they're tried.
 *
 * @returns The query.
 */
export function useMemberRules() {
  return useQuery<MemberRule[]>({
    queryKey: queryKeys.memberRules.list,
    queryFn: ({ signal }) => apiFetch(memberRulesResponseSchema, "/member-rules", { signal }),
  });
}

/**
 * A subscribed calendar's hidden events (`/calendars/:id/hidden-events`, CAL-7), for Settings to show again.
 *
 * @param calendarId - The calendar.
 * @returns The query.
 */
export function useHiddenEvents(calendarId: string) {
  return useQuery<CalendarEvent[]>({
    queryKey: queryKeys.events.hidden(calendarId),
    queryFn: ({ signal }) =>
      apiFetch(z.array(eventSchema), `/calendars/${calendarId}/hidden-events`, { signal }),
  });
}

/**
 * The signed-in person's app sign-ins (`/me/app-tokens`), for More → Phones.
 *
 * @returns The query.
 */
export function useAppTokens() {
  return useQuery<AppToken[]>({
    queryKey: queryKeys.appTokens,
    queryFn: async ({ signal }) =>
      (await apiFetch(appTokensResponseSchema, "/me/app-tokens", { signal })).tokens,
  });
}

/**
 * Every paired display (`/devices`), for the Displays settings screen; admins only.
 *
 * @returns The query.
 */
export function useDevices() {
  return useQuery<Device[]>({
    queryKey: queryKeys.devices.list,
    queryFn: ({ signal }) => apiFetch(devicesResponseSchema, "/devices", { signal }),
  });
}

/**
 * The display's own record (`/devices/current`); a 401 means it isn't paired.
 *
 * @returns The query; never retried, so an unpaired display learns at once.
 */
export function useCurrentDevice() {
  return useQuery<Device>({
    queryKey: queryKeys.devices.current,
    queryFn: ({ signal }) => apiFetch(deviceSchema, "/devices/current", { signal }),
    retry: false,
  });
}

/**
 * The weather now and today's high and low, for the header (CAL-3). The worker's refreshes publish `weather` notices,
 * so this refetches when there is something new.
 *
 * @returns The query.
 */
export function useCurrentWeather() {
  return useQuery<WeatherCurrentResponse>({
    queryKey: queryKeys.weather.current,
    queryFn: () => apiFetch(weatherCurrentResponseSchema, "/weather/current"),
  });
}

/**
 * The forecast's hours and days, for the forecast sheet and events (CAL-3).
 *
 * @param enabled - Whether to fetch yet; the header's sheet waits until it opens.
 * @returns The query.
 */
export function useWeatherForecast(enabled = true) {
  return useQuery<WeatherForecastResponse>({
    queryKey: queryKeys.weather.forecast,
    queryFn: () => apiFetch(weatherForecastResponseSchema, "/weather/forecast"),
    enabled,
  });
}

/**
 * Every list with its items (`/lists`, LST-1). Mounted by the app's and the display's shells, not only the Lists
 * screen, so the board is in the offline cache before the network goes (DSP-8).
 *
 * @param enabled - False for a principal that doesn't see lists (the contributor).
 * @returns The query.
 */
export function useListBoard(enabled = true) {
  return useQuery<List[]>({
    queryKey: queryKeys.lists.board,
    queryFn: ({ signal }) => apiFetch(listsResponseSchema, "/lists", { signal }),
    enabled,
  });
}

/**
 * The household's products (`/products`, LST-10) with the keys that find them, for filing and naming items added
 * offline as the server will.
 *
 * @param enabled - False for a principal that doesn't see lists.
 * @returns The query.
 */
export function useProducts(enabled = true) {
  return useQuery<Product[]>({
    queryKey: queryKeys.products.list,
    queryFn: ({ signal }) => apiFetch(productsResponseSchema, "/products", { signal }),
    enabled,
  });
}

/**
 * The pairs of products the AI found close and nobody has decided yet (`/products/duplicates`, AI-7), the newest
 * first.
 *
 * @param enabled - False to skip the request, such as while AI is off.
 * @returns The query.
 */
export function useDuplicatePairs(enabled = true) {
  return useQuery<ProductPair[]>({
    queryKey: queryKeys.products.duplicates,
    queryFn: ({ signal }) =>
      apiFetch(productPairsResponseSchema, "/products/duplicates", { signal }),
    enabled,
  });
}

/**
 * The products whose names may be several things, waiting for an adult to split or keep them (`/products/splits`,
 * LST-12), the newest first.
 *
 * @returns The query.
 */
export function useProductSplits() {
  return useQuery<ProductSplit[]>({
    queryKey: queryKeys.products.splits,
    queryFn: ({ signal }) => apiFetch(productSplitsResponseSchema, "/products/splits", { signal }),
  });
}

/**
 * The household's stores (`/stores`, LST-9), each with its layout, in the household's order.
 *
 * @param enabled - False for a principal that doesn't see lists.
 * @returns The query.
 */
export function useStores(enabled = true) {
  return useQuery<Store[]>({
    queryKey: queryKeys.stores.list,
    queryFn: ({ signal }) => apiFetch(storesResponseSchema, "/stores", { signal }),
    enabled,
  });
}

/**
 * The arrangement of Home's cards the caller sees (`/me/dashboard`, DASH-2): the member's own, or the household's.
 *
 * @returns The query.
 */
export function useDashboard() {
  return useQuery<Dashboard>({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => apiFetch(dashboardSchema, "/me/dashboard", { signal }),
  });
}

/**
 * A member's points balance, which may be below zero (`/members/:id/balance`, RWD-1).
 *
 * @param memberId - The member.
 * @returns The query.
 */
export function useBalance(memberId: string) {
  return useQuery<Balance>({
    queryKey: queryKeys.points.balance(memberId),
    queryFn: ({ signal }) => apiFetch(balanceSchema, `/members/${memberId}/balance`, { signal }),
  });
}

/**
 * A member's latest points entries, newest first (`/members/:id/ledger`, RWD-1).
 *
 * @param memberId - The member.
 * @param limit - How many, up to 100.
 * @returns The query; the shorter list stays on screen while a longer one loads.
 */
export function useLedger(memberId: string, limit: number) {
  return useQuery<LedgerResponse>({
    queryKey: queryKeys.points.ledger(memberId, limit),
    queryFn: ({ signal }) =>
      apiFetch(ledgerResponseSchema, `/members/${memberId}/ledger`, {
        query: { limit: String(limit) },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

/**
 * The completions waiting for an adult's approval, oldest first (`/chores/approvals`, CHR-1).
 *
 * @returns The query.
 */
export function useChoreApprovals() {
  return useQuery<ChoreApproval[]>({
    queryKey: queryKeys.chores.approvals,
    queryFn: ({ signal }) => apiFetch(choreApprovalsSchema, "/chores/approvals", { signal }),
  });
}

/**
 * Each member's chores over a span: due and done by day, anyone's, the missed, and the points (`/chores/history`,
 * CHR-6).
 *
 * @param start - The first day.
 * @param end - The last day, up to 31 days on.
 * @returns The query; the span before stays on screen while the next loads.
 */
export function useChoreHistory(start: Temporal.PlainDate, end: Temporal.PlainDate) {
  return useQuery<ChoreHistory>({
    queryKey: queryKeys.chores.history(start.toString(), end.toString()),
    queryFn: ({ signal }) =>
      apiFetch(choreHistorySchema, "/chores/history", {
        query: { start: start.toString(), end: end.toString() },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

/**
 * Every routine, paused ones too, with its steps (`/routines`, CHR-5).
 *
 * @param enabled - False for someone who never needs the list.
 * @returns The query.
 */
export function useRoutines(enabled = true) {
  return useQuery<Routine[]>({
    queryKey: queryKeys.routines.list,
    queryFn: ({ signal }) => apiFetch(routinesResponseSchema, "/routines", { signal }),
    enabled,
  });
}

/**
 * The household's habits, paused ones too, each with its progress and streak today (`/habits`, RWD-6).
 *
 * @param enabled - False for the contributor, who reads none.
 * @returns The query.
 */
export function useHabits(enabled = true) {
  return useQuery<Habit[]>({
    queryKey: queryKeys.habits.list,
    queryFn: ({ signal }) => apiFetch(habitsResponseSchema, "/habits", { signal }),
    enabled,
  });
}

/**
 * A week's recap for each member (`/recap`, RWD-7).
 *
 * @param week - The week's first day.
 * @returns The query.
 */
export function useRecap(week: Temporal.PlainDate) {
  return useQuery<Recap>({
    queryKey: queryKeys.recap(week.toString()),
    queryFn: ({ signal }) =>
      apiFetch(recapSchema, "/recap", { signal, query: { week: week.toString() } }),
  });
}

/**
 * The reward catalog, cheapest first, those out of reach too (`/rewards`, RWD-3).
 *
 * @param enabled - False while points are off, or for the contributor, who reads none.
 * @returns The query.
 */
export function useRewards(enabled = true) {
  return useQuery<Reward[]>({
    queryKey: queryKeys.rewards.list,
    queryFn: ({ signal }) => apiFetch(rewardsResponseSchema, "/rewards", { signal }),
    enabled,
  });
}

/**
 * The household's reward requests, newest first (`/redemptions`, RWD-4).
 *
 * @param status - Only those standing so; every one when left out.
 * @param enabled - False while points are off, or for the contributor.
 * @returns The query.
 */
export function useRedemptions(status?: RedemptionStatus, enabled = true) {
  return useQuery<Redemption[]>({
    queryKey: queryKeys.redemptions.list(status),
    queryFn: ({ signal }) =>
      apiFetch(redemptionsResponseSchema, "/redemptions", {
        signal,
        query: status === undefined ? {} : { status },
      }),
    enabled,
  });
}

/**
 * Every chore, paused ones too, for the editor (`/chores`, CHR-1).
 *
 * @param enabled - False for someone who can't change chores, who never needs it.
 * @returns The query.
 */
export function useChores(enabled = true) {
  return useQuery<Chore[]>({
    queryKey: queryKeys.chores.list,
    queryFn: ({ signal }) => apiFetch(choresResponseSchema, "/chores", { signal }),
    enabled,
  });
}

/**
 * A day's chores by member and anyone's, with what was done and each column's balance (`/chores/occurrences`, CHR-3).
 * Screens read it through `useChoreDayView`, which folds in the writes still waiting.
 *
 * @param date - The day, by the household's clock.
 * @param enabled - Whether to fetch it: not for the contributor, who reads no chores (APP-5).
 * @returns The query; the day before stays on screen while the next loads.
 */
export function useChoreDay(date: Temporal.PlainDate, enabled = true) {
  return useQuery<ChoreDay>({
    ...choreDayQuery(date),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/**
 * The query for a day's chores, shared by {@link useChoreDay} and the Chores screen's week, which reads seven days at
 * once (#1283), so each day is cached once whichever asked.
 *
 * @param date - The day, by the household's clock.
 * @returns Its key and its fetch.
 */
export function choreDayQuery(date: Temporal.PlainDate) {
  return {
    queryKey: queryKeys.chores.day(date.toString()),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      apiFetch(choreDaySchema, "/chores/occurrences", { query: { date: date.toString() }, signal }),
  };
}

/** No products' names, before they load. */
const NO_NAMES: ReadonlyMap<string, string> = new Map();

/**
 * The products' names by id.
 *
 * @param products - The products.
 * @returns Their names.
 */
function namesOf(products: readonly Product[]): ReadonlyMap<string, string> {
  return new Map(products.map((product) => [product.id, product.name]));
}

/**
 * The products' names by id (LST-10), so a recipe's lines show their product's, renamed or merged since: the same
 * query as {@link useProducts}.
 *
 * @returns The names; none until the products load.
 */
export function useProductNames(): ReadonlyMap<string, string> {
  return (
    useQuery({
      queryKey: queryKeys.products.list,
      queryFn: ({ signal }) => apiFetch(productsResponseSchema, "/products", { signal }),
      select: namesOf,
    }).data ?? NO_NAMES
  );
}

/**
 * The recipe box (`/recipes`, MEAL-3): every live recipe's summary, favourites first.
 *
 * @param enabled - False until it's wanted.
 * @returns The query.
 */
export function useRecipes(enabled = true) {
  return useQuery<RecipeSummary[]>({
    queryKey: queryKeys.recipes.list,
    queryFn: ({ signal }) => apiFetch(recipesResponseSchema, "/recipes", { signal }),
    enabled,
  });
}

/**
 * One recipe (`/recipes/:id`), in full: what cook mode reads.
 *
 * @param id - The recipe, or null for none.
 * @returns The query.
 */
export function useRecipe(id: string | null) {
  return useQuery<Recipe>({
    queryKey: queryKeys.recipes.detail(id ?? ""),
    queryFn: ({ signal }) => apiFetch(recipeSchema, `/recipes/${id ?? ""}`, { signal }),
    enabled: id !== null,
  });
}

/**
 * Several recipes in full, as a day's or week's meals name them (MEAL-4's preview), each through its own recipe query,
 * so a recipe already open is read from the cache.
 *
 * @param ids - The recipes.
 * @param enabled - False until they're wanted.
 * @returns The recipes by id once none is loading (one that fails, such as one deleted since, is left out), or
 *   undefined while any loads.
 */
export function useRecipesById(
  ids: readonly string[],
  enabled: boolean,
): ReadonlyMap<string, Recipe> | undefined {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.recipes.detail(id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch(recipeSchema, `/recipes/${id}`, { signal }),
      enabled,
    })),
  });
  if (!enabled || results.some((result) => result.isPending)) return undefined;
  return new Map(
    results.flatMap((result) => (result.data === undefined ? [] : [[result.data.id, result.data]])),
  );
}

/**
 * The planner's slots (`/meal-slots`, MEAL-1), hidden ones too.
 *
 * @param enabled - False until they're wanted.
 * @returns The query.
 */
export function useMealSlots(enabled = true) {
  return useQuery<MealSlot[]>({
    queryKey: queryKeys.mealSlots.list,
    queryFn: ({ signal }) => apiFetch(mealSlotsResponseSchema, "/meal-slots", { signal }),
    enabled,
  });
}

/**
 * The household's template weeks (`/meal-templates`, MEAL-8), by name.
 *
 * @param enabled - Whether they're wanted: for those who may plan, and displays.
 * @returns The query.
 */
export function useMealTemplates(enabled: boolean) {
  return useQuery<MealTemplate[]>({
    queryKey: queryKeys.mealTemplates.list,
    queryFn: ({ signal }) => apiFetch(mealTemplatesResponseSchema, "/meal-templates", { signal }),
    enabled,
  });
}

/**
 * A week of the planner (`/meal-plan?week=`, MEAL-2). While the next week loads, the last one stays on screen.
 *
 * @param start - The week's first day, by the household's week start.
 * @param enabled - False until it's wanted.
 * @returns The query.
 */
export function useMealWeek(start: Temporal.PlainDate, enabled = true) {
  const week = start.toString();
  return useQuery<MealWeek>({
    queryKey: queryKeys.mealPlan.week(week),
    queryFn: ({ signal }) => apiFetch(mealWeekSchema, "/meal-plan", { query: { week }, signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** How many photos a page of the library holds. */
const PHOTO_PAGE = 60;

/**
 * The library a page at a time, newest first (`GET /photos`), all of it or one album's; the next page is asked for as
 * the grid's end comes into view.
 *
 * @param album - An album's id, Recently added's (`recent`), or null for every photo.
 * @returns The infinite query.
 */
export function usePhotos(album: string | null) {
  return useInfiniteQuery<
    PhotosResponse,
    Error,
    { pages: PhotosResponse[] },
    readonly unknown[],
    string | null
  >({
    queryKey: queryKeys.photos.list(album),
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) =>
      apiFetch(photosResponseSchema, "/photos", {
        query: {
          limit: PHOTO_PAGE,
          ...(album === null ? {} : { album }),
          ...(pageParam === null ? {} : { after: pageParam }),
        },
        signal,
      }),
    getNextPageParam: (page) => page.next,
  });
}

/**
 * The newest page of the library, or of one album, without the rest (`GET /photos`): what Home's photos card chooses
 * from.
 *
 * @param album - An album's id, Recently added's (`recent`), or null for every photo.
 * @param order - Newest by when taken, or by when added; the server cuts the page by it too.
 * @param enabled - False until it's wanted.
 * @returns The query.
 */
export function useNewestPhotos(album: string | null, order: PhotoOrder, enabled = true) {
  return useQuery<PhotosResponse>({
    queryKey: queryKeys.photos.card(album, order),
    queryFn: ({ signal }) =>
      apiFetch(photosResponseSchema, "/photos", {
        query: { limit: MAX_PHOTO_PAGE, order, ...(album === null ? {} : { album }) },
        signal,
      }),
    enabled,
  });
}

/**
 * The relatives' uploads waiting for an adult (`/uploads`, PHO-8), the newest first.
 *
 * @param enabled - False to skip the request, for anyone but an adult or admin.
 * @returns The query.
 */
export function useWaitingUploads(enabled: boolean) {
  return useQuery<WaitingUpload[]>({
    queryKey: queryKeys.uploads.waiting,
    queryFn: ({ signal }) => apiFetch(waitingUploadsResponseSchema, "/uploads", { signal }),
    enabled,
  });
}

/**
 * The upload links adults made for relatives (`/upload-links`, PHO-8), newest first.
 *
 * @param enabled - False to skip the request, for anyone but an adult or admin.
 * @returns The query.
 */
export function useUploadLinks(enabled: boolean) {
  return useQuery<UploadLink[]>({
    queryKey: queryKeys.uploads.links,
    queryFn: ({ signal }) => apiFetch(uploadLinksResponseSchema, "/upload-links", { signal }),
    enabled,
  });
}

/**
 * The household's links to other households (`GET /links`, LNK-2), each with what it shares and receives; admins only.
 *
 * @param enabled - Whether to read them: only for an admin.
 * @returns The query.
 */
export function useLinks(enabled: boolean) {
  return useQuery<LinkView[]>({
    queryKey: queryKeys.links,
    queryFn: async ({ signal }) =>
      (await apiFetch(linksResponseSchema, "/links", { signal })).links,
    enabled,
  });
}

/**
 * The household's albums (`GET /albums`), Recently added first; a contributor's are only those shared with them.
 *
 * @returns The query.
 */
export function useAlbums() {
  return useQuery<Album[]>({
    queryKey: queryKeys.albums.list,
    queryFn: ({ signal }) => apiFetch(z.array(albumSchema), "/albums", { signal }),
  });
}

/**
 * The budgets the signed-in adult may open: their own, made on first use, then those shared with them (BUD-1).
 *
 * @param enabled - False for anyone but an adult or admin, and while the budget is off, when the server refuses.
 * @returns The query.
 */
export function useBudgets(enabled: boolean) {
  return useQuery<BudgetsResponse>({
    queryKey: queryKeys.budget.list,
    queryFn: ({ signal }) => apiFetch(budgetsResponseSchema, "/budgets", { signal }),
    enabled,
  });
}

/**
 * The household's budget categories, archived ones too, income first (BUD-2).
 *
 * @param enabled - As {@link useBudgets}.
 * @returns The query.
 */
export function useBudgetCategories(enabled: boolean) {
  return useQuery<BudgetCategory[]>({
    queryKey: queryKeys.budget.categories,
    queryFn: async ({ signal }) =>
      (await apiFetch(budgetCategoriesResponseSchema, "/budget/categories", { signal })).categories,
    enabled,
  });
}

/**
 * A budget's month as its figures (BUD-6), or the Household view's.
 *
 * @param id - A budget's id, or `household`.
 * @param month - The month.
 * @param enabled - As {@link useBudgets}, and false until the budget is known.
 * @returns The query.
 */
export function useBudgetMonth(id: string, month: Temporal.PlainYearMonth, enabled: boolean) {
  return useQuery<BudgetMonth>({
    queryKey: queryKeys.budget.month(id, month.toString()),
    queryFn: ({ signal }) =>
      apiFetch(budgetMonthSchema, `/budgets/${id}/month`, {
        signal,
        query: { month: month.toString() },
      }),
    enabled,
  });
}

/**
 * A budget's plan for one month, with the amounts and arithmetic behind each category's (BUD-2).
 *
 * @param id - The budget.
 * @param month - The month.
 * @param enabled - As {@link useBudgetMonth}; the owner's own budget, where the plan is edited.
 * @returns The query.
 */
export function useBudgetPlan(id: string, month: Temporal.PlainYearMonth, enabled: boolean) {
  return useQuery<BudgetPlan>({
    queryKey: queryKeys.budget.plan(id, month.toString()),
    queryFn: ({ signal }) =>
      apiFetch(budgetPlanSchema, `/budgets/${id}/plan`, {
        signal,
        query: { month: month.toString() },
      }),
    enabled,
  });
}

/**
 * A month's transactions in one or more budgets, each with its share there, newest day first (BUD-3): one budget's, or
 * the Household view's several merged.
 *
 * @param ids - The budgets.
 * @param month - The month.
 * @param filter - Words to find in the payee or note, and a category, both empty for none.
 * @param filter.q - The words.
 * @param filter.category - The category's id.
 * @returns Every budget's transactions merged, whether any is still loading, and whether any failed.
 */
export function useBudgetEntries(
  ids: readonly string[],
  month: Temporal.PlainYearMonth,
  filter: { readonly q: string; readonly category: string },
) {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.budgetEntries(id, month.toString(), filter.q, filter.category),
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (
          await apiFetch(budgetEntriesResponseSchema, `/budgets/${id}/entries`, {
            signal,
            query: {
              month: month.toString(),
              ...(filter.q === "" ? {} : { q: filter.q }),
              ...(filter.category === "" ? {} : { category: filter.category }),
            },
          })
        ).entries,
    })),
  });
  const entries: BudgetEntry[] = results
    .flatMap((result) => result.data ?? [])
    // ISO days sort as text; newest first, as each budget's read is.
    .sort((a, b) => b.date.toString().localeCompare(a.date.toString()));
  return {
    entries,
    pending: results.some((result) => result.isPending),
    failed: results.some((result) => result.isError),
  };
}

/**
 * A budget's year as its figures (BUD-6), or the Household view's.
 *
 * @param id - A budget's id, or `household`.
 * @param year - The year.
 * @param enabled - False until the budget is known.
 * @returns The query.
 */
export function useBudgetYear(id: string, year: number, enabled: boolean) {
  return useQuery<BudgetYear>({
    queryKey: queryKeys.budget.year(id, year),
    queryFn: ({ signal }) =>
      apiFetch(budgetYearSchema, `/budgets/${id}/year`, { signal, query: { year: String(year) } }),
    enabled,
  });
}

/**
 * The signed-in adult's balance with each adult they share costs with, and the items behind it (BUD-5).
 *
 * @param enabled - As {@link useBudgets}.
 * @returns The query.
 */
export function useBudgetBalances(enabled: boolean) {
  return useQuery<BudgetBalance[]>({
    queryKey: queryKeys.budgetBalances,
    queryFn: async ({ signal }) =>
      (await apiFetch(budgetBalancesResponseSchema, "/budget/balances", { signal })).balances,
    enabled,
  });
}

/**
 * The signed-in adult's monthly repeats still going (BUD-3).
 *
 * @param enabled - As {@link useBudgets}.
 * @returns The query.
 */
export function useBudgetRepeats(enabled: boolean) {
  return useQuery<BudgetRepeat[]>({
    queryKey: queryKeys.budgetRepeats,
    queryFn: async ({ signal }) =>
      (await apiFetch(budgetRepeatsResponseSchema, "/budget/repeats", { signal })).repeats,
    enabled,
  });
}

/**
 * The signed-in adult's statement accounts, with the column mappings their files were read by, and their latest
 * imports (BUD-7).
 *
 * @param enabled - As {@link useBudgets}.
 * @returns The query.
 */
export function useBudgetImports(enabled: boolean) {
  return useQuery<BudgetImportsResponse>({
    queryKey: queryKeys.budgetImports,
    queryFn: ({ signal }) => apiFetch(budgetImportsResponseSchema, "/budget/imports", { signal }),
    enabled,
  });
}

/**
 * The household's merchants by name, archived ones too, as the signed-in adult sees them (BUD-9).
 *
 * @param enabled - As {@link useBudgets}.
 * @returns The query.
 */
export function useBudgetMerchants(enabled: boolean) {
  return useQuery<BudgetMerchant[]>({
    queryKey: queryKeys.budgetMerchants,
    queryFn: async ({ signal }) =>
      (await apiFetch(budgetMerchantsResponseSchema, "/budget/merchants", { signal })).merchants,
    enabled,
  });
}

/**
 * The pairs of merchants marked not the same (BUD-9, #1830), which the Merchants page leaves out of its merges.
 *
 * @param enabled - As {@link useBudgets}.
 * @returns The query.
 */
export function useMerchantPairs(enabled: boolean) {
  return useQuery<BudgetMerchantPair[]>({
    queryKey: queryKeys.budgetMerchantPairs,
    queryFn: async ({ signal }) =>
      (await apiFetch(budgetMerchantPairsResponseSchema, "/budget/merchants/pairs", { signal }))
        .pairs,
    enabled,
  });
}

/**
 * A statement's lines checked before importing (BUD-7): those imported into the account before, and the transactions
 * already in the budget the others may be. A POST that writes nothing.
 *
 * @param accountId - The account the file goes into, or null for a new one.
 * @param lines - The file's lines with their places, as the wire carries them.
 * @param fileKey - What the lines were read from, the file and its mapping, which names the answer in the cache.
 * @returns The query: a result per line, in order.
 */
export function useImportCheck(
  accountId: string | null,
  lines: BudgetImportCheckBody["lines"],
  fileKey: string,
) {
  return useQuery<BudgetImportCheckResponse>({
    queryKey: [...queryKeys.budgetImports, "check", accountId ?? "new", fileKey],
    queryFn: ({ signal }) =>
      apiFetch(budgetImportCheckResponseSchema, "/budget/imports/check", {
        method: "POST",
        body: { accountId, lines: [...lines] },
        signal,
      }),
    enabled: lines.length > 0,
  });
}

/**
 * What a transaction's tie can be chosen from (BUD-10): the signed-in adult's own untied transactions of the other
 * kind from any month, nearest its day first, a page the search narrows. The last answer stays while the next loads.
 *
 * @param entryId - The transaction, which the adult paid.
 * @param q - Words to find in the payee; empty for none.
 * @param enabled - False until the chooser shows.
 * @returns The query.
 */
export function useTieCandidates(entryId: string, q: string, enabled: boolean) {
  const trimmed = q.trim();
  return useQuery<BudgetTieCandidate[]>({
    queryKey: queryKeys.budgetTieCandidates(entryId, trimmed),
    queryFn: async ({ signal }) =>
      (
        await apiFetch(budgetTieCandidatesResponseSchema, "/budget/ties/candidates", {
          signal,
          query: { entry: entryId, ...(trimmed === "" ? {} : { q: trimmed }) },
        })
      ).candidates,
    placeholderData: keepPreviousData,
    enabled,
  });
}
