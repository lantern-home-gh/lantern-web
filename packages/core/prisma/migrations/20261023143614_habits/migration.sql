-- Migration: Habits: members' recurring targets, and each day's count toward them

-- CreateEnum
CREATE TYPE "habit_period" AS ENUM ('day', 'week');

-- CreateTable
CREATE TABLE "habit" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "emoji" TEXT,
    "target_count" INTEGER NOT NULL,
    "period" "habit_period" NOT NULL,
    "points_per_log" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "habit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "habit_log" (
    "id" UUID NOT NULL,
    "habit_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "habit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "habit_member_id_idx" ON "habit"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "habit_log_habit_id_date_key" ON "habit_log"("habit_id", "date");

-- AddForeignKey
ALTER TABLE "habit" ADD CONSTRAINT "habit_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habit_log" ADD CONSTRAINT "habit_log_habit_id_fkey" FOREIGN KEY ("habit_id") REFERENCES "habit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: a target is at least one, and points and counts are never negative, whatever a write sends.
ALTER TABLE "habit" ADD CONSTRAINT "habit_target_check" CHECK ("target_count" > 0);
ALTER TABLE "habit" ADD CONSTRAINT "habit_points_check" CHECK ("points_per_log" >= 0);
ALTER TABLE "habit_log" ADD CONSTRAINT "habit_log_count_check" CHECK ("count" >= 0);
