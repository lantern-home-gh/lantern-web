-- Migration: gives an existing household the four default meal slots; setup creates them for new ones

INSERT INTO "meal_slot" ("id", "kind", "name", "color", "sort_order", "visible", "created_at", "updated_at")
SELECT uuidv7(), v.kind::"meal_slot_kind", NULL, v.color::"member_color", v.ord, true, now(), now()
FROM (VALUES ('breakfast', 'sunflower', 0), ('lunch', 'lime', 1), ('dinner', 'coral', 2), ('snack', 'lavender', 3))
  AS v(kind, color, ord)
WHERE EXISTS (SELECT 1 FROM "household")
  AND NOT EXISTS (SELECT 1 FROM "meal_slot");
