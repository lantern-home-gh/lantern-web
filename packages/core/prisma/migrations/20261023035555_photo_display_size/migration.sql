-- Migration: Records the size each Immich photo's display rendition was made for, so a larger display's pairing can render it again (#664).

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "display_size" INTEGER;

-- A photo rendered before this column counts as made for its rendition's longest edge, and at least 1920 px, the floor
-- every rendition has had. One cut to that edge is made again once a larger display pairs; one under 1920 px came
-- from a smaller original, so it is never downloaded again. An original exactly as large as its old target costs one
-- download more than needed.
UPDATE "photo" SET "display_size" = GREATEST("width", "height", 1920)
WHERE "source" = 'immich' AND "width" IS NOT NULL;
