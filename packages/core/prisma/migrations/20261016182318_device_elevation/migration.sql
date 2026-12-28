-- Migration: adds device_elevation, a display's active PIN elevation (DSP-4)

-- CreateTable
CREATE TABLE "device_elevation" (
    "device_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "device_elevation_pkey" PRIMARY KEY ("device_id")
);

-- AddForeignKey
ALTER TABLE "device_elevation" ADD CONSTRAINT "device_elevation_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_elevation" ADD CONSTRAINT "device_elevation_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
