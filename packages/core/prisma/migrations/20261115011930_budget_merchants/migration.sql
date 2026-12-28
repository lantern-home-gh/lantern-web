-- Migration: BUD-9: the household's merchants, their aliases, proportions, and each adult's split; payee rules moved into them and dropped; a transaction's merchant

-- CreateEnum
CREATE TYPE "budget_merchant_alias_kind" AS ENUM ('exact', 'contains', 'regex');

-- AlterTable
ALTER TABLE "budget_entry" ADD COLUMN     "merchant_id" UUID;

-- CreateTable
CREATE TABLE "budget_merchant" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "name_key" VARCHAR(80) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_merchant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_merchant_alias" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "kind" "budget_merchant_alias_kind" NOT NULL,
    "pattern" VARCHAR(200) NOT NULL,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "learned" BOOLEAN NOT NULL DEFAULT false,
    "added_by_member_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_merchant_alias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_merchant_part" (
    "merchant_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "share" INTEGER NOT NULL,

    CONSTRAINT "budget_merchant_part_pkey" PRIMARY KEY ("merchant_id","category_id")
);

-- CreateTable
CREATE TABLE "budget_merchant_preference" (
    "merchant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "split" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_merchant_preference_pkey" PRIMARY KEY ("merchant_id","member_id")
);

-- CreateTable
CREATE TABLE "budget_merchant_pair" (
    "merchant_a_id" UUID NOT NULL,
    "merchant_b_id" UUID NOT NULL,
    "marked_by_member_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_merchant_pair_pkey" PRIMARY KEY ("merchant_a_id","merchant_b_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "budget_merchant_name_key_key" ON "budget_merchant"("name_key");

-- CreateIndex
CREATE INDEX "budget_merchant_alias_merchant_id_idx" ON "budget_merchant_alias"("merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_merchant_alias_kind_pattern_key" ON "budget_merchant_alias"("kind", "pattern");

-- CreateIndex
CREATE INDEX "budget_merchant_preference_member_id_idx" ON "budget_merchant_preference"("member_id");

-- CreateIndex
CREATE INDEX "budget_entry_merchant_id_idx" ON "budget_entry"("merchant_id");

-- AddForeignKey
ALTER TABLE "budget_entry" ADD CONSTRAINT "budget_entry_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "budget_merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_alias" ADD CONSTRAINT "budget_merchant_alias_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "budget_merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_alias" ADD CONSTRAINT "budget_merchant_alias_added_by_member_id_fkey" FOREIGN KEY ("added_by_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_part" ADD CONSTRAINT "budget_merchant_part_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "budget_merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_part" ADD CONSTRAINT "budget_merchant_part_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "budget_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_preference" ADD CONSTRAINT "budget_merchant_preference_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "budget_merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_preference" ADD CONSTRAINT "budget_merchant_preference_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_pair" ADD CONSTRAINT "budget_merchant_pair_merchant_a_id_fkey" FOREIGN KEY ("merchant_a_id") REFERENCES "budget_merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_pair" ADD CONSTRAINT "budget_merchant_pair_merchant_b_id_fkey" FOREIGN KEY ("merchant_b_id") REFERENCES "budget_merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_merchant_pair" ADD CONSTRAINT "budget_merchant_pair_marked_by_member_id_fkey" FOREIGN KEY ("marked_by_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A part is 1 to 10,000 basis points; a merchant's add up to 10,000, which the app checks on every write.
ALTER TABLE "budget_merchant_part" ADD CONSTRAINT "budget_merchant_part_share_check" CHECK ("share" BETWEEN 1 AND 10000);

-- A pair is kept once, the lower id first.
ALTER TABLE "budget_merchant_pair" ADD CONSTRAINT "budget_merchant_pair_order_check" CHECK ("merchant_a_id" < "merchant_b_id");

-- data: begin
-- Payee rules become merchants (docs/decisions/1826-merchants.md, "Moving payee rules over"). Its test runs this part
-- against rules it makes (apps/web/src/app/api/v1/budget/merchants/migration.int.test.ts).
-- 1. Rules group by kind and pattern: a `contains` pattern trimmed and lowercased, a `regex` one as written.
CREATE TEMPORARY TABLE "rule_group" AS
SELECT r.*,
  CASE WHEN r."match_type" = 'contains' THEN lower(btrim(r."pattern")) ELSE r."pattern" END AS "group_key"
FROM "budget_rule" r;

-- 2. One merchant per group, from its earliest rule, named from its pattern: a `contains` pattern's words capitalized,
-- a `regex` pattern's letters and spaces or "Merchant", and " (2)" after a name already taken.
CREATE TEMPORARY TABLE "rule_merchant" AS
WITH "firsts" AS (
  SELECT DISTINCT ON ("match_type", "group_key")
    "match_type", "group_key", "id" AS "rule_id", "member_id", btrim("pattern") AS "pattern", "category_id",
    "sort_order", "created_at"
  FROM "rule_group"
  ORDER BY "match_type", "group_key", "created_at", "id"
), "named" AS (
  SELECT "firsts".*,
    left(CASE WHEN "match_type" = 'contains' THEN initcap("pattern")
      ELSE coalesce(
        nullif(btrim(regexp_replace(regexp_replace("pattern", '[^[:alpha:][:space:]]', '', 'g'), '\s+', ' ', 'g')), ''),
        'Merchant')
    END, 72) AS "base"
  FROM "firsts"
), "numbered" AS (
  SELECT "named".*, row_number() OVER (PARTITION BY lower("base") ORDER BY "created_at", "rule_id") AS "nth"
  FROM "named"
)
SELECT uuidv7() AS "merchant_id", "numbered".*,
  "base" || CASE WHEN "nth" > 1 THEN ' (' || "nth" || ')' ELSE '' END AS "name"
FROM "numbered";

INSERT INTO "budget_merchant" ("id", "name", "name_key", "created_at", "updated_at")
SELECT "merchant_id", "name", lower("name"), "created_at", CURRENT_TIMESTAMP FROM "rule_merchant";

-- 3. The pattern becomes the merchant's alias, of the same kind; 6. its rule's place in its adult's order its rank.
INSERT INTO "budget_merchant_alias" ("id", "merchant_id", "kind", "pattern", "rank", "learned", "added_by_member_id",
  "created_at")
SELECT uuidv7(), "merchant_id", "match_type"::text::"budget_merchant_alias_kind", "pattern", "sort_order", false,
  "member_id", "created_at"
FROM "rule_merchant";

-- 4. The earliest rule's category becomes the merchant's one proportion, unless it's archived, when it matched nothing.
INSERT INTO "budget_merchant_part" ("merchant_id", "category_id", "share")
SELECT m."merchant_id", m."category_id", 10000
FROM "rule_merchant" m
JOIN "budget_category" c ON c."id" = m."category_id"
WHERE c."archived_at" IS NULL;

-- 5. Each adult's earliest rule in the group gives their split, as their preference.
INSERT INTO "budget_merchant_preference" ("merchant_id", "member_id", "split", "updated_at")
SELECT "merchant_id", "member_id", "shares", CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (m."merchant_id", g."member_id") m."merchant_id", g."member_id", g."shares"
  FROM "rule_group" g
  JOIN "rule_merchant" m ON m."match_type" = g."match_type" AND m."group_key" = g."group_key"
  ORDER BY m."merchant_id", g."member_id", g."created_at", g."id"
) "earliest"
WHERE "shares" IS NOT NULL;

-- The audit log keeps what the move decided: the categories the group's other rules had, and an adult's earlier,
-- shorter `contains` rule that shadowed this one and no longer wins, now that the longer pattern does.
INSERT INTO "audit_log" ("id", "actor", "action", "entity", "entity_id", "diff")
SELECT uuidv7(), 'system', 'budget.merchant.migrate', 'budget_merchant', m."merchant_id"::text,
  jsonb_build_object(
    'name', m."name",
    'kind', m."match_type",
    'pattern', m."pattern",
    'categoryId', m."category_id",
    'otherCategories', (
      SELECT coalesce(jsonb_agg(DISTINCT g."category_id"), '[]'::jsonb)
      FROM "rule_group" g
      WHERE g."match_type" = m."match_type" AND g."group_key" = m."group_key" AND g."category_id" <> m."category_id"
    ),
    'shadowedBy', (
      SELECT coalesce(jsonb_agg(DISTINCT btrim(e."pattern")), '[]'::jsonb)
      FROM "rule_group" g
      JOIN "rule_group" e ON e."member_id" = g."member_id" AND e."sort_order" < g."sort_order"
      WHERE g."match_type" = 'contains' AND e."match_type" = 'contains'
        AND g."group_key" = m."group_key" AND m."match_type" = 'contains'
        AND e."group_key" <> g."group_key" AND position(e."group_key" IN g."group_key") > 0
    ))
FROM "rule_merchant" m;

DROP TABLE "rule_merchant";
DROP TABLE "rule_group";
-- data: end

-- 7. Payee rules go.
ALTER TABLE "budget_rule" DROP CONSTRAINT "budget_rule_category_id_fkey";
ALTER TABLE "budget_rule" DROP CONSTRAINT "budget_rule_member_id_fkey";
DROP TABLE "budget_rule";
DROP TYPE "budget_rule_match";
