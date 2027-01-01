-- Migration: photo.storage, where a photo's picture is kept, and photo.link_id, the household that has it

-- CreateEnum
CREATE TYPE "photo_storage" AS ENUM ('local', 'immich', 'linked');

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "link_id" UUID,
ADD COLUMN     "storage" "photo_storage" NOT NULL DEFAULT 'local';

-- AddForeignKey
ALTER TABLE "photo" ADD CONSTRAINT "photo_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "link"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Every photo stored so far is a file here, so each keeps the default, and both CHECKs leave a `local` row alone: an old
-- one may have no source_ref, no files, or no link any more. They hold the rows a later version moves elsewhere.
-- Both name only the storage they're about, so another can be added without changing them.

-- A picture Immich has can't be found without its asset id.
ALTER TABLE "photo" ADD CONSTRAINT "photo_immich_check" CHECK ("storage" <> 'immich' OR "source_ref" IS NOT NULL);

-- One a linked household has needs its id there and the link to ask through. Unlinking sets link_id null, which only a
-- photo nobody is shown may have: one that has left the library, or a picture marked failed.
ALTER TABLE "photo" ADD CONSTRAINT "photo_linked_check" CHECK (
  "storage" <> 'linked'
  OR ("source_ref" IS NOT NULL AND ("link_id" IS NOT NULL OR "deleted_at" IS NOT NULL OR "status" = 'failed'))
);
