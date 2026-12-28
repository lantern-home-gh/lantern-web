-- Migration: MEAL-3 (#1804): each member's own rating of a recipe, in place of the household's one, whose stored values go.

-- AlterTable
-- The household's one rating goes, and with it every stored value, as the maintainer chose: each member rates from
-- scratch. Dropping the column drops its CHECK, "recipe_rating_check", with it.
ALTER TABLE "recipe" DROP COLUMN "rating";

-- CreateTable
CREATE TABLE "recipe_rating" (
    "recipe_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "stars" SMALLINT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recipe_rating_pkey" PRIMARY KEY ("recipe_id","member_id")
);

-- CreateIndex
CREATE INDEX "recipe_rating_member_id_idx" ON "recipe_rating"("member_id");

-- AddForeignKey
ALTER TABLE "recipe_rating" ADD CONSTRAINT "recipe_rating_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_rating" ADD CONSTRAINT "recipe_rating_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-added: a member's rating is one to five stars. Named for its column, since "recipe_rating_check" was the old
-- column's.
ALTER TABLE "recipe_rating" ADD CONSTRAINT "recipe_rating_stars_check" CHECK ("stars" BETWEEN 1 AND 5);
