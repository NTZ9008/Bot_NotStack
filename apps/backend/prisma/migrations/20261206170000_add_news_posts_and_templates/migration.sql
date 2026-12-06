CREATE TABLE IF NOT EXISTS "news_posts" (
    "id" SERIAL NOT NULL,
    "guild_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "type" TEXT NOT NULL DEFAULT 'general',
    "channel_id" TEXT NOT NULL,
    "message_id" TEXT,
    "mention_type" TEXT NOT NULL DEFAULT 'none',
    "mention_role_id" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#3b82f6',
    "footer" TEXT NOT NULL DEFAULT '',
    "author_name" TEXT NOT NULL DEFAULT '',
    "image_url" TEXT NOT NULL DEFAULT '',
    "thumbnail_url" TEXT NOT NULL DEFAULT '',
    "pin_message" BOOLEAN NOT NULL DEFAULT false,
    "crosspost" BOOLEAN NOT NULL DEFAULT false,
    "scheduled_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_posts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "news_posts_guild_id_status_created_at_idx" ON "news_posts"("guild_id", "status", "created_at");

CREATE INDEX IF NOT EXISTS "news_posts_status_scheduled_at_idx" ON "news_posts"("status", "scheduled_at");

CREATE TABLE IF NOT EXISTS "news_templates" (
    "id" SERIAL NOT NULL,
    "guild_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'general',
    "channel_id" TEXT NOT NULL DEFAULT '',
    "mention_type" TEXT NOT NULL DEFAULT 'none',
    "mention_role_id" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '#3b82f6',
    "footer" TEXT NOT NULL DEFAULT '',
    "author_name" TEXT NOT NULL DEFAULT '',
    "image_url" TEXT NOT NULL DEFAULT '',
    "thumbnail_url" TEXT NOT NULL DEFAULT '',
    "pin_message" BOOLEAN NOT NULL DEFAULT false,
    "crosspost" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_templates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "news_templates_guild_id_idx" ON "news_templates"("guild_id");
