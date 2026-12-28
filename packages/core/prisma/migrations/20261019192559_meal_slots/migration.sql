-- Migration: The week planner's slots (MEAL-1): meal_slot, with a kind for the four defaults

-- CreateEnum
CREATE TYPE "meal_slot_kind" AS ENUM ('breakfast', 'lunch', 'dinner', 'snack', 'other');

-- CreateTable
CREATE TABLE "meal_slot" (
    "id" UUID NOT NULL,
    "kind" "meal_slot_kind" NOT NULL,
    "name" VARCHAR(40),
    "color" "member_color" NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meal_slot_pkey" PRIMARY KEY ("id")
);

-- Hand-added: a slot the household added (`other`) needs a name; the defaults show their kind's.
ALTER TABLE "meal_slot" ADD CONSTRAINT "meal_slot_name_check" CHECK ("name" IS NOT NULL OR "kind" <> 'other');
