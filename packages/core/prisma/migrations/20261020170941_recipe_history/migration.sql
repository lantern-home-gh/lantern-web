-- Migration: MEAL-3 (#343): the cook log behind Made it, and the household's rating of a recipe.

-- AlterTable
ALTER TABLE "recipe" ADD COLUMN     "rating" SMALLINT;

-- CreateTable
CREATE TABLE "recipe_cook" (
    "id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,
    "made_on" DATE NOT NULL,
    "note" VARCHAR(500),
    "member_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_cook_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recipe_cook_recipe_id_made_on_idx" ON "recipe_cook"("recipe_id", "made_on");

-- AddForeignKey
ALTER TABLE "recipe_cook" ADD CONSTRAINT "recipe_cook_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_cook" ADD CONSTRAINT "recipe_cook_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-added: a rating is one to five stars, or none.
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_rating_check" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
