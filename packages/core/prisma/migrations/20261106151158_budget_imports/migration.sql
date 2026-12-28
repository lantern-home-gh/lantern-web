-- Migration: Statement imports: bank accounts with their column mappings, the imports, and each imported transaction's import and duplicate key.

-- AlterTable
ALTER TABLE "budget_entry" ADD COLUMN     "duplicate_key" CHAR(64),
ADD COLUMN     "import_id" UUID;

-- CreateTable
CREATE TABLE "budget_account" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "mapping" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_import" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "counts" JSONB NOT NULL,
    "undone_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_import_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "budget_account_member_id_name_key" ON "budget_account"("member_id", "name");

-- CreateIndex
CREATE INDEX "budget_import_member_id_created_at_idx" ON "budget_import"("member_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "budget_entry_duplicate_key_key" ON "budget_entry"("duplicate_key");

-- CreateIndex
CREATE INDEX "budget_entry_import_id_idx" ON "budget_entry"("import_id");

-- AddForeignKey
ALTER TABLE "budget_entry" ADD CONSTRAINT "budget_entry_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "budget_import"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_account" ADD CONSTRAINT "budget_account_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_import" ADD CONSTRAINT "budget_import_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "budget_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_import" ADD CONSTRAINT "budget_import_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
