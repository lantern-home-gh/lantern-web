// choices.ts: which of /api/v1's routes the demo serves, and which it leaves out, route by route.

// The demo runs in the visitor's browser with no network behind it, no job worker, and no logins
// (docs/decisions/1292-browser-demo.md). So it leaves out what would reach another server (integrations, AI, place
// search, push), what queues a job, and what manages logins and passwords; everything else answers from the demo's own
// database. Every route file has an entry, and a test fails for one without, so a new route gets a choice.

import type { RouteMethod } from "./routes";

/** Served from the demo's database, as on a server. */
const SERVED = "served";

/** Answered with a problem `demo_unavailable` instead. */
const OUT = "left out";

/** One method's choice. */
export type MethodChoice = typeof SERVED | typeof OUT;

/** A route's choice: one for all its methods, or one per method it exports. */
export type RouteChoice = MethodChoice | Partial<Record<RouteMethod, MethodChoice>>;

/** Every route under `app/api/v1/`, by folder. */
export const DEMO_ROUTES: Readonly<Record<string, RouteChoice>> = {
  // Start over gives a fresh household instead.
  "admin/reset-demo": OUT,

  // AI needs a provider on the network; with none, the status says it's off.
  "ai/imports": OUT,
  "ai/imports/[id]": OUT,
  "ai/imports/[id]/apply": OUT,
  "ai/imports/file": OUT,
  "ai/status": SERVED,
  "meal-suggestions/ideas": OUT,
  "settings/ai": { GET: SERVED, PUT: OUT, DELETE: OUT },

  albums: SERVED,

  // Signing in with a password, and the logins themselves, aren't the demo's: everyone is the demo's admin, through
  // the one app token the demo made, which revoking would end.
  "app-tokens": OUT,
  "me/app-tokens": SERVED,
  "me/app-tokens/[id]": OUT,
  "me/password": OUT,
  "members/[id]/login": OUT,
  setup: OUT,
  "setup/check": OUT,
  "setup/status": SERVED,

  // A backup is the job worker's, and there's no disk to keep it on.
  backups: { GET: SERVED, POST: OUT },
  "backups/[name]": OUT,
  export: OUT,
  storage: OUT,

  // A calendar feed is a link for other calendar apps, which can't reach a browser.
  "calendar-feeds": { GET: SERVED, POST: OUT },
  "calendar-feeds/[id]": SERVED,
  "calendar-feeds/[id]/rotate-token": OUT,

  calendars: SERVED,
  "calendars/[id]": SERVED,
  "calendars/[id]/hidden-events": SERVED,
  "calendars/holidays": SERVED,
  // Subscriptions fetch other servers' calendars.
  "calendars/[id]/sync": OUT,
  "calendars/subscribe": OUT,

  chores: SERVED,
  "chores/[id]": SERVED,
  "chores/[id]/occurrences/[occurrence]/approve": SERVED,
  "chores/[id]/occurrences/[occurrence]/complete": SERVED,
  "chores/[id]/occurrences/[occurrence]/skip": SERVED,
  "chores/[id]/occurrences/[occurrence]/undo": SERVED,
  "chores/approvals": SERVED,
  "chores/history": SERVED,
  "chores/occurrences": SERVED,

  countdowns: SERVED,
  "countdowns/[id]": SERVED,

  // Pairing takes a second screen; the demo's display comes paired (#1298).
  devices: SERVED,
  "devices/[id]": SERVED,
  "devices/current": SERVED,
  "devices/current/screen": SERVED,
  "devices/elevate": SERVED,
  "devices/pairing-codes": OUT,
  "devices/pairing-codes/[code]": OUT,
  "devices/pairing-codes/[code]/approve": OUT,

  events: SERVED,
  "events/[id]": SERVED,

  habits: SERVED,
  "habits/[id]": SERVED,
  "habits/[id]/logs/[date]": SERVED,

  "holidays/countries": SERVED,
  "holidays/countries/[country]/regions": SERVED,
  household: SERVED,
  settings: SERVED,

  // The inbox reads a mailbox on another server.
  "inbox/messages": SERVED,
  "settings/keys": { GET: SERVED },
  "settings/keys/reset": { POST: OUT },
  "settings/inbox": { GET: SERVED, PUT: OUT, DELETE: OUT },
  "settings/reports": { PUT: OUT },
  reports: { POST: OUT },

  // Immich is another server.
  "integrations/immich": { GET: SERVED, PUT: OUT, PATCH: OUT, DELETE: OUT },
  "integrations/immich/albums": SERVED,
  "integrations/immich/albums/[id]": OUT,
  "integrations/immich/sync": OUT,
  "integrations/status": SERVED,

  // Linked households are other servers, and these routes are theirs to call.
  links: { GET: SERVED, POST: OUT },
  "links/[id]": OUT,
  "links/[id]/albums/[albumId]": OUT,
  "links/[id]/calendars/[calendarId]": OUT,
  "links/accept": OUT,
  "links/albums": OUT,
  "links/albums/remove": OUT,
  "links/calendars": OUT,
  "links/calendars/remove": OUT,
  "links/invitations": OUT,
  "links/media/[id]": OUT,
  "links/ping": OUT,
  "links/unlink": OUT,

  // List sync mirrors into another server.
  "list-syncs": { GET: SERVED, POST: OUT },
  "list-syncs/[id]": OUT,
  "list-syncs/[id]/sync": OUT,
  "list-syncs/test": OUT,

  lists: SERVED,
  "lists/[id]": SERVED,
  "lists/[id]/clear-checked": SERVED,
  "lists/[id]/export": SERVED,
  "lists/[id]/items": SERVED,
  "lists/[id]/items/[itemId]": SERVED,
  "lists/[id]/items/[itemId]/comments": SERVED,
  "lists/[id]/items/[itemId]/comments/[commentId]": SERVED,
  "lists/[id]/items/[itemId]/move": SERVED,
  "lists/[id]/items/restore": SERVED,

  "meal-entries": SERVED,
  "meal-entries/[id]": SERVED,
  "meal-plan": SERVED,
  "meal-plan/next-unplanned": SERVED,
  "meal-plan/repeat": SERVED,
  "meal-plan/to-grocery": SERVED,
  "meal-slots": SERVED,
  "meal-slots/[id]": SERVED,
  "meal-templates": SERVED,
  "meal-templates/[id]": SERVED,
  "meal-templates/[id]/apply": SERVED,

  me: SERVED,
  "me/avatar": SERVED,
  "me/buddy": SERVED,
  "me/dashboard": SERVED,
  "me/media-ticket": SERVED,
  "me/onboarding": SERVED,
  "me/summary": SERVED,
  "media/[key]": SERVED,

  "member-rules": SERVED,
  "member-rules/[id]": SERVED,
  members: SERVED,
  "members/[id]": SERVED,
  "members/[id]/balance": SERVED,
  "members/[id]/goal": SERVED,

  // The budget is the demo's own database too, off until the visitor turns it on.
  "budget/categories": SERVED,
  "budget/categories/[id]": SERVED,
  "budget/entries": SERVED,
  "budget/entries/[id]": SERVED,
  // The demo has no AI and keeps no uploads, so no transaction has a receipt and reading one answers 404, as it would.
  "budget/entries/[id]/receipt": { GET: SERVED, PUT: OUT },
  // AI needs a provider on the network.
  "budget/entries/[id]/receipt/read": OUT,
  "budget/imports": SERVED,
  "budget/imports/[id]": SERVED,
  "budget/imports/check": SERVED,
  "budget/merchants": SERVED,
  "budget/merchants/[id]": SERVED,
  "budget/merchants/[id]/merge": SERVED,
  "budget/merchants/[id]/split": SERVED,
  "budget/merchants/[id]/aliases/[aliasId]": SERVED,
  "budget/merchants/pairs": SERVED,
  "budget/balances": SERVED,
  "budget/repeats": SERVED,
  "budget/repeats/[id]": SERVED,
  "budget/settlements": SERVED,
  "budget/settlements/[id]": SERVED,
  "budget/shares/[id]": SERVED,
  "budget/shares/[id]/send-back": SERVED,
  "budget/ties": SERVED,
  "budget/ties/[id]": SERVED,
  "budget/ties/candidates": SERVED,
  budgets: SERVED,
  "budgets/me/viewers": SERVED,
  "budgets/[id]/plan": SERVED,
  "budgets/[id]/plan/[categoryId]": SERVED,
  "budgets/[id]/entries": SERVED,
  "budgets/[id]/month": SERVED,
  "budgets/[id]/year": SERVED,
  "members/[id]/ledger": SERVED,
  "members/[id]/pin": SERVED,

  photos: SERVED,
  "photos/[id]": SERVED,
  // An uploaded avatar is made into renditions with sharp, which the demo stubs; choosing a library photo as one's own
  // avatar, and taking it off, read and copy files the demo's own file system holds.
  pictures: OUT,

  // Place search asks Open-Meteo.
  places: OUT,

  "points/adjustments": SERVED,

  products: SERVED,
  "products/[id]": SERVED,
  "products/[id]/merge": SERVED,
  "products/duplicates": SERVED,
  "products/duplicates/[id]/merge": SERVED,
  "products/duplicates/[id]/not-same": SERVED,
  // Finding duplicates is the job worker's.
  "products/duplicates/find": OUT,
  "products/splits": SERVED,
  "products/splits/[id]/keep": SERVED,
  "products/splits/[id]/split": SERVED,

  // Push goes through the browser vendor's push service.
  "push/key": OUT,
  "push/subscriptions": OUT,
  "push/test": OUT,

  recap: SERVED,

  // Importing a recipe fetches another site; a recipe box is another server.
  "recipe-box/imports": OUT,
  "recipe-box/recipes": OUT,
  recipes: SERVED,
  "recipes/[id]": SERVED,
  "recipes/[id]/cooks": SERVED,
  "recipes/[id]/cooks/[cookId]": SERVED,
  "recipes/[id]/rating": SERVED,
  "recipes/import-url": OUT,
  "recipes/import-url/ai": OUT,
  // A report would reach Lantern Home's intake, and the demo makes no outbound calls (FB-5).
  "recipes/import-reports": OUT,
  // A recipe's photo is made with sharp, a stub in the demo, as an uploaded avatar is.
  "recipes/photos": OUT,

  redemptions: SERVED,
  "redemptions/[id]": SERVED,
  "redemptions/[id]/approve": SERVED,
  "redemptions/[id]/deny": SERVED,
  "redemptions/[id]/fulfil": SERVED,
  rewards: SERVED,
  "rewards/[id]": SERVED,
  "rewards/[id]/redemptions": SERVED,

  routines: SERVED,
  "routines/[id]": SERVED,
  "routines/[id]/runs/[date]/steps/[stepId]": SERVED,

  stores: SERVED,
  "stores/[id]": SERVED,

  // The change stream, relaying PGlite's own notices in place of the server's LISTEN connection (server.ts).
  stream: SERVED,

  // The update check is off without APP_UPDATE_CHECK_URL, and says so.
  updates: SERVED,

  // Upload links are for relatives on other devices, and approving one is the job worker's.
  "upload/[token]": OUT,
  "upload-links": { GET: SERVED, POST: OUT },
  "upload-links/[id]": SERVED,
  uploads: SERVED,
  "uploads/[id]/approve": OUT,
  "uploads/[id]/decline": SERVED,
  "uploads/[id]/file": SERVED,

  ping: SERVED,
  version: SERVED,
  // The weather is off until an admin turns it on, and then waits for the worker's refresh.
  "weather/current": SERVED,
  "weather/forecast": SERVED,
};

/**
 * Whether the demo serves a method of a route.
 *
 * @param dir - The route's folder under `app/api/v1/`.
 * @param method - The request's method.
 * @returns True when served; false when left out, or for a route the table doesn't know.
 */
export function demoServes(dir: string, method: RouteMethod): boolean {
  const choice = DEMO_ROUTES[dir];
  if (choice === undefined) return false;
  if (typeof choice === "string") return choice === SERVED;
  return choice[method] === SERVED;
}
