-- Migration: FB-5: what an import from a link read, kept 30 days to compare with the first save

-- CreateTable
CREATE TABLE "recipe_import_read" (
    "id" UUID NOT NULL,
    "link" VARCHAR(2048) NOT NULL,
    "importer" VARCHAR(120) NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "recipe_id" UUID,
    "caption" VARCHAR(5000),
    "read" JSONB NOT NULL,
    "counts" JSONB,
    "checked_at" TIMESTAMPTZ(3),
    "reported_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_import_read_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recipe_import_read_recipe_id_idx" ON "recipe_import_read"("recipe_id");

-- CreateIndex
CREATE INDEX "recipe_import_read_link_importer_idx" ON "recipe_import_read"("link", "importer");

-- CreateIndex
CREATE INDEX "recipe_import_read_created_at_idx" ON "recipe_import_read"("created_at");

-- AddForeignKey
ALTER TABLE "recipe_import_read" ADD CONSTRAINT "recipe_import_read_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;
