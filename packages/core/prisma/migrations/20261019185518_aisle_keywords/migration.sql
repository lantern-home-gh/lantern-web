-- Migration: The household's grocery keywords (LST-2): aisle_keyword, overriding the built-in starter map

-- CreateTable
CREATE TABLE "aisle_keyword" (
    "id" UUID NOT NULL,
    "keyword" VARCHAR(100) NOT NULL,
    "category" VARCHAR(32),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "aisle_keyword_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "aisle_keyword_keyword_key" ON "aisle_keyword"("keyword");
