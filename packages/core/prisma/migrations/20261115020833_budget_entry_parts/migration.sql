-- Migration: BUD-9: a bill's total by category: every transaction's one part, and each share one adult's share of one part

-- CreateTable
CREATE TABLE "budget_entry_part" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "category_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "budget_entry_part_pkey" PRIMARY KEY ("id")
);

-- A part moves some money, as its transaction does.
ALTER TABLE "budget_entry_part" ADD CONSTRAINT "budget_entry_part_amount_check" CHECK ("amount" <> 0);

-- AlterTable: nullable until every share has its part.
ALTER TABLE "budget_share" ADD COLUMN "part_id" UUID;

-- data: begin
-- Every transaction gets one part: its total, under the payer's share's category (the first share's, for one without
-- the payer's, which the writes never leave), and every share is that part's. Its test runs this part against rows it
-- makes (apps/web/src/app/api/v1/budget/entries/parts-migration.int.test.ts).
INSERT INTO "budget_entry_part" ("id", "entry_id", "position", "category_id", "amount")
SELECT uuidv7(), e."id", 0, s."category_id", e."amount"
FROM "budget_entry" e
JOIN LATERAL (
  SELECT "category_id" FROM "budget_share"
  WHERE "entry_id" = e."id"
  ORDER BY ("member_id" = e."paid_by_member_id") DESC, "created_at", "id"
  LIMIT 1
) s ON true
WHERE NOT EXISTS (SELECT 1 FROM "budget_entry_part" p WHERE p."entry_id" = e."id");

UPDATE "budget_share" s
SET "part_id" = p."id"
FROM "budget_entry_part" p
WHERE p."entry_id" = s."entry_id" AND p."position" = 0 AND s."part_id" IS NULL;
-- data: end

ALTER TABLE "budget_share" ALTER COLUMN "part_id" SET NOT NULL;

-- DropIndex: a share is one adult's share of one part now, not of the whole transaction.
DROP INDEX "budget_share_entry_id_member_id_key";

-- CreateIndex
CREATE INDEX "budget_entry_part_category_id_idx" ON "budget_entry_part"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_entry_part_entry_id_position_key" ON "budget_entry_part"("entry_id", "position");

-- CreateIndex
CREATE INDEX "budget_share_entry_id_idx" ON "budget_share"("entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_share_part_id_member_id_key" ON "budget_share"("part_id", "member_id");

-- AddForeignKey
ALTER TABLE "budget_entry_part" ADD CONSTRAINT "budget_entry_part_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "budget_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_entry_part" ADD CONSTRAINT "budget_entry_part_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "budget_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_share" ADD CONSTRAINT "budget_share_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "budget_entry_part"("id") ON DELETE CASCADE ON UPDATE CASCADE;
