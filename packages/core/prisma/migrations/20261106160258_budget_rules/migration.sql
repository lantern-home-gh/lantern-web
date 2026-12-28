-- Migration: Payee rules: an adult's patterns that file imported statement lines under a category, with a split if one is given.

-- CreateEnum
CREATE TYPE "budget_rule_match" AS ENUM ('contains', 'regex');

-- CreateTable
CREATE TABLE "budget_rule" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "pattern" VARCHAR(200) NOT NULL,
    "match_type" "budget_rule_match" NOT NULL DEFAULT 'contains',
    "category_id" UUID NOT NULL,
    "shares" JSONB,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_rule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "budget_rule_member_id_sort_order_idx" ON "budget_rule"("member_id", "sort_order");

-- AddForeignKey
ALTER TABLE "budget_rule" ADD CONSTRAINT "budget_rule_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_rule" ADD CONSTRAINT "budget_rule_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "budget_category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
