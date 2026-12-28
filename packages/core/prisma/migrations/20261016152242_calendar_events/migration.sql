-- Migration: Calendars, events with recurrence, and member assignment

-- CreateEnum
CREATE TYPE "calendar_kind" AS ENUM ('local', 'feed', 'holiday', 'invited');

-- CreateEnum
CREATE TYPE "event_source" AS ENUM ('local', 'feed', 'email', 'ai');

-- CreateTable
CREATE TABLE "calendar" (
    "id" UUID NOT NULL,
    "kind" "calendar_kind" NOT NULL DEFAULT 'local',
    "name" TEXT NOT NULL,
    "color" "member_color" NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "calendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_default_member" (
    "calendar_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "calendar_default_member_pkey" PRIMARY KEY ("calendar_id","member_id")
);

-- CreateTable
CREATE TABLE "event" (
    "id" UUID NOT NULL,
    "calendar_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "recurrence_id" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "all_day" BOOLEAN NOT NULL,
    "start_at" TIMESTAMPTZ(3),
    "end_at" TIMESTAMPTZ(3),
    "tzid" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "rrule" TEXT,
    "exdates" JSONB NOT NULL DEFAULT '[]',
    "span_start" TIMESTAMPTZ(3) NOT NULL,
    "span_end" TIMESTAMPTZ(3),
    "members_manual" BOOLEAN NOT NULL DEFAULT false,
    "source" "event_source" NOT NULL DEFAULT 'local',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_member" (
    "event_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "event_member_pkey" PRIMARY KEY ("event_id","member_id")
);

-- CreateIndex
CREATE INDEX "calendar_deleted_at_sort_order_idx" ON "calendar"("deleted_at", "sort_order");

-- CreateIndex
CREATE INDEX "calendar_default_member_member_id_idx" ON "calendar_default_member"("member_id");

-- CreateIndex
CREATE INDEX "event_span_start_span_end_idx" ON "event"("span_start", "span_end");

-- CreateIndex
CREATE INDEX "event_calendar_id_deleted_at_idx" ON "event"("calendar_id", "deleted_at");

-- CreateIndex
-- Hand-edited: NULLS NOT DISTINCT, so a series has exactly one master row (recurrence_id null) per calendar and uid.
-- Prisma's generated index would treat every null as distinct and allow duplicate masters.
CREATE UNIQUE INDEX "event_calendar_id_uid_recurrence_id_key" ON "event"("calendar_id", "uid", "recurrence_id") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "event_member_member_id_idx" ON "event_member"("member_id");

-- AddForeignKey
ALTER TABLE "calendar_default_member" ADD CONSTRAINT "calendar_default_member_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_default_member" ADD CONSTRAINT "calendar_default_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event" ADD CONSTRAINT "event_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_member" ADD CONSTRAINT "event_member_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_member" ADD CONSTRAINT "event_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-added checks (Prisma doesn't model them; core validates the same rules before writing):
-- an all-day event has dates (end exclusive, after the start) and no instants or zone; a timed event has instants
-- (end after the start) and the zone they were authored in, and no dates.
ALTER TABLE "event" ADD CONSTRAINT "event_when_check" CHECK (
    ("all_day" AND "start_date" IS NOT NULL AND "end_date" IS NOT NULL AND "end_date" > "start_date"
        AND "start_at" IS NULL AND "end_at" IS NULL AND "tzid" IS NULL)
    OR (NOT "all_day" AND "start_at" IS NOT NULL AND "end_at" IS NOT NULL AND "end_at" > "start_at"
        AND "tzid" IS NOT NULL AND "start_date" IS NULL AND "end_date" IS NULL)
);
-- An override replaces one occurrence; it can't be a series of its own.
ALTER TABLE "event" ADD CONSTRAINT "event_override_check" CHECK ("recurrence_id" IS NULL OR "rrule" IS NULL);
