-- Migration: Adds the picture photo source, member.avatar_photo_id, and routine_step.photo_id: pictures copied from the library (PHO-1).

-- AlterEnum
ALTER TYPE "photo_source" ADD VALUE 'picture';

-- AlterTable
ALTER TABLE "member" ADD COLUMN     "avatar_photo_id" UUID;

-- AlterTable
ALTER TABLE "routine_step" ADD COLUMN     "photo_id" UUID;

-- AddForeignKey
ALTER TABLE "member" ADD CONSTRAINT "member_avatar_photo_id_fkey" FOREIGN KEY ("avatar_photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_step" ADD CONSTRAINT "routine_step_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
