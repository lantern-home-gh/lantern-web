-- Migration: gives an existing household its birthdays calendar (MEM-3); setup creates it for new ones.

INSERT INTO "calendar" ("id", "kind", "name", "color", "visible", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), 'birthdays', 'Birthdays', 'coral', true, 0, now(), now()
WHERE EXISTS (SELECT 1 FROM "household")
  AND NOT EXISTS (SELECT 1 FROM "calendar" WHERE "kind" = 'birthdays');
