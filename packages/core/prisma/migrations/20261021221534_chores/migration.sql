-- Migration: The household's chores and their assignees

-- CreateEnum
CREATE TYPE "chore_rotation" AS ENUM ('none', 'round_robin');

-- CreateEnum
CREATE TYPE "missed_policy" AS ENUM ('rollover', 'expire');

-- CreateTable
CREATE TABLE "chore" (
    "id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "emoji" TEXT,
    "schedule_rrule" VARCHAR(200),
    "starts_on" DATE NOT NULL,
    "due_times" VARCHAR(5)[] DEFAULT ARRAY[]::VARCHAR(5)[],
    "points" INTEGER NOT NULL DEFAULT 0,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "show_on_display" BOOLEAN NOT NULL DEFAULT true,
    "rotation" "chore_rotation" NOT NULL DEFAULT 'none',
    "rotation_started_on" DATE NOT NULL,
    "missed_policy" "missed_policy" NOT NULL DEFAULT 'expire',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "chore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chore_assignee" (
    "chore_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chore_assignee_pkey" PRIMARY KEY ("chore_id","member_id")
);

-- CreateIndex
CREATE INDEX "chore_assignee_member_id_idx" ON "chore_assignee"("member_id");

-- AddForeignKey
ALTER TABLE "chore_assignee" ADD CONSTRAINT "chore_assignee_chore_id_fkey" FOREIGN KEY ("chore_id") REFERENCES "chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chore_assignee" ADD CONSTRAINT "chore_assignee_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
