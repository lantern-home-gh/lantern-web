-- Migration: the mobile app's sign-ins, one token per login and phone

-- CreateTable
CREATE TABLE "app_token" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_token_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_token_token_hash_key" ON "app_token"("token_hash");

-- CreateIndex
CREATE INDEX "app_token_user_id_idx" ON "app_token"("user_id");

-- AddForeignKey
ALTER TABLE "app_token" ADD CONSTRAINT "app_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
