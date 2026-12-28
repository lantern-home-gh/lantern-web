-- Migration: Grocery items' recipes (MEAL-4): list_item_recipe

-- CreateTable
CREATE TABLE "list_item_recipe" (
    "list_item_id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,

    CONSTRAINT "list_item_recipe_pkey" PRIMARY KEY ("list_item_id","recipe_id")
);

-- CreateIndex
CREATE INDEX "list_item_recipe_recipe_id_idx" ON "list_item_recipe"("recipe_id");

-- AddForeignKey
ALTER TABLE "list_item_recipe" ADD CONSTRAINT "list_item_recipe_list_item_id_fkey" FOREIGN KEY ("list_item_id") REFERENCES "list_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_item_recipe" ADD CONSTRAINT "list_item_recipe_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
