-- Migration: Budget categories show icons, not emojis (#1721): an icon key for each category, filled in from the
-- starter categories' emojis (EMOJI_ICONS in @app/shared). Emojis that aren't a starter's leave it null, the default tag.

-- AlterTable
ALTER TABLE "budget_category" ADD COLUMN "icon" VARCHAR(32);

-- Backfill
UPDATE "budget_category" SET "icon" = CASE "emoji"
  WHEN '💼' THEN 'briefcase'
  WHEN '🧰' THEN 'wrench'
  WHEN '📈' THEN 'trending-up'
  WHEN '🎁' THEN 'gift'
  WHEN '➕' THEN 'plus'
  WHEN '🏠' THEN 'house'
  WHEN '💡' THEN 'lightbulb'
  WHEN '📶' THEN 'wifi'
  WHEN '🛒' THEN 'shopping-cart'
  WHEN '🚌' THEN 'bus'
  WHEN '🚗' THEN 'car'
  WHEN '🩺' THEN 'stethoscope'
  WHEN '💳' THEN 'credit-card'
  WHEN '🍽️' THEN 'utensils'
  WHEN '🛍️' THEN 'shopping-bag'
  WHEN '🔁' THEN 'repeat'
  WHEN '🧴' THEN 'sparkles'
  WHEN '💝' THEN 'heart'
  WHEN '✈️' THEN 'plane'
  WHEN '📦' THEN 'package'
  ELSE NULL
END
WHERE "emoji" IS NOT NULL;
