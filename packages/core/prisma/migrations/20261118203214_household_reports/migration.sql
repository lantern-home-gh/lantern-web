-- Migration: The household's usage and error reports setting: the choice, when an admin answered, and its random report id (TEL-1)

-- AlterTable
ALTER TABLE "household" ADD COLUMN     "report_id" UUID NOT NULL DEFAULT gen_random_uuid(),
ADD COLUMN     "reports_answered_at" TIMESTAMPTZ(3),
ADD COLUMN     "reports_on" BOOLEAN NOT NULL DEFAULT true;
