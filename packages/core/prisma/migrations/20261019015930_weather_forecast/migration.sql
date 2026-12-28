-- Migration: The weather forecast cache (CAL-3): one row with Open-Meteo's forecast for the household location, and the state of its refreshes.

-- CreateTable
CREATE TABLE "weather_forecast" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "timezone" TEXT NOT NULL,
    "units" "units" NOT NULL,
    "forecast" JSONB,
    "fetched_at" TIMESTAMPTZ(3),
    "error_code" TEXT,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "weather_forecast_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "weather_forecast_singleton_key" ON "weather_forecast"("singleton");
