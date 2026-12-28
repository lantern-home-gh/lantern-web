-- Migration: Each member's own arrangement of Home's cards

-- CreateTable
CREATE TABLE "member_dashboard" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "cards" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "member_dashboard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "member_dashboard_member_id_key" ON "member_dashboard"("member_id");

-- AddForeignKey
ALTER TABLE "member_dashboard" ADD CONSTRAINT "member_dashboard_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
