import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import type { NewsListResponse, NewsPostDto, NewsTemplateDto, NewsTemplatesResponse, SendNewsResponse, SuccessResponse } from '@notstack/shared';
import { Audit, AuditCtx } from '../common/decorators/audit.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuditContext } from '../common/interfaces/app-request.interface';
import { requireId } from '../common/utils/parse.util';
import type { User } from '../generated/prisma/client';
import { GuildId } from '../guilds/decorators/guild-id.decorator';
import { GuildRoute } from '../guilds/decorators/guild-route.decorator';
import {
    DeleteNewsPostDto,
    NewsListQueryDto,
    SaveNewsPostDto,
    SaveNewsTemplateDto,
    SendNewsDto,
    UpdateNewsPostDto,
} from './dto/send-news.dto';
import { NewsService } from './news.service';

const postIdOf = (value: string) => requireId(value, 'ไม่พบประกาศข่าวนี้');
const templateIdOf = (value: string) => requireId(value, 'ไม่พบเทมเพลตนี้');
const actorNameOf = (user: User | undefined) => user?.displayName || user?.discordUsername || user?.username || 'Dashboard';

// ==========================================
// 📰 NEWS API — /api/guilds/:guildId/news/* (GET & POST เท่านั้น)
// GET  /                    รายการประกาศ (ประวัติ + รอส่ง + ฉบับร่าง) + สถิติ
// POST /                    ส่งประกาศเข้า Discord ทันที (พร้อมเก็บประวัติ)
// POST /drafts              บันทึกฉบับร่าง หรือ ตั้งเวลาส่งล่วงหน้า
// GET  /templates           รายการเทมเพลตประกาศ
// POST /templates           สร้าง / แก้ไขเทมเพลตประกาศ
// POST /templates/:id/delete ลบเทมเพลตประกาศ
// POST /:id                 แก้ไขประกาศ (ถ้าส่งแล้วจะแก้ข้อความจริงบน Discord ด้วย)
// POST /:id/send            ส่งฉบับร่าง / กำหนดการ / รายการที่ล้มเหลว ทันที
// POST /:id/delete          ลบประกาศ (เลือกให้ลบข้อความบน Discord ด้วยได้)
// ==========================================
@GuildRoute()
@Controller('guilds/:guildId/news')
export class NewsController {
    constructor(private readonly news: NewsService) {}

    @Get()
    list(@GuildId() guildId: string, @Query() query: NewsListQueryDto): Promise<NewsListResponse> {
        return this.news.list(guildId, query);
    }

    @Audit('news.send')
    @Post()
    @HttpCode(HttpStatus.OK)
    async send(
        @GuildId() guildId: string,
        @Body() body: SendNewsDto,
        @CurrentUser() user: User | undefined,
        @AuditCtx() audit: AuditContext,
    ): Promise<SendNewsResponse> {
        const { post, warning } = await this.news.send(guildId, body, actorNameOf(user));
        audit.targetId = post.id;
        return { success: true, message: 'ส่งข่าวสารสำเร็จ', post, warning };
    }

    @Audit('news.draft_create')
    @Post('drafts')
    @HttpCode(HttpStatus.OK)
    async createDraftOrSchedule(
        @GuildId() guildId: string,
        @Body() body: SaveNewsPostDto,
        @CurrentUser() user: User | undefined,
        @AuditCtx() audit: AuditContext,
    ): Promise<NewsPostDto> {
        const post = await this.news.createDraftOrSchedule(guildId, body, actorNameOf(user));
        audit.targetId = post.id;
        return post;
    }

    @Get('templates')
    listTemplates(@GuildId() guildId: string): Promise<NewsTemplatesResponse> {
        return this.news.listTemplates(guildId);
    }

    @Audit('news.template_save')
    @Post('templates')
    @HttpCode(HttpStatus.OK)
    async saveTemplate(
        @GuildId() guildId: string,
        @Body() body: SaveNewsTemplateDto,
        @AuditCtx() audit: AuditContext,
    ): Promise<NewsTemplateDto> {
        const template = await this.news.saveTemplate(guildId, body);
        audit.targetId = template.id;
        return template;
    }

    @Audit('news.template_delete')
    @Post('templates/:id/delete')
    @HttpCode(HttpStatus.OK)
    async removeTemplate(@GuildId() guildId: string, @Param('id') id: string, @AuditCtx() audit: AuditContext): Promise<SuccessResponse> {
        const numericId = templateIdOf(id);
        audit.targetId = numericId;
        await this.news.removeTemplate(guildId, numericId);
        return { success: true };
    }

    @Audit('news.update')
    @Post(':id')
    @HttpCode(HttpStatus.OK)
    async update(
        @GuildId() guildId: string,
        @Param('id') id: string,
        @Body() body: UpdateNewsPostDto,
        @AuditCtx() audit: AuditContext,
    ): Promise<NewsPostDto> {
        const numericId = postIdOf(id);
        audit.targetId = numericId;
        return this.news.updatePost(guildId, numericId, body);
    }

    @Audit('news.send')
    @Post(':id/send')
    @HttpCode(HttpStatus.OK)
    async sendExisting(@GuildId() guildId: string, @Param('id') id: string, @AuditCtx() audit: AuditContext): Promise<SendNewsResponse> {
        const numericId = postIdOf(id);
        audit.targetId = numericId;
        const { post, warning } = await this.news.sendExisting(guildId, numericId);
        return { success: true, message: 'ส่งข่าวสารสำเร็จ', post, warning };
    }

    @Audit('news.delete')
    @Post(':id/delete')
    @HttpCode(HttpStatus.OK)
    async remove(
        @GuildId() guildId: string,
        @Param('id') id: string,
        @Body() body: DeleteNewsPostDto,
        @AuditCtx() audit: AuditContext,
    ): Promise<SuccessResponse & { discordDeleted: boolean }> {
        const numericId = postIdOf(id);
        audit.targetId = numericId;
        const { discordDeleted } = await this.news.removePost(guildId, numericId, Boolean(body?.deleteDiscordMessage));
        return { success: true, discordDeleted };
    }
}
