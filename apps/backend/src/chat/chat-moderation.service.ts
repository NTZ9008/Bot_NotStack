import { Injectable } from '@nestjs/common';
import {
    CHAT_MODERATION_CONFIG_KEY,
    chatModerationSettingsSchema,
    defaultChatModerationSettings,
    normalizeChatModerationSettings,
    type ChatModerationSettings,
} from '@notstack/shared';
import { BotConfigService } from '../bot-config/bot-config.service';

@Injectable()
export class ChatModerationService {
    constructor(private readonly config: BotConfigService) {}

    async getSettings(guildId: string): Promise<ChatModerationSettings> {
        const raw = await this.config.get(guildId, CHAT_MODERATION_CONFIG_KEY);
        if (!raw) return defaultChatModerationSettings();
        try {
            return normalizeChatModerationSettings(JSON.parse(raw));
        } catch {
            return defaultChatModerationSettings();
        }
    }

    async saveSettings(guildId: string, input: ChatModerationSettings): Promise<ChatModerationSettings> {
        const parsed = chatModerationSettingsSchema.parse(input);
        await this.config.set(guildId, CHAT_MODERATION_CONFIG_KEY, JSON.stringify(parsed), 'Per-guild chat moderation & auto-reply settings');
        return parsed;
    }
}
