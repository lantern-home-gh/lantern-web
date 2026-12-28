-- Migration: Each member's first run; members with a login start done

-- CreateEnum
CREATE TYPE "onboarding_stage" AS ENUM ('welcome', 'checklist', 'done');

-- AlterTable
ALTER TABLE "member" ADD COLUMN     "onboarding" "onboarding_stage" NOT NULL DEFAULT 'welcome';

-- Members already using Lantern never see the welcome; members without a login meet it once they're given one.
UPDATE "member" SET "onboarding" = 'done' WHERE "user_id" IS NOT NULL;
