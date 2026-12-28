// query-keys.ts: TanStack Query keys for the app and the display. Every key starts with the entity name
// the change notices use (SPEC Section 4.4), so a notice for `member` invalidates every member query with one call.

import type { ChangeEntity, PhotoOrder } from "@app/shared";

/**
 * The first element of every query key: an entity a change notice can name (`ChangeEntity`), or `me` and `app_token`,
 * which no notice names, refetched by the screens that change them.
 */
export type QueryEntity = ChangeEntity | "me" | "app_token";

/** The keys, one group per entity. Add a group when an endpoint arrives; never build a key inline. */
export const queryKeys = {
  /** The signed-in person (`/me`). */
  me: ["me"] as const,
  /**
   * The signed-in member's first steps (`/me/onboarding`, SET-7): under `me`, so a `member` notice, which refreshes
   * `me`'s prefix, refreshes it too, as does a stage write's invalidation of `me`.
   */
  onboarding: ["me", "onboarding"] as const,
  household: ["household"] as const,
  /** Settings → Storage (PHO-6): under `household`, so a change of the warning threshold refreshes it. */
  storage: ["household", "storage"] as const,
  /** Whether the push and link keys read under the server's APP_SECRET_KEY (#1942); admins only. */
  keyHealth: ["household", "key-health"] as const,
  /** The running release (`/version`), for What's new; not a change-notice entity: only a new build changes it. */
  version: ["version"] as const,
  /** The update check's answer (OPS-4), refreshed by the worker's `update` notice after each check. */
  update: ["update"] as const,
  /** List syncs (LST-6), admins only, refreshed by `list_sync` notices after each run and write. */
  listSyncs: ["list_sync"] as const,
  /** Linked households (LNK-2), admins only, refreshed by `link` notices. */
  links: ["link"] as const,
  /** Recipe box imports (MEAL-3), admins only, refreshed by `recipe_box_import` notices as each runs. */
  recipeBoxImports: ["recipe_box_import"] as const,
  /** Settings → Backups; not a change-notice entity, refreshed by the screen itself. */
  backups: ["backups"] as const,
  members: {
    /** The prefix of every member query, for invalidation. */
    all: ["member"] as const,
    /**
     * The members list.
     *
     * @param active - The `active` filter, or `undefined` for everyone.
     * @returns The key.
     */
    list: (active: boolean | undefined) => ["member", "list", { active }] as const,
  },
  events: {
    /** The prefix of every event query, for invalidation. */
    all: ["event"] as const,
    /**
     * The occurrences of a half-open range.
     *
     * @param start - The range's start, a UTC instant as ISO text so the key is stable.
     * @param end - Its end, likewise.
     * @returns The key.
     */
    range: (start: string, end: string) => ["event", "range", { start, end }] as const,
    /**
     * A subscribed calendar's hidden events (CAL-7).
     *
     * @param calendarId - The calendar.
     * @returns The key.
     */
    hidden: (calendarId: string) => ["event", "hidden", { calendarId }] as const,
  },
  calendars: {
    all: ["calendar"] as const,
    list: ["calendar", "list"] as const,
    /** Settings → Integrations (OPS-3): under `calendar`, so a subscription's sync refreshes it. */
    integrations: ["calendar", "integrations"] as const,
  },
  /**
   * The budget (BUD-1 to BUD-6): the budgets one may open, the household's categories, and a budget's plan and figures,
   * refreshed by `budget` notices, and by `budget_entry` ones too, since a month's figures add up its transactions.
   */
  budget: {
    all: ["budget"] as const,
    list: ["budget", "list"] as const,
    categories: ["budget", "categories"] as const,
    /**
     * A month's figures.
     *
     * @param id - A budget's id, or `household`.
     * @param month - The month, `YYYY-MM`.
     * @returns The key.
     */
    month: (id: string, month: string) => ["budget", "month", id, month] as const,
    /**
     * A year's figures.
     *
     * @param id - A budget's id, or `household`.
     * @param year - The year.
     * @returns The key.
     */
    year: (id: string, year: number) => ["budget", "year", id, year] as const,
    /**
     * A budget's plan for a month.
     *
     * @param id - The budget's id.
     * @param month - The month, `YYYY-MM`.
     * @returns The key.
     */
    plan: (id: string, month: string) => ["budget", "plan", id, month] as const,
  },
  /**
   * A month's transactions in a budget (BUD-3), refreshed by `budget_entry` notices.
   *
   * @param id - The budget's id.
   * @param month - The month, `YYYY-MM`.
   * @param q - Words to find in the payee or note; empty for none.
   * @param category - A category's id; empty for every one.
   * @returns The key.
   */
  budgetEntries: (id: string, month: string, q: string, category: string) =>
    ["budget_entry", id, month, q, category] as const,
  /** The signed-in adult's balances (BUD-5), refreshed by `budget_entry` notices, which splits and repayments send. */
  budgetBalances: ["budget_entry", "balances"] as const,
  /**
   * What a transaction's tie can be chosen from (BUD-10), refreshed by `budget_entry` notices.
   *
   * @param entryId - The transaction.
   * @param q - Words to find in the payee; empty for none.
   * @returns The key.
   */
  budgetTieCandidates: (entryId: string, q: string) =>
    ["budget_entry", "tie-candidates", entryId, q] as const,
  /** The signed-in adult's monthly repeats (BUD-3), refreshed by the `budget_entry` notices their writes send. */
  budgetRepeats: ["budget_entry", "repeats"] as const,
  /** The signed-in adult's statement accounts and past imports (BUD-7), refreshed by `budget` notices. */
  budgetImports: ["budget", "imports"] as const,
  /** The household's merchants (BUD-9), refreshed by `budget` notices. */
  budgetMerchants: ["budget", "merchants"] as const,
  /** The merchants marked not the same (BUD-9, #1830), refreshed by `budget` notices. */
  budgetMerchantPairs: ["budget", "merchant-pairs"] as const,
  /** Upload links and the relatives' uploads (PHO-8), refreshed by `upload` notices. */
  uploads: {
    /** The upload links adults made for relatives (PHO-8). */
    links: ["upload", "links"] as const,
    /** The relatives' uploads waiting for an adult. */
    waiting: ["upload", "waiting"] as const,
  },
  /** The Immich connection and the albums to choose from (PHO-1), refreshed by `immich` notices. */
  immich: {
    all: ["immich"] as const,
    connection: ["immich", "connection"] as const,
    albums: ["immich", "albums"] as const,
  },
  /** The inbox's connection and its processing log (EML-1, EML-4), refreshed by `inbox` notices. */
  inbox: {
    connection: ["inbox", "connection"] as const,
    messages: ["inbox", "messages"] as const,
  },
  /** Whether AI is on (AI-1), refreshed by `ai` notices: every screen reads it before showing any AI. */
  ai: {
    status: ["ai", "status"] as const,
    /** Settings → AI's provider, never its key (#837). */
    provider: ["ai", "provider"] as const,
  },
  /** AI imports (AI-2), refreshed by `ai_import` notices as the worker reads them. */
  aiImports: {
    list: ["ai_import", "list"] as const,
    one: (id: string) => ["ai_import", "one", id] as const,
  },
  /** The holiday picker's places (CAL-9); not a change-notice entity, since the lists are built into the server. */
  holidays: {
    /** The countries with holidays. */
    countries: ["holiday", "countries"] as const,
    /**
     * A country's regions.
     *
     * @param country - The country code.
     * @returns The key.
     */
    regions: (country: string) => ["holiday", "regions", { country }] as const,
  },
  outboundFeeds: {
    all: ["outbound_feed"] as const,
    list: ["outbound_feed", "list"] as const,
  },
  countdowns: {
    all: ["countdown"] as const,
    list: ["countdown", "list"] as const,
  },
  memberRules: {
    all: ["member_rule"] as const,
    list: ["member_rule", "list"] as const,
  },
  weather: {
    all: ["weather"] as const,
    current: ["weather", "current"] as const,
    forecast: ["weather", "forecast"] as const,
  },
  recipes: {
    /** Every recipe query, for invalidating after a write. */
    all: ["recipe"] as const,
    /** The recipe box (MEAL-3). */
    list: ["recipe", "list"] as const,
    /**
     * One recipe.
     *
     * @param id - The recipe.
     * @returns Its key.
     */
    detail: (id: string) => ["recipe", "detail", id] as const,
  },
  mealTemplates: {
    /** The saved weeks (MEAL-8). */
    list: ["meal_template", "list"] as const,
  },
  mealPlan: {
    /** Every meal plan query, for invalidating after a write. */
    all: ["meal_entry"] as const,
    /**
     * A week of the planner (MEAL-2).
     *
     * @param start - The week's first day, as YYYY-MM-DD.
     * @returns Its key.
     */
    week: (start: string) => ["meal_entry", "week", start] as const,
    /** The next week still to plan (MEAL-9), refreshed by every meal notice. */
    nextUnplanned: ["meal_entry", "next-unplanned"] as const,
  },
  mealSlots: {
    /** The week planner's slots (MEAL-1), hidden ones too. */
    list: ["meal_slot", "list"] as const,
  },
  products: {
    /** The household's products (LST-10), by name. */
    list: ["product", "list"] as const,
    /** The pairs the AI found close (AI-7), waiting for an adult; a `product` notice refreshes them. */
    duplicates: ["product", "duplicates"] as const,
    splits: ["product", "splits"] as const,
  },
  stores: {
    /** The household's stores with their layouts (LST-9), in its order. */
    list: ["store", "list"] as const,
  },
  routines: {
    /** Every routine (`/routines`, CHR-5). */
    list: ["routine", "list"] as const,
  },
  habits: {
    /** Every habit, with where each stands today (`/habits`, RWD-6). */
    list: ["habit", "list"] as const,
  },
  /**
   * A week's recap (`/recap`, RWD-7), under `points` so a change to anyone's points refreshes it.
   *
   * @param week - The week's first day.
   * @returns The key.
   */
  recap: (week: string) => ["points", "recap", week] as const,
  rewards: {
    /** The reward catalog (`/rewards`, RWD-3). */
    list: ["reward", "list"] as const,
  },
  redemptions: {
    /**
     * The household's reward requests (`/redemptions`, RWD-4).
     *
     * @param status - Only those standing so; every one when left out.
     * @returns The key.
     */
    list: (status?: string) => ["redemption", "list", status ?? "all"] as const,
  },
  points: {
    /**
     * A member's balance (`/members/:id/balance`, RWD-1).
     *
     * @param memberId - The member.
     * @returns The key.
     */
    balance: (memberId: string) => ["points", "balance", memberId] as const,
    /**
     * A member's latest ledger entries (`/members/:id/ledger`, RWD-1).
     *
     * @param memberId - The member.
     * @param limit - How many.
     * @returns The key.
     */
    ledger: (memberId: string, limit: number) => ["points", "ledger", memberId, limit] as const,
  },
  chores: {
    all: ["chore"] as const,
    /** The completions waiting for approval (`/chores/approvals`, CHR-1). */
    approvals: ["chore", "approvals"] as const,
    /**
     * Each member's chores over a span (`/chores/history`, CHR-6).
     *
     * @param start - The first day.
     * @param end - The last day.
     * @returns The key.
     */
    history: (start: string, end: string) => ["chore", "history", start, end] as const,
    /** Every chore (`/chores`, CHR-1). */
    list: ["chore", "list"] as const,
    /**
     * A day's chores (`/chores/occurrences`, CHR-3).
     *
     * @param date - The day.
     * @returns The key.
     */
    day: (date: string) => ["chore", "day", date] as const,
  },
  /** The arrangement of Home's cards the caller sees (`/me/dashboard`, DASH-2). */
  dashboard: ["dashboard"] as const,
  lists: {
    /** The prefix of every list query, for invalidation; an item notice invalidates it too (change-stream.ts). */
    all: ["list"] as const,
    /** Every list with its items (GET /lists). */
    board: ["list", "board"] as const,
  },
  /** The signed-in person's app sign-ins (GET /me/app-tokens); no notice names them, so More refetches them. */
  appTokens: ["app_token"] as const,
  devices: {
    all: ["device"] as const,
    list: ["device", "list"] as const,
    /** The display's own record (`/devices/current`). */
    current: ["device", "current"] as const,
  },
  photos: {
    all: ["photo"] as const,
    /**
     * The library's pages, all of it or one album's.
     *
     * @param album - An album's id, Recently added's, or null for every photo.
     * @returns The key.
     */
    list: (album: string | null) => ["photo", "list", { album }] as const,
    /**
     * The photos a display's screensaver shows from one source, every page of it. `slideshow`, not the `screensaver`
     * it was while it held the first page alone, so a display's persisted cache of that shape isn't read as this.
     *
     * @param album - An album's id, Recently added's, or null for the whole library.
     * @returns The key.
     */
    screensaver: (album: string | null) => ["photo", "slideshow", { album }] as const,
    /**
     * The newest photos Home's photos card chooses from.
     *
     * @param album - Recently added's id, or null for the whole library.
     * @param order - By when taken or when added.
     * @returns The key.
     */
    card: (album: string | null, order: PhotoOrder) => ["photo", "card", { album, order }] as const,
  },
  albums: {
    all: ["album"] as const,
    list: ["album", "list"] as const,
  },
} as const;

/**
 * The key prefix to invalidate for a change notice.
 *
 * @param entity - The entity the notice names.
 * @returns The prefix every query of that entity starts with.
 */
export function entityKey(entity: QueryEntity): readonly [QueryEntity] {
  return [entity];
}
