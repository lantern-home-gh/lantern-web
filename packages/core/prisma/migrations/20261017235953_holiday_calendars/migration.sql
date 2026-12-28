-- Migration: Holiday calendars by country and region (CAL-9): calendar.holiday_country, holiday_region, holiday_types.

-- AlterTable
ALTER TABLE "calendar" ADD COLUMN     "holiday_country" TEXT,
ADD COLUMN     "holiday_region" TEXT,
ADD COLUMN     "holiday_types" TEXT[] DEFAULT ARRAY[]::TEXT[];
