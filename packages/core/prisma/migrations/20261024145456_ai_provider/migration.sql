-- Migration: The household's AI provider (AI-1): Anthropic or an OpenAI-compatible server, its key encrypted; no row means None.

-- CreateEnum
CREATE TYPE "ai_provider_kind" AS ENUM ('openai', 'anthropic');

-- CreateTable
CREATE TABLE "ai_provider" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "kind" "ai_provider_kind" NOT NULL,
    "endpoint" VARCHAR(2048),
    "model" VARCHAR(200) NOT NULL,
    "api_key_encrypted" TEXT,
    "vision" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_provider_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_provider_singleton_key" ON "ai_provider"("singleton");
