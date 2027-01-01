-- Migration: a linked household's photo is one row for its link and its id there, whichever of its albums list it

-- Prisma's schema can't say an index covers only some rows, so it's noted beside the columns there. Pictures are left
-- out: any number of avatars, steps, and rewards can name the same photo.

-- No row stored before this can break it. Each linked photo so far is a copy without a link_id, and rows with a null
-- never count as the same. A copy gets its link and its id there from the next push or removal, which takes only one of
-- two copies of a photo (claimPhotos in packages/core/src/links/linked-photos.ts).
CREATE UNIQUE INDEX "photo_linked_once_key" ON "photo"("link_id", "source_ref") WHERE "source" = 'linked';
