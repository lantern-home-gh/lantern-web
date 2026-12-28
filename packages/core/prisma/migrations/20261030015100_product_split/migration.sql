-- Migration: LST-12: names judged as several things or one

-- CreateEnum
CREATE TYPE "product_split_joiner" AS ENUM ('and', 'or');

-- CreateEnum
CREATE TYPE "product_split_status" AS ENUM ('open', 'split', 'kept');

-- CreateTable
CREATE TABLE "product_split" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "product_id" UUID,
    "parts" TEXT[],
    "joiner" "product_split_joiner" NOT NULL,
    "status" "product_split_status" NOT NULL,
    "judge" "product_pair_judge" NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_split_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_split_key_key" ON "product_split"("key");

-- CreateIndex
CREATE INDEX "product_split_product_id_idx" ON "product_split"("product_id");

-- CreateIndex
CREATE INDEX "product_split_status_idx" ON "product_split"("status");

-- AddForeignKey
ALTER TABLE "product_split" ADD CONSTRAINT "product_split_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A split has two to five parts, as splitName reads them (LST-12).
ALTER TABLE "product_split" ADD CONSTRAINT "product_split_parts_check" CHECK (cardinality("parts") BETWEEN 2 AND 5);
