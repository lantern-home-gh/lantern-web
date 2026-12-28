-- Migration: gives an existing household its default Grocery list; setup creates it for new ones

INSERT INTO "list" ("id", "name", "color", "icon", "type", "is_default_grocery", "sort_order", "created_at", "updated_at")
SELECT uuidv7(), 'Grocery', 'lime', '🛒', 'grocery', true, 0, now(), now()
WHERE EXISTS (SELECT 1 FROM "household")
  AND NOT EXISTS (SELECT 1 FROM "list" WHERE "is_default_grocery");
