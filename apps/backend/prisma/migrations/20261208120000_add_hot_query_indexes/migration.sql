-- Add indexes for hot polling, join, and retention cleanup queries
CREATE INDEX IF NOT EXISTS "room_access_expire_at_idx" ON "room_access"("expire_at");
CREATE INDEX IF NOT EXISTS "pr_messages_guild_id_message_id_idx" ON "pr_messages"("guild_id", "message_id");
CREATE INDEX IF NOT EXISTS "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");
CREATE INDEX IF NOT EXISTS "xp_progress_last_attempt_at_idx" ON "xp_progress"("last_attempt_at");
CREATE INDEX IF NOT EXISTS "webhook_deliveries_guild_id_status_idx" ON "webhook_deliveries"("guild_id", "status");
CREATE INDEX IF NOT EXISTS "webhook_deliveries_status_completed_at_idx" ON "webhook_deliveries"("status", "completed_at");
CREATE INDEX IF NOT EXISTS "webhook_deliveries_status_created_at_idx" ON "webhook_deliveries"("status", "created_at");
