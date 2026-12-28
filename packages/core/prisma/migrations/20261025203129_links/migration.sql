-- Migration: Linked households (LNK-2): links to other households, the invitations that make them, and nonces tied to their links.

-- CreateTable
CREATE TABLE "link_invitation" (
    "id" UUID NOT NULL,
    "secret_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_by_member_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "link" (
    "id" UUID NOT NULL,
    "peer_link_id" UUID NOT NULL,
    "peer_name" VARCHAR(120) NOT NULL,
    "peer_address" VARCHAR(2048) NOT NULL,
    "peer_public_key" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "link_nonce" ADD CONSTRAINT "link_nonce_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "link"("id") ON DELETE CASCADE ON UPDATE CASCADE;
