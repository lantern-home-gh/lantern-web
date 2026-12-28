-- Migration: gives an existing household its hidden Meals calendar (MEAL-5); setup creates it for new ones.

INSERT INTO "calendar" ("id", "kind", "name", "color", "visible", "sort_order", "created_at", "updated_at")
SELECT uuidv7(), 'meals', 'Meals', 'tangerine', false, 0, now(), now()
WHERE EXISTS (SELECT 1 FROM "household")
  AND NOT EXISTS (SELECT 1 FROM "calendar" WHERE "kind" = 'meals');
