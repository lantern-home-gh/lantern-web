-- Migration: Routines (CHR-5): a member's ordered steps in a time window on chosen days, and each day's run

-- CreateTable
CREATE TABLE "routine" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "window_start" VARCHAR(5) NOT NULL,
    "window_end" VARCHAR(5) NOT NULL,
    "days_rrule" TEXT NOT NULL,
    "points_on_complete" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_step" (
    "id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "emoji" TEXT,
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "routine_step_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_run" (
    "id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "completed_step_ids" JSONB NOT NULL DEFAULT '[]',
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routine_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "routine_member_id_idx" ON "routine"("member_id");

-- CreateIndex
CREATE INDEX "routine_step_routine_id_sort_order_idx" ON "routine_step"("routine_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "routine_run_routine_id_date_key" ON "routine_run"("routine_id", "date");

-- AddForeignKey
ALTER TABLE "routine" ADD CONSTRAINT "routine_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_step" ADD CONSTRAINT "routine_step_routine_id_fkey" FOREIGN KEY ("routine_id") REFERENCES "routine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_run" ADD CONSTRAINT "routine_run_routine_id_fkey" FOREIGN KEY ("routine_id") REFERENCES "routine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: what the API checks, held by the table too. "HH:MM" text sorts as the times do, so the window ends
-- after it starts, the same day.
ALTER TABLE "routine" ADD CONSTRAINT "routine_window_check" CHECK ("window_start" < "window_end");
ALTER TABLE "routine" ADD CONSTRAINT "routine_points_check" CHECK ("points_on_complete" >= 0);
