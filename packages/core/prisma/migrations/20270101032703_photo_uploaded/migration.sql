-- Migration: photo.uploaded, for the photos people sent, which count toward a storage limit

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "uploaded" BOOLEAN NOT NULL DEFAULT false;

-- The photos people sent before the column, told from the rest by how each was stored (docs/decisions/2102-storage-limit.md):
--   - every `upload` is a relative's;
--   - a recipe's photo was sent when it has no address it was fetched from and isn't one of the demo's, the only PNGs;
--   - a picture is an avatar someone sent, or a copy of a library photo. Avatars can be sent since 1 December 2026, fit
--     1024 px, and have both their times from one clock reading. A copy has its photo's size to the byte, or times a
--     moment apart. One that could be either counts as sent, which costs the household a few hundred kilobytes, where
--     the other mistake would let a later release take someone's own avatar for a copy.
-- data: begin
UPDATE "photo" AS p
SET "uploaded" = true
WHERE p."source" = 'upload'
  OR (p."source" = 'recipe' AND p."source_ref" IS NULL AND p."display_key" NOT LIKE '%.png')
  OR (
    p."source" = 'picture'
    AND p."created_at" >= TIMESTAMPTZ '2026-12-01 00:00:00+00'
    AND GREATEST(p."width", p."height") <= 1024
    AND p."sorted_at" = p."created_at"
    AND NOT EXISTS (
      SELECT 1 FROM "photo" AS l
      WHERE l."source" IN ('immich', 'linked', 'upload')
        AND l."bytes" = p."bytes" AND l."width" = p."width" AND l."height" = p."height"
    )
  );
-- data: end
