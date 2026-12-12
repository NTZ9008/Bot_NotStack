-- AlterTable
ALTER TABLE "uptime_targets"
    ADD COLUMN "method" TEXT NOT NULL DEFAULT 'GET',
    ADD COLUMN "headers" JSONB NOT NULL DEFAULT '{}',
    ADD COLUMN "expected_status_code" INTEGER,
    ADD COLUMN "keyword" TEXT,
    ADD COLUMN "failure_threshold" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "ssl_expiry_warn_days" INTEGER,
    ADD COLUMN "ssl_expires_at" TIMESTAMPTZ(3),
    ADD COLUMN "ssl_alerted_at" TIMESTAMPTZ(3);
