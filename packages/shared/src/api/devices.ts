// devices.ts: display pairing and devices on the wire: the pairing code a display shows, the poll that hands it its
// credential, the admin's approval, and the device records the settings screen manages.

import * as z from "zod";
import { lenientShape, writableObject } from "./settings-shapes";
import { THEME_CHOICES } from "../design-tokens";
import { instantSchema } from "../temporal";
import { pinSchema } from "./members";
import { displayPermissionsSchema } from "./permissions";
import { albumRefSchema } from "./albums";
import { dashboardScaleSchema, storedArrangementSchema } from "./dashboard";

/** Characters a pairing code can use: no 0/O, 1/I/L, so it reads off a screen without mistakes. */
export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PAIRING_CODE_LENGTH = 6;
/** How long a code stays valid (DSP-1). */
export const PAIRING_CODE_TTL_MINUTES = 10;

export const pairingCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[${PAIRING_CODE_ALPHABET}]{${String(PAIRING_CODE_LENGTH)}}$`),
    "Not a pairing code",
  );

/** A secret the display makes and keeps; only its hash is stored, so the code on screen alone claims nothing. */
export const pairingNonceSchema = z.string().min(32).max(128);

/** Body of POST /devices/pairing-codes, from an unpaired display. */
export const pairingRequestSchema = z.object({
  nonce: pairingNonceSchema,
  /** The display's viewport width, which picks its default view on approval (plan question Q10). */
  viewportWidth: z.int().min(0).max(20_000).optional(),
});

/** Response of POST /devices/pairing-codes. */
export const pairingCodeResponseSchema = z.object({
  code: pairingCodeSchema,
  expiresAt: instantSchema,
});

/**
 * The header a display's poll carries its nonce in, proving it asked for the code. Not the query string: that would
 * leave the secret in reverse proxies' access logs (ASVS 14.2.1).
 */
export const PAIRING_NONCE_HEADER = "X-Pairing-Nonce";

/** Body of POST /devices/pairing-codes/:code/approve, from an admin in the app. */
export const pairingApproveRequestSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

/** The calendar views a display can open on (CAL-1); the app's switcher offers the same ones. */
export const CALENDAR_VIEWS = ["week", "day", "schedule", "month", "multiweek"] as const;
export const deviceViewSchema = z.enum(CALENDAR_VIEWS);

/** The Chores screen's views (CHR-3): one day's columns, or each member's week (#1283). */
export const CHORES_VIEWS = ["day", "week"] as const;

/** `auto` follows the screen; the others force the layout for a screen that reports the wrong way round. */
export const orientationSchema = z.enum(["auto", "landscape", "portrait"]);
/** A wall-clock time as `HH:MM`, 24-hour. */
export const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time is HH:MM");
/** How much larger than the design size a display's text is (DSP-2): 100%, 112.5%, or 125%. */
export const FONT_SCALES = ["default", "large", "larger"] as const;

/** A display's appearance (THM-1, THM-4, DSP-2): the household's default, the season's theme, or always one theme. */
export const DISPLAY_THEMES = ["household", "seasonal", ...THEME_CHOICES] as const;

export type DisplayTheme = (typeof DISPLAY_THEMES)[number];

/**
 * The dashboard cards a screensaver can show in its other corner (PHO-3): what's left of today's agenda, tonight's meal,
 * and the nearest countdowns with the to-dos due today and overdue.
 */
export const SCREENSAVER_CARDS = ["agenda", "meal", "countdowns"] as const;

export type ScreensaverCard = (typeof SCREENSAVER_CARDS)[number];

/**
 * A display's screensaver settings (PHO-3, DSP-2), each with its default so an older row parses: on after 10 idle
 * minutes, the whole library shuffled, panning, with the date, time, weather, and caption, and every dashboard card.
 */
export const screensaverSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  idleMinutes: z.int().min(1).max(120).default(10),
  /** Albums by id, Recently added's included; none for the whole library. */
  albumIds: z
    .array(albumRefSchema)
    .max(20)
    .default(() => []),
  order: z.enum(["shuffle", "date"]).default("shuffle"),
  panZoom: z.boolean().default(true),
  /** Short videos (PHO-7) play muted, each for its own length; off, or under reduced motion, they show as photos. */
  videos: z.boolean().default(true),
  clock: z.boolean().default(true),
  weather: z.boolean().default(true),
  caption: z.boolean().default(true),
  /** The dashboard cards in the other corner, one at a time; off shows none. */
  cards: z.boolean().default(true),
  /**
   * Which cards it shows, in the order of {@link SCREENSAVER_CARDS}; none chosen shows none. A stored card this version
   * doesn't have (one from a later version, after a rollback) reads as every card, as `homeTab` reads as Home.
   */
  cardKinds: z
    .array(z.enum(SCREENSAVER_CARDS))
    .max(SCREENSAVER_CARDS.length)
    .catch(() => [...SCREENSAVER_CARDS])
    .default(() => [...SCREENSAVER_CARDS]),
});

export type ScreensaverSettings = z.infer<typeof screensaverSettingsSchema>;

/**
 * Per-display settings (DSP-2), stored as JSON and validated on read and write, with a default for everything so
 * an older row still parses. The night schedule (#62) and the screensaver (M6) join it.
 */
export const deviceSettingsSchema = z.object({
  /** What the display may do without a PIN (MEM-1). */
  permissions: displayPermissionsSchema.default({ editEvents: true, editLists: true }),
  /** The members the display shows (their events, chips, and columns); `null` for every active member. */
  visibleMemberIds: z.array(z.uuid()).max(50).nullable().default(null),
  fontScale: z.enum(FONT_SCALES).default("default"),
  theme: z.enum(DISPLAY_THEMES).default("household"),
  /** Night mode (DSP-7): a dim or black cover between two wall-clock times; a tap lifts it for a minute. */
  night: z
    .object({
      enabled: z.boolean().default(false),
      start: clockTimeSchema.default("22:00"),
      end: clockTimeSchema.default("06:30"),
      style: z.enum(["dim", "black"]).default("dim"),
    })
    .default({ enabled: false, start: "22:00", end: "06:30", style: "dim" }),
  /**
   * The screensaver (PHO-3): after this many idle minutes, a slideshow of the chosen albums' photos (none chosen means
   * the whole library), shuffled or by date, with optional slow pan and zoom, the clock and weather in a corner, and a
   * caption line. On by default; it starts only while there are photos to show.
   */
  // Parsed from nothing, so a row from before the screensaver gets every field's default.
  screensaver: screensaverSettingsSchema.prefault({}),
  /** The Today side panel (SPEC Section 8.3): a narrow column beside the calendar on a landscape display. */
  todayPanel: z.boolean().default(false),
  /**
   * The display's own keyboard (LST-4), on by default: a Pi display has no other way to type. A stored value that
   * isn't a boolean reads as on, as a missing one does.
   */
  onScreenKeyboard: z.boolean().catch(true).default(true),
  /**
   * A display nobody touches (#812), such as a monitor behind a mirror: it shows no navigation (the rail, the tab bar,
   * and the header's buttons), so its screen has the room, and never brings up its keyboard. Off by default.
   */
  noTouch: z.boolean().default(false),
  /**
   * Each tab fades in as it opens (#1182), on by default; off, tabs change in one frame. A stored value that isn't a
   * boolean reads as on, as a missing one does.
   */
  screenTransitions: z.boolean().catch(true).default(true),
  /**
   * The display's own arrangement of Home's cards (DASH-2, #813), set in its settings; none shows the household's. Read
   * without failing, as the household's is, so a card from a later version is left out rather than the settings lost.
   * Each card carries its place and size on the grid since #1798, placed by `layoutCards`.
   */
  dashboard: storedArrangementSchema,
  /**
   * The display's own layout's scale (DASH-2, #1798), 75% to 150% in steps of 5; none is 100%. It goes with `dashboard`:
   * a display without its own layout shows the household's at the household's scale.
   */
  dashboardScale: dashboardScaleSchema.optional(),
  /**
   * The tab `/display` opens on (DSP-2), Home by default (DASH-1). A tab that isn't available, or one stored by a later
   * version, reads as Home, so an old setting never breaks a display.
   */
  homeTab: z
    .enum(["home", "calendar", "chores", "rewards", "meals", "lists", "todos", "photos"])
    .catch("home")
    .default("home"),
  /**
   * The view the Chores tab opens on (CHR-3, #1283): the day's columns, or each member's week. A value from a later
   * version reads as the day, as a missing one does.
   */
  choresView: z.enum(CHORES_VIEWS).catch("day").default("day"),
});

/** An active PIN elevation (DSP-4): whose permissions the display has, and until when. */
export const deviceElevationSchema = z.object({
  memberId: z.uuid(),
  expiresAt: instantSchema,
});

/** Body of POST /devices/elevate: the member tapped and the PIN entered. */
export const elevateRequestSchema = z.object({ memberId: z.uuid(), pin: pinSchema });

/** Wrong PINs before entry locks, and for how long (SPEC Section 10): per member, across every display. */
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCKOUT_MINUTES = 5;
/** A display's settings as read: a field that doesn't read (a value from a later version) is its default (#1351). */
export const deviceSettingsReadSchema = z.object(lenientShape(deviceSettingsSchema.shape));

/** PIN attempts one display may make in a window, whatever the member (the per-device rate limit). */
export const ELEVATION_RATE_LIMIT = { attempts: 10, windowSeconds: 60 } as const;

export const deviceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  orientation: orientationSchema,
  defaultView: deviceViewSchema,
  pairedAt: instantSchema,
  lastSeenAt: instantSchema.nullable(),
  revokedAt: instantSchema.nullable(),
  settings: deviceSettingsReadSchema,
  /** The active elevation, if any (DSP-4). */
  elevation: deviceElevationSchema.nullable(),
  /**
   * Beyond the household's plan's displays (HOST-1): paired after the one the free plan keeps working, so it shows
   * that notice instead of the household. False when left out, as a cache from before plans has it.
   */
  overPlan: z.boolean().default(false),
  /**
   * The screen the display last reported, in device pixels (PHO-2), which its layout editor previews at (#1801); null
   * until it reports one, and when left out, as a server or cache from before it has it.
   */
  screen: z
    .object({ width: z.int().positive(), height: z.int().positive() })
    .nullable()
    .default(null),
});

/** Response of GET /devices/pairing-codes/:code: pending, or approved with the device (and the cookie). */
export const pairingPollResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending") }),
  z.object({ status: z.literal("approved"), device: deviceSchema }),
]);

export const devicesResponseSchema = z.array(deviceSchema);

/** Body of PATCH /devices/:id. */
export const deviceUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    orientation: orientationSchema,
    defaultView: deviceViewSchema,
    // Only the fields sent, nested ones too: an older client's body left out a newer field, whose default then
    // replaced the stored value (#1351). The server merges it over what's stored and checks the result.
    settings: writableObject(deviceSettingsSchema),
  })
  .partial();

/** The longest screen edge a display may report, in device pixels: past any screen made (16K). */
export const SCREEN_EDGE_MAX = 16_384;

const screenEdgeSchema = z.int().min(1).max(SCREEN_EDGE_MAX);

/**
 * Body of PUT /devices/current/screen: the display's screen in device pixels (CSS pixels times the pixel ratio), which
 * it reports when it loads, so photos are rendered for the largest screen they're shown on (PHO-2).
 */
export const deviceScreenSchema = z.object({ width: screenEdgeSchema, height: screenEdgeSchema });

export const deviceParamsSchema = z.object({ id: z.uuid() });
export const pairingCodeParamsSchema = z.object({ code: pairingCodeSchema });

/** The device cookie's name; HTTPS adds the `__Host-` prefix (host-only, secure, path `/`). */
export const DEVICE_COOKIE_NAME = "lantern.device";

export type PairingRequest = z.infer<typeof pairingRequestSchema>;
export type PairingCodeResponse = z.infer<typeof pairingCodeResponseSchema>;
export type PairingPollResponse = z.infer<typeof pairingPollResponseSchema>;
export type PairingApproveRequest = z.infer<typeof pairingApproveRequestSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type DeviceSettings = z.infer<typeof deviceSettingsSchema>;
export type DeviceSettingsBody = z.input<typeof deviceSettingsSchema>;
export type CalendarView = z.infer<typeof deviceViewSchema>;
export type Orientation = z.infer<typeof orientationSchema>;
export type FontScale = (typeof FONT_SCALES)[number];
export type NightSettings = DeviceSettings["night"];
export type DeviceElevation = z.infer<typeof deviceElevationSchema>;
export type ElevateRequest = z.infer<typeof elevateRequestSchema>;
export type DeviceUpdate = z.infer<typeof deviceUpdateSchema>;
export type DeviceUpdateBody = z.input<typeof deviceUpdateSchema>;
export type DeviceScreen = z.infer<typeof deviceScreenSchema>;
