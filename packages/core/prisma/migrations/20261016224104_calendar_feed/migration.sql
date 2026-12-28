-- Migration: adds calendar_feed, the link and sync state of a subscribed calendar (CAL-5, CAL-6)

-- CreateTable
CREATE TABLE "calendar_feed" (
    "calendar_id" UUID NOT NULL,
    "url_encrypted" TEXT NOT NULL,
    "resolved_url_encrypted" TEXT,
    "host" TEXT NOT NULL,
    "etag" TEXT,
    "last_modified" TEXT,
    "body_hash" TEXT,
    "interval_minutes" INTEGER NOT NULL DEFAULT 15,
    "last_synced_at" TIMESTAMPTZ(3),
    "last_attempt_at" TIMESTAMPTZ(3),
    "next_sync_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "calendar_feed_pkey" PRIMARY KEY ("calendar_id")
);

-- CreateIndex
CREATE INDEX "calendar_feed_next_sync_at_idx" ON "calendar_feed"("next_sync_at");

-- AddForeignKey
ALTER TABLE "calendar_feed" ADD CONSTRAINT "calendar_feed_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;
