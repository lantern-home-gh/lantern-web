-- Migration: lets several linked_photo rows share one copy, so a photo in two albums a linked household shares is kept once

-- DropIndex
DROP INDEX "linked_photo_photo_id_key";
