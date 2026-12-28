-- Migration: AI-7's product pairs, and the ai audit actor (#1102)

-- CreateEnum
CREATE TYPE "product_pair_verdict" AS ENUM ('same', 'close', 'different');

-- CreateEnum
CREATE TYPE "product_pair_status" AS ENUM ('open', 'merged', 'not_same', 'done');

-- AlterEnum
ALTER TYPE "audit_actor" ADD VALUE 'ai';

-- CreateTable
CREATE TABLE "product_pair" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "other_id" UUID NOT NULL,
    "product_name" VARCHAR(200) NOT NULL,
    "other_name" VARCHAR(200) NOT NULL,
    "verdict" "product_pair_verdict" NOT NULL,
    "status" "product_pair_status" NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_pair_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_pair_other_id_idx" ON "product_pair"("other_id");

-- CreateIndex
CREATE INDEX "product_pair_status_idx" ON "product_pair"("status");

-- CreateIndex
CREATE UNIQUE INDEX "product_pair_product_id_other_id_key" ON "product_pair"("product_id", "other_id");

-- AddForeignKey
ALTER TABLE "product_pair" ADD CONSTRAINT "product_pair_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_pair" ADD CONSTRAINT "product_pair_other_id_fkey" FOREIGN KEY ("other_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The lower id first, so a pair has one row whichever way round it was found (AI-7).
ALTER TABLE "product_pair" ADD CONSTRAINT "product_pair_order" CHECK ("product_id" < "other_id");
