-- Migration: BUD-10: Paid back many to many: budget_tie replaces budget_entry.pays_back_id

-- CreateTable
CREATE TABLE "budget_tie" (
    "id" UUID NOT NULL,
    "income_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_tie_pkey" PRIMARY KEY ("id")
);

-- A transaction never pays itself back.
ALTER TABLE "budget_tie" ADD CONSTRAINT "budget_tie_sides_check" CHECK ("income_id" <> "expense_id");

-- CreateIndex
CREATE INDEX "budget_tie_expense_id_idx" ON "budget_tie"("expense_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_tie_income_id_expense_id_key" ON "budget_tie"("income_id", "expense_id");

-- AddForeignKey
ALTER TABLE "budget_tie" ADD CONSTRAINT "budget_tie_income_id_fkey" FOREIGN KEY ("income_id") REFERENCES "budget_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_tie" ADD CONSTRAINT "budget_tie_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "budget_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- data: begin
-- Every one-to-one tie becomes a row. Deleting either side cleared the column, so each names two live transactions.
-- Its test runs this part against rows it makes (apps/web/src/app/api/v1/budget/ties/migration.int.test.ts).
INSERT INTO "budget_tie" ("id", "income_id", "expense_id")
SELECT uuidv7(), "id", "pays_back_id"
FROM "budget_entry"
WHERE "pays_back_id" IS NOT NULL;
-- data: end

-- DropForeignKey
ALTER TABLE "budget_entry" DROP CONSTRAINT "budget_entry_pays_back_id_fkey";

-- DropIndex
DROP INDEX "budget_entry_pays_back_id_key";

-- AlterTable
ALTER TABLE "budget_entry" DROP COLUMN "pays_back_id";
