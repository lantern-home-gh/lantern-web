-- Migration: Each display's screen size in device pixels, as it reports it when it loads: device.screen_width and screen_height.

-- AlterTable
ALTER TABLE "device" ADD COLUMN     "screen_height" INTEGER,
ADD COLUMN     "screen_width" INTEGER;

-- Both or neither, each within the bounds the API accepts (deviceScreenSchema in @app/shared: 1 to 16384).
ALTER TABLE "device" ADD CONSTRAINT "device_screen_check"
  CHECK (
    ("screen_width" IS NULL AND "screen_height" IS NULL)
    OR ("screen_width" BETWEEN 1 AND 16384 AND "screen_height" BETWEEN 1 AND 16384)
  );
