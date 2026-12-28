// events.ts: the calendar's wire schemas: calendars, events as stored, the expanded occurrences a view shows, and the
// bodies that create and change events.

// Timed events travel as UTC instants with their zone; all-day events as dates with an exclusive end.

import * as z from "zod";
import { timeZoneSchema } from "../intl";
import { Temporal, instantSchema, plainDateSchema } from "../temporal";
import { feedErrorCodeSchema, feedProviderSchema } from "./feeds";
import { mealSlotKindSchema } from "./meals";
import { memberColorSchema } from "./members";

/** When a timed event happens: instants, and the zone its times were authored in. */
export const timedWhenSchema = z.object({
  allDay: z.literal(false),
  start: instantSchema,
  end: instantSchema,
  tzid: timeZoneSchema,
});

/** When an all-day event happens: the first day, and the day after the last. */
export const allDayWhenSchema = z.object({
  allDay: z.literal(true),
  startDate: plainDateSchema,
  endDate: plainDateSchema,
});

export const eventWhenSchema = z.discriminatedUnion("allDay", [timedWhenSchema, allDayWhenSchema]);

/** An RFC 5545 RRULE without `DTSTART`; the server checks it parses and uses a frequency the editor can show. */
export const rruleSchema = z.string().trim().min(1).max(500);

export const eventTitleSchema = z.string().trim().min(1).max(200);

/** A calendar, as the settings and the editor's calendar picker show it. */
export const calendarSchema = z.object({
  id: z.uuid(),
  /**
   * `birthdays`, `meals`, and `todos` are the virtual calendars of members' birthdays (MEM-3), the meal plan (MEAL-5),
   * and dated to-dos (LST-8): only `visible` can change.
   */
  kind: z.enum(["local", "feed", "holiday", "invited", "birthdays", "meals", "todos", "linked"]),
  name: z.string(),
  color: memberColorSchema,
  visible: z.boolean(),
  sortOrder: z.int(),
  /** The members an event on it belongs to unless the event names its own (CAL-2). */
  defaultMemberIds: z.array(z.uuid()),
  /** For a subscribed (`feed`) calendar, where it comes from and how its last sync went (CAL-6); else `null`. */
  subscription: z
    .object({
      /** The link's host, such as p47-caldav.icloud.com; the link itself is a secret and never leaves the server. */
      host: z.string(),
      /** Who serves it, from the host: Settings shows that provider's fixes. */
      provider: feedProviderSchema,
      /** How often Lantern checks it while it works, in minutes (CAL-6); failures back off from this. */
      intervalMinutes: z.int(),
      lastSyncedAt: instantSchema.nullable(),
      errorCode: feedErrorCodeSchema.nullable(),
    })
    .nullable(),
  /** For a `holiday` calendar (CAL-9), the place its holidays are for; else `null`. */
  holiday: z
    .object({
      /** ISO 3166 country code, such as GB. */
      country: z.string(),
      /** A region within it as date-holidays codes it, such as SCT; `null` for the whole country. */
      region: z.string().nullable(),
      /** Whether observances (Mother's Day, Halloween) show besides public holidays. */
      observances: z.boolean(),
    })
    .nullable(),
});

export const calendarsResponseSchema = z.array(calendarSchema);

/** Body of POST /calendars/subscribe: a calendar link to subscribe to (CAL-5), Apple's iCloud public link first. */
export const subscribeCalendarSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: memberColorSchema,
  link: z.string().trim().min(1).max(2000),
  defaultMemberIds: z.array(z.uuid()).max(50).default([]),
});

export const calendarNameSchema = z.string().trim().min(1).max(80);

/** Body of POST /calendars: a local calendar (CAL-5); subscribed and holiday calendars have their own routes. */
export const newCalendarSchema = z.object({
  name: calendarNameSchema,
  color: memberColorSchema,
  visible: z.boolean().default(true),
  /** The members an event on it belongs to unless the event names its own (CAL-2). */
  defaultMemberIds: z.array(z.uuid()).max(50).default([]),
});

/**
 * Body of PATCH /calendars/:id. `sortOrder` is the position wanted among the live local calendars (0 first); the
 * server moves the calendar there and renumbers the rest.
 */
export const calendarUpdateSchema = z
  .object({
    name: calendarNameSchema,
    color: memberColorSchema,
    visible: z.boolean(),
    sortOrder: z.int().min(0).max(1000),
    defaultMemberIds: z.array(z.uuid()).max(50),
    /** A subscribed calendar's sync interval (CAL-6), in minutes. */
    syncIntervalMinutes: z.int().min(5).max(1440),
  })
  .partial();

export const calendarParamsSchema = z.object({ id: z.uuid() });

/** Body of POST /calendars/holidays: a holiday calendar for a country, or one of its regions (CAL-9). */
export const newHolidayCalendarSchema = z.object({
  name: calendarNameSchema,
  color: memberColorSchema,
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .transform((code) => code.toUpperCase()),
  region: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{1,6}$/)
    .transform((code) => code.toUpperCase())
    .nullable()
    .default(null),
  observances: z.boolean().default(false),
  defaultMemberIds: z.array(z.uuid()).max(50).default([]),
});

export type NewHolidayCalendar = z.infer<typeof newHolidayCalendarSchema>;

/** A country or a region of one, for the holiday calendar picker: its code and its name in the household's language. */
export const holidayPlaceSchema = z.object({ code: z.string(), name: z.string() });

export type HolidayPlace = z.infer<typeof holidayPlaceSchema>;

export const holidayPlacesResponseSchema = z.array(holidayPlaceSchema);

/** An event row: a single event, a series (`rrule` set), or an override of one occurrence (`recurrenceId` set). */
export const eventSchema = z.object({
  id: z.uuid(),
  calendarId: z.uuid(),
  /** On an override: the original start of the occurrence it replaces, as the occurrence key. */
  recurrenceId: z.string().nullable(),
  sequence: z.int(),
  title: eventTitleSchema,
  description: z.string().nullable(),
  location: z.string().nullable(),
  when: eventWhenSchema,
  rrule: rruleSchema.nullable(),
  /** Occurrence keys the series skips. */
  exdates: z.array(z.string()),
  /** True once members were assigned by hand; otherwise `memberIds` is empty and the calendar's defaults apply. */
  membersManual: z.boolean(),
  memberIds: z.array(z.uuid()),
  source: z.enum(["local", "feed", "email", "ai", "linked"]),
  /** Hidden from every view (CAL-7); only imported events can be. */
  hidden: z.boolean(),
  /** How many EXDATEs and overrides a series has; a change to its time or rule clears them (CAL-4). */
  exceptions: z.int(),
});

/**
 * One occurrence of an event in a range (CAL-4 addresses it by `eventId` plus `originalStart`). `memberIds` and
 * `color` are the effective ones (CAL-2).
 */
export const occurrenceSchema = z.object({
  eventId: z.uuid(),
  calendarId: z.uuid(),
  /** The row that produced it: the event, the series master, or an override. */
  sourceEventId: z.uuid(),
  /** A UTC instant for a timed series, a date for an all-day one, as text. */
  originalStart: z.string(),
  /** Whether it belongs to a series, so the client offers the edit scopes. */
  recurring: z.boolean(),
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  when: eventWhenSchema,
  memberIds: z.array(z.uuid()),
  color: memberColorSchema,
  /**
   * Where it came from. `birthday`, `holiday`, `meal`, and `todo` occurrences are virtual: a birthday's `eventId` is
   * the member's id and its `title` their name (MEM-3), a meal's `eventId` is the planned meal's (MEAL-5), and a
   * to-do's is the list item's (LST-8).
   */
  source: z.enum([...eventSchema.shape.source.options, "birthday", "holiday", "meal", "todo"]),
  /** For a meal: its slot's kind and name (null for the kind's own), which the client words with the title. */
  meal: z.object({ slotKind: mealSlotKindSchema, slotName: z.string().nullable() }).optional(),
  /** For a to-do: the list it is on, which the detail's Open list opens. */
  todo: z.object({ listId: z.uuid() }).optional(),
});

export const occurrencesResponseSchema = z.array(occurrenceSchema);

/** The longest range one request may expand; views ask for weeks, the schedule for months. */
export const MAX_RANGE_DAYS = 400;

/** A comma-separated list of ids in a query string. */
const idListSchema = z
  .string()
  .transform((text) => text.split(",").filter((part) => part !== ""))
  .pipe(z.array(z.uuid()).max(50));

/** Query of GET /events: the half-open range, and optionally the members to keep (occurrences with any of them). */
export const eventsQuerySchema = z
  .object({
    start: instantSchema,
    end: instantSchema,
    members: idListSchema.optional(),
  })
  .refine((query) => Temporal.Instant.compare(query.end, query.start) > 0, {
    message: "The range ends after it starts",
    path: ["end"],
  })
  .refine((query) => query.start.until(query.end).total("hours") <= MAX_RANGE_DAYS * 24, {
    message: `A range covers at most ${String(MAX_RANGE_DAYS)} days`,
    path: ["end"],
  });

/**
 * Body of POST /events. The client may choose the `id` (a UUIDv7 made when the write was queued offline), so a replay
 * of the same write is refused as a duplicate rather than creating a second event.
 */
export const newEventSchema = z.object({
  id: z.uuid().optional(),
  /** Without it, the first visible local calendar. */
  calendarId: z.uuid().optional(),
  title: eventTitleSchema,
  description: z.string().max(4000).nullable().optional(),
  location: z.string().max(500).nullable().optional(),
  when: eventWhenSchema,
  rrule: rruleSchema.nullable().optional(),
  /** Assigns members by hand; leave it out to follow the calendar's defaults. */
  memberIds: z.array(z.uuid()).max(50).optional(),
});

/** Body of PATCH /events/:id. `memberIds: null` returns the event to the calendar's default members. */
export const eventUpdateSchema = z
  .object({
    calendarId: z.uuid(),
    title: eventTitleSchema,
    description: z.string().max(4000).nullable(),
    location: z.string().max(500).nullable(),
    when: eventWhenSchema,
    rrule: rruleSchema.nullable(),
    memberIds: z.array(z.uuid()).max(50).nullable(),
    /** Hides or shows an imported event's whole series (CAL-7); local events are deleted instead. */
    hidden: z.boolean(),
  })
  .partial();

/** The scopes of a change to a series (CAL-4). */
export const EVENT_SCOPES = ["this", "following", "all"] as const;

/**
 * Query of PATCH and DELETE /events/:id: which occurrences the change applies to. `this` and `following` name the
 * occurrence by its original start (`occurrence.originalStart`).
 */
export const eventScopeQuerySchema = z
  .object({
    scope: z.enum(EVENT_SCOPES).default("all"),
    instance: z.string().min(1).max(40).optional(),
  })
  .refine((query) => query.scope === "all" || query.instance !== undefined, {
    message: "This scope needs the occurrence's instance",
    path: ["instance"],
  });

export const eventParamsSchema = z.object({ id: z.uuid() });

export type EventWhen = z.infer<typeof eventWhenSchema>;
export type Calendar = z.infer<typeof calendarSchema>;
export type NewCalendar = z.infer<typeof newCalendarSchema>;
export type CalendarUpdate = z.infer<typeof calendarUpdateSchema>;
/** The bodies as JSON, before defaults. What a client sends. */
export type NewCalendarBody = z.input<typeof newCalendarSchema>;
export type NewHolidayCalendarBody = z.input<typeof newHolidayCalendarSchema>;
export type CalendarUpdateBody = z.input<typeof calendarUpdateSchema>;
export type CalendarEvent = z.infer<typeof eventSchema>;
export type Occurrence = z.infer<typeof occurrenceSchema>;
export type EventsQuery = z.infer<typeof eventsQuerySchema>;
export type NewEvent = z.infer<typeof newEventSchema>;
export type EventUpdate = z.infer<typeof eventUpdateSchema>;
export type EventScopeQuery = z.infer<typeof eventScopeQuerySchema>;
export type EventScope = (typeof EVENT_SCOPES)[number];
/** The bodies as JSON, before decoding: instants and dates are strings. What a client sends. */
export type NewEventBody = z.input<typeof newEventSchema>;
export type EventUpdateBody = z.input<typeof eventUpdateSchema>;
export type EventWhenBody = z.input<typeof eventWhenSchema>;

export type SubscribeCalendar = z.infer<typeof subscribeCalendarSchema>;
export type SubscribeCalendarBody = z.input<typeof subscribeCalendarSchema>;
