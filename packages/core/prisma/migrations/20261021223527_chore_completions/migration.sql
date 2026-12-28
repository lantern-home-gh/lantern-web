-- Migration: What was done with chores' occurrences

-- CreateEnum
CREATE TYPE "chore_completion_status" AS ENUM ('done', 'pending_approval', 'approved', 'skipped');

-- CreateTable
CREATE TABLE "chore_completion" (
    "id" UUID NOT NULL,
    "chore_id" UUID NOT NULL,
    "occurrence_date" DATE NOT NULL,
    "occurrence_time" VARCHAR(5),
    "member_id" UUID NOT NULL,
    "status" "chore_completion_status" NOT NULL,
    "completed_at" TIMESTAMPTZ(3) NOT NULL,
    "device_id" UUID,
    "user_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "chore_completion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chore_completion_occurrence_date_idx" ON "chore_completion"("occurrence_date");

-- CreateIndex
-- Hand-edited: NULLS NOT DISTINCT, so an untimed occurrence (occurrence_time null) is done once per member. Prisma's
-- generated index would treat every null as distinct and allow two completions of the same day.
CREATE UNIQUE INDEX "chore_completion_chore_id_occurrence_date_occurrence_time_m_key" ON "chore_completion"("chore_id", "occurrence_date", "occurrence_time", "member_id") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "chore_completion" ADD CONSTRAINT "chore_completion_chore_id_fkey" FOREIGN KEY ("chore_id") REFERENCES "chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chore_completion" ADD CONSTRAINT "chore_completion_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
