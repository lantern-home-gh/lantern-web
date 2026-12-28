-- Migration: Template weeks (MEAL-8): meal_template

-- CreateTable
CREATE TABLE "meal_template" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "entries" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meal_template_pkey" PRIMARY KEY ("id")
);
