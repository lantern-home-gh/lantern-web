-- Migration: adds products and the keys that find them (LST-10), and a grocery item's product

-- AlterTable
ALTER TABLE "list_item" ADD COLUMN     "product_id" UUID;

-- CreateTable
CREATE TABLE "product" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "category" VARCHAR(32),
    "last_bought_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_key" (
    "key" TEXT NOT NULL,
    "product_id" UUID NOT NULL,

    CONSTRAINT "product_key_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "product_key_product_id_idx" ON "product_key"("product_id");

-- CreateIndex
CREATE INDEX "list_item_product_id_idx" ON "list_item"("product_id");

-- AddForeignKey
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_key" ADD CONSTRAINT "product_key_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
