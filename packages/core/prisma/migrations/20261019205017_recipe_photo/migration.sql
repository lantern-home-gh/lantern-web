-- Migration: A recipe's photo (MEAL-3): recipe.photo_id, unlinked when the photo goes

-- AlterTable
ALTER TABLE "recipe" ADD COLUMN     "photo_id" UUID;

-- AddForeignKey
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
