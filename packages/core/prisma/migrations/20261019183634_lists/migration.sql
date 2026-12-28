-- Migration: Lists and their items (LST-1, LST-2): list and list_item, soft-deleted, with one default Grocery list

-- CreateEnum
CREATE TYPE "list_type" AS ENUM ('grocery', 'todo', 'generic');

-- CreateTable
CREATE TABLE "list" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "color" "member_color" NOT NULL,
    "icon" VARCHAR(16) NOT NULL,
    "type" "list_type" NOT NULL,
    "is_default_grocery" BOOLEAN,
    "sort_order" INTEGER NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "list_item" (
    "id" UUID NOT NULL,
    "list_id" UUID NOT NULL,
    "text" VARCHAR(200) NOT NULL,
    "quantity" DOUBLE PRECISION,
    "unit" VARCHAR(16),
    "category" VARCHAR(32),
    "assignee_id" UUID,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "checked_at" TIMESTAMPTZ(3),
    "sort_order" DOUBLE PRECISION NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "list_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "list_is_default_grocery_key" ON "list"("is_default_grocery");

-- CreateIndex
CREATE INDEX "list_item_list_id_deleted_at_sort_order_idx" ON "list_item"("list_id", "deleted_at", "sort_order");

-- CreateIndex
CREATE INDEX "list_item_assignee_id_idx" ON "list_item"("assignee_id");

-- AddForeignKey
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-added: what the schema can't say, left alone by later diffs (docs/plan.md, "Things to verify early").
-- The default flag is true or null, and only on a grocery list.
ALTER TABLE "list" ADD CONSTRAINT "list_default_grocery_check"
    CHECK ("is_default_grocery" IS NULL OR ("is_default_grocery" AND "type" = 'grocery'));
-- A quantity is a positive amount, or none.
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_quantity_check" CHECK ("quantity" IS NULL OR "quantity" > 0);
-- An item has a checked time exactly while it is checked.
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_checked_check" CHECK ("checked" = ("checked_at" IS NOT NULL));
