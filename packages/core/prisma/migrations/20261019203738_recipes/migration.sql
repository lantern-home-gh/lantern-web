-- Migration: The recipe box (MEAL-3): recipe, with servings and time CHECKs

-- CreateTable
CREATE TABLE "recipe" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "source_url" VARCHAR(2048),
    "servings" INTEGER NOT NULL,
    "yield_text" VARCHAR(100),
    "prep_minutes" INTEGER,
    "cook_minutes" INTEGER,
    "total_minutes" INTEGER,
    "ingredients" JSONB NOT NULL DEFAULT '[]',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(5000),
    "created_by_member_id" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recipe_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recipe_deleted_at_title_idx" ON "recipe"("deleted_at", "title");

-- AddForeignKey
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_created_by_member_id_fkey" FOREIGN KEY ("created_by_member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-added: servings within the scaler's range, and no negative times.
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_servings_check" CHECK ("servings" BETWEEN 1 AND 100);
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_minutes_check" CHECK (
  ("prep_minutes" IS NULL OR "prep_minutes" >= 0)
  AND ("cook_minutes" IS NULL OR "cook_minutes" >= 0)
  AND ("total_minutes" IS NULL OR "total_minutes" >= 0)
);
