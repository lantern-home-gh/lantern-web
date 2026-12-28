-- Migration: gives an existing household a To-dos list when it has no to-do list (LST-1, LST-8); setup creates it for new ones

-- After the household's own lists, so nothing it has moves; a deleted to-do list doesn't count, as the section shows none.
INSERT INTO "list" ("id", "name", "color", "icon", "type", "sort_order", "created_at", "updated_at")
SELECT uuidv7(), 'To-dos', 'sky', '✅', 'todo',
  COALESCE((SELECT max("sort_order") + 1 FROM "list" WHERE "deleted_at" IS NULL), 1), now(), now()
WHERE EXISTS (SELECT 1 FROM "household")
  AND NOT EXISTS (SELECT 1 FROM "list" WHERE "type" = 'todo' AND "deleted_at" IS NULL);
