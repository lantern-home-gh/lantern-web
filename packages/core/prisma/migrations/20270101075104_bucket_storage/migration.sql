-- Migration: photo.storage gains bucket, the S3-compatible storage for uploaded photos, and photo_upload says where its file is

-- AlterEnum
ALTER TYPE "photo_storage" ADD VALUE 'bucket';

-- AlterTable
ALTER TABLE "photo_upload" ADD COLUMN     "storage" "photo_storage" NOT NULL DEFAULT 'local';

-- NOTE: no CHECK here may name 'bucket': Postgres refuses a new enum value until the transaction that added it has
-- committed, and the whole file is one. So this names what a waiting photo can't be. The CHECKs on "photo" each name only
-- the storage they're about, and leave a bucket's rows alone.
ALTER TABLE "photo_upload" ADD CONSTRAINT "photo_upload_storage_check" CHECK ("storage" NOT IN ('immich', 'linked'));
