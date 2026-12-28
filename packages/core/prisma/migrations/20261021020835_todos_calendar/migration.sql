-- Migration: gives an existing household its To-dos calendar, shown (LST-8); setup creates it for new ones.

INSERT INTO "calendar" ("id", "kind", "name", "color", "visible", "sort_order", "created_at", "updated_at")
SELECT uuidv7(), 'todos', 'To-dos', 'sky', true, 0, now(), now()
WHERE EXISTS (SELECT 1 FROM "household")
  AND NOT EXISTS (SELECT 1 FROM "calendar" WHERE "kind" = 'todos');
