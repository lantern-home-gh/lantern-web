-- Migration: The budget (BUD-1 to BUD-5): each adult's budget and its viewers, the household's categories, plans, transactions and their shares, settlements, and monthly repeats.

-- CreateEnum
CREATE TYPE "budget_category_kind" AS ENUM ('income', 'expense');

-- CreateEnum
CREATE TYPE "budget_entry_source" AS ENUM ('typed', 'csv', 'receipt', 'repeat');

-- CreateTable
CREATE TABLE "budget" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_viewer" (
    "budget_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_viewer_pkey" PRIMARY KEY ("budget_id","member_id")
);

-- CreateTable
CREATE TABLE "budget_category" (
    "id" UUID NOT NULL,
    "kind" "budget_category_kind" NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "emoji" VARCHAR(16),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_plan" (
    "id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "month" DATE,
    "amount" BIGINT NOT NULL,
    "expression" VARCHAR(200),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_entry" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "payee" VARCHAR(200),
    "note" VARCHAR(1000),
    "paid_by_member_id" UUID NOT NULL,
    "source" "budget_entry_source" NOT NULL DEFAULT 'typed',
    "repeat_id" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_share" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "added_by_member_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_share_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_settlement" (
    "id" UUID NOT NULL,
    "from_member_id" UUID NOT NULL,
    "to_member_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "note" VARCHAR(1000),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_repeat" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "day_of_month" INTEGER NOT NULL,
    "entry" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "budget_repeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "budget_member_id_key" ON "budget"("member_id");

-- CreateIndex
CREATE INDEX "budget_viewer_member_id_idx" ON "budget_viewer"("member_id");

-- CreateIndex
CREATE INDEX "budget_category_kind_sort_order_idx" ON "budget_category"("kind", "sort_order");

-- CreateIndex
-- Hand-edited: NULLS NOT DISTINCT, so a budget has one every-month plan (month null) per category. Prisma's generated
-- index would treat every null as distinct and allow two.
CREATE UNIQUE INDEX "budget_plan_budget_id_category_id_month_key" ON "budget_plan"("budget_id", "category_id", "month") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "budget_entry_paid_by_member_id_date_idx" ON "budget_entry"("paid_by_member_id", "date");

-- CreateIndex
CREATE INDEX "budget_share_member_id_idx" ON "budget_share"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_share_entry_id_member_id_key" ON "budget_share"("entry_id", "member_id");

-- CreateIndex
CREATE INDEX "budget_settlement_from_member_id_to_member_id_idx" ON "budget_settlement"("from_member_id", "to_member_id");

-- CreateIndex
CREATE INDEX "budget_repeat_member_id_idx" ON "budget_repeat"("member_id");

-- AddForeignKey
ALTER TABLE "budget" ADD CONSTRAINT "budget_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_viewer" ADD CONSTRAINT "budget_viewer_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_viewer" ADD CONSTRAINT "budget_viewer_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_plan" ADD CONSTRAINT "budget_plan_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_plan" ADD CONSTRAINT "budget_plan_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "budget_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_entry" ADD CONSTRAINT "budget_entry_paid_by_member_id_fkey" FOREIGN KEY ("paid_by_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_entry" ADD CONSTRAINT "budget_entry_repeat_id_fkey" FOREIGN KEY ("repeat_id") REFERENCES "budget_repeat"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_share" ADD CONSTRAINT "budget_share_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "budget_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_share" ADD CONSTRAINT "budget_share_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_share" ADD CONSTRAINT "budget_share_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "budget_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_share" ADD CONSTRAINT "budget_share_added_by_member_id_fkey" FOREIGN KEY ("added_by_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_settlement" ADD CONSTRAINT "budget_settlement_from_member_id_fkey" FOREIGN KEY ("from_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_settlement" ADD CONSTRAINT "budget_settlement_to_member_id_fkey" FOREIGN KEY ("to_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_repeat" ADD CONSTRAINT "budget_repeat_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-edited: what the schema's comments promise. A month's plan is keyed by the month's first day, and plans are
-- zero or more; a transaction moves some money, a refund being negative; a repayment goes from one adult to another,
-- above zero; a repeat's day is one a month can have.
ALTER TABLE "budget_plan" ADD CONSTRAINT "budget_plan_month_check" CHECK ("month" IS NULL OR EXTRACT(DAY FROM "month") = 1);
ALTER TABLE "budget_plan" ADD CONSTRAINT "budget_plan_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "budget_entry" ADD CONSTRAINT "budget_entry_amount_check" CHECK ("amount" <> 0);
ALTER TABLE "budget_settlement" ADD CONSTRAINT "budget_settlement_amount_check" CHECK ("amount" > 0);
ALTER TABLE "budget_settlement" ADD CONSTRAINT "budget_settlement_members_check" CHECK ("from_member_id" <> "to_member_id");
ALTER TABLE "budget_repeat" ADD CONSTRAINT "budget_repeat_day_check" CHECK ("day_of_month" BETWEEN 1 AND 31);
