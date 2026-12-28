-- Migration: A password the operator's CLI generated: changed at the next sign-in, expired after a day.

-- CreateTable
CREATE TABLE "temporary_password" (
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "temporary_password_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "temporary_password" ADD CONSTRAINT "temporary_password_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
