-- Migration: A product's own store: product.store_id, the store it is always bought at, or none for any.

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "store_id" UUID;

-- CreateIndex
CREATE INDEX "product_store_id_idx" ON "product"("store_id");

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
