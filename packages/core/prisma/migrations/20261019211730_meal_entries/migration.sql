-- Migration: The meal plan (MEAL-2): meal_entry and meal_entry_member, with a recipe or free text CHECK

-- CreateTable
CREATE TABLE "meal_entry" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "slot_id" UUID NOT NULL,
    "recipe_id" UUID,
    "free_text" VARCHAR(120),
    "notes" VARCHAR(500),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meal_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_entry_member" (
    "meal_entry_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "meal_entry_member_pkey" PRIMARY KEY ("meal_entry_id","member_id")
);

-- CreateIndex
CREATE INDEX "meal_entry_date_deleted_at_idx" ON "meal_entry"("date", "deleted_at");

-- AddForeignKey
ALTER TABLE "meal_entry" ADD CONSTRAINT "meal_entry_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "meal_slot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_entry" ADD CONSTRAINT "meal_entry_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_entry_member" ADD CONSTRAINT "meal_entry_member_meal_entry_id_fkey" FOREIGN KEY ("meal_entry_id") REFERENCES "meal_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_entry_member" ADD CONSTRAINT "meal_entry_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-added: an entry is a recipe or free text, never both or neither.
ALTER TABLE "meal_entry" ADD CONSTRAINT "meal_entry_target_check" CHECK (("recipe_id" IS NULL) <> ("free_text" IS NULL));
