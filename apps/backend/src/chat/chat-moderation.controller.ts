import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { chatModerationSettingsSchema, type ChatModerationSettings } from '@notstack/shared';
import { Audit } from '../common/decorators/audit.decorator';
import { createZodDto } from '../common/dto/create-zod-dto';
import { GuildId } from '../guilds/decorators/guild-id.decorator';
import { GuildRoute } from '../guilds/decorators/guild-route.decorator';
import { ChatModerationService } from './chat-moderation.service';

export class ChatModerationSettingsDto extends createZodDto(chatModerationSettingsSchema) {}

@GuildRoute()
@Controller('guilds/:guildId/chat-moderation')
export class ChatModerationController {
    constructor(private readonly moderation: ChatModerationService) {}

    @Get()
    get(@GuildId() guildId: string): Promise<ChatModerationSettings> {
        return this.moderation.getSettings(guildId);
    }

    @Audit('chat.moderation_update')
    @Post()
    @HttpCode(HttpStatus.OK)
    save(@GuildId() guildId: string, @Body() body: ChatModerationSettingsDto): Promise<ChatModerationSettings> {
        return this.moderation.saveSettings(guildId, body);
    }
}
