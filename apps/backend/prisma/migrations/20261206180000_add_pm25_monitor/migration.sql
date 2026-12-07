CREATE TABLE IF NOT EXISTS "pm25_monitors" (
    "id" SERIAL NOT NULL,
    "guild_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "station_id" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'auto',
    "threshold" DOUBLE PRECISION NOT NULL DEFAULT 37.5,
    "interval_minutes" INTEGER NOT NULL DEFAULT 30,
    "channel_id" TEXT NOT NULL,
    "mention_role_id" TEXT,
    "webhook_url" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_pm25" DOUBLE PRECISION,
    "last_pm10" DOUBLE PRECISION,
    "last_aqi" INTEGER,
    "last_source" TEXT,
    "last_station_name" TEXT,
    "last_alert_state" TEXT NOT NULL DEFAULT 'NORMAL',
    "last_alert_at" TIMESTAMPTZ(3),
    "last_checked_at" TIMESTAMPTZ(3),
    "next_check_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pm25_monitors_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pm25_reading_logs" (
    "id" SERIAL NOT NULL,
    "monitor_id" INTEGER NOT NULL,
    "pm25" DOUBLE PRECISION NOT NULL,
    "pm10" DOUBLE PRECISION,
    "aqi" INTEGER,
    "source" TEXT NOT NULL,
    "station_name" TEXT,
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pm25_reading_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "pm25_user_subscriptions" (
    "id" SERIAL NOT NULL,
    "guild_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "location_name" TEXT NOT NULL,
    "station_id" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL DEFAULT 37.5,
    "last_alert_state" TEXT NOT NULL DEFAULT 'NORMAL',
    "last_alert_at" TIMESTAMPTZ(3),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pm25_user_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "pm25_monitors_guild_id_idx" ON "pm25_monitors"("guild_id");
CREATE INDEX IF NOT EXISTS "pm25_monitors_enabled_next_check_at_idx" ON "pm25_monitors"("enabled", "next_check_at");
CREATE INDEX IF NOT EXISTS "pm25_reading_logs_monitor_id_checked_at_idx" ON "pm25_reading_logs"("monitor_id", "checked_at");
CREATE INDEX IF NOT EXISTS "pm25_reading_logs_checked_at_idx" ON "pm25_reading_logs"("checked_at");
CREATE UNIQUE INDEX IF NOT EXISTS "pm25_user_subscriptions_guild_id_user_id_location_name_key" ON "pm25_user_subscriptions"("guild_id", "user_id", "location_name");
CREATE INDEX IF NOT EXISTS "pm25_user_subscriptions_enabled_guild_id_idx" ON "pm25_user_subscriptions"("enabled", "guild_id");
CREATE INDEX IF NOT EXISTS "pm25_user_subscriptions_user_id_idx" ON "pm25_user_subscriptions"("user_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'pm25_reading_logs_monitor_id_fkey'
    ) THEN
        ALTER TABLE "pm25_reading_logs"
            ADD CONSTRAINT "pm25_reading_logs_monitor_id_fkey"
            FOREIGN KEY ("monitor_id") REFERENCES "pm25_monitors"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
