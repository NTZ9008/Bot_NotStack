import { Body, Controller, Get, HttpCode, Post, Query, Res } from '@nestjs/common';
import { levelQuerySchema, xpHistoryQuerySchema, xpMemberMutationSchema, xpResetGuildSchema, xpSettingsUpdateSchema } from '@notstack/shared';
import type { Response } from 'express';
import { Audit } from '../common/decorators/audit.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { createZodDto } from '../common/dto/create-zod-dto';
import { withServerTiming } from '../common/utils/server-timing';
import type { User } from '../generated/prisma/client';
import { GuildId } from '../guilds/decorators/guild-id.decorator';
import { GuildAccess, GuildRoute } from '../guilds/decorators/guild-route.decorator';
import { LevelsService } from './levels.service';

class LevelQueryDto extends createZodDto(levelQuerySchema) {}
class SettingsDto extends createZodDto(xpSettingsUpdateSchema) {}
class MemberDto extends createZodDto(xpMemberMutationSchema) {}
class ResetDto extends createZodDto(xpResetGuildSchema) {}
class HistoryDto extends createZodDto(xpHistoryQuerySchema) {}

@GuildRoute()
@Controller('guilds/:guildId/levels')
export class LevelsController {
    constructor(private readonly levels: LevelsService) {}
    @Get()
    @GuildAccess('view')
    list(@GuildId() guildId: string, @Query() query: LevelQueryDto, @Res({ passthrough: true }) res?: Response) {
        return res ? withServerTiming(res, () => this.levels.list(guildId, query)) : this.levels.list(guildId, query);
    }

    @Get('settings')
    settings(@GuildId() guildId: string, @Res({ passthrough: true }) res?: Response) {
        return res ? withServerTiming(res, () => this.levels.settings(guildId)) : this.levels.settings(guildId);
    }

    @Post('settings')
    @HttpCode(200)
    @Audit('xp.settings_update')
    update(@GuildId() guildId: string, @Body() input: SettingsDto) {
        return this.levels.updateSettings(guildId, input);
    }

    @Post('members')
    @HttpCode(200)
    @Audit('xp.member_update')
    member(@GuildId() guildId: string, @Body() input: MemberDto, @CurrentUser() user: User) {
        return this.levels.mutateMember(guildId, input, user.id);
    }

    @Post('reset')
    @HttpCode(200)
    @Audit('xp.guild_reset')
    reset(@GuildId() guildId: string, @Body() input: ResetDto, @CurrentUser() user: User) {
        return this.levels.resetGuild(guildId, input.reason, user.id);
    }

    @Get('history')
    history(@GuildId() guildId: string, @Query() query: HistoryDto, @Res({ passthrough: true }) res?: Response) {
        return res ? withServerTiming(res, () => this.levels.history(guildId, query)) : this.levels.history(guildId, query);
    }
}
