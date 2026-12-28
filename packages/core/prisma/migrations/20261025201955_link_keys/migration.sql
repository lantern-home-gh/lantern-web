-- Migration: Linked households (LNK-2): the household's signing key for links, and the nonces of signed requests, to refuse replays.

-- CreateTable
CREATE TABLE "link_key" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "public_key" VARCHAR(64) NOT NULL,
    "private_key_encrypted" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "link_nonce" (
    "link_id" UUID NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_nonce_pkey" PRIMARY KEY ("link_id","nonce")
);

-- CreateIndex
CREATE UNIQUE INDEX "link_key_singleton_key" ON "link_key"("singleton");

-- CreateIndex
CREATE INDEX "link_nonce_seen_at_idx" ON "link_nonce"("seen_at");
