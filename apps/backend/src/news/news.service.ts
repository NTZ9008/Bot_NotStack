import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
    NEWS_LIMITS,
    normalizeNewsMentionType,
    normalizeNewsStatus,
    normalizeNewsType,
    parseBangkokDateTimeInput,
    type NewsData,
    type NewsListQuery,
    type NewsListResponse,
    type NewsMentionType,
    type NewsPostDto,
    type NewsTemplateDto,
    type NewsTemplatesResponse,
    type SaveNewsPostData,
    type SaveNewsTemplateData,
    type UpdateNewsPostData,
} from '@notstack/shared';
import { ChannelType, type Message, type SendableChannels } from 'discord.js';
import { BotConfigService } from '../bot-config/bot-config.service';
import { ApiException, badRequest, notFound } from '../common/exceptions/api.exception';
import { DiscordService } from '../discord/discord.service';
import type { NewsPost, NewsTemplate, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { buildNewsDiscordPayload, resolveNewsColor } from './utils/news-message';

// ==========================================
// 📰 NEWS SERVICE — ส่งประกาศ, ฉบับร่าง, ตั้งเวลาส่ง, แก้ไขบน Discord และเทมเพลต
// ==========================================
@Injectable()
export class NewsService {
    private readonly logger = new Logger('News');

    constructor(
        private readonly discord: DiscordService,
        private readonly config: BotConfigService,
        private readonly prisma: PrismaService,
    ) {}

    private toPostDto(row: NewsPost): NewsPostDto {
        return {
            id: row.id,
            guildId: row.guildId,
            status: normalizeNewsStatus(row.status),
            type: normalizeNewsType(row.type),
            channelId: row.channelId,
            messageId: row.messageId,
            mentionType: normalizeNewsMentionType(row.mentionType),
            mentionRoleId: row.mentionRoleId,
            title: row.title,
            content: row.content,
            color: row.color,
            footer: row.footer,
            authorName: row.authorName,
            imageUrl: row.imageUrl,
            thumbnailUrl: row.thumbnailUrl,
            pinMessage: row.pinMessage,
            crosspost: row.crosspost,
            scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
            sentAt: row.sentAt ? row.sentAt.toISOString() : null,
            lastError: row.lastError,
            createdBy: row.createdBy,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
        };
    }

    private toTemplateDto(row: NewsTemplate): NewsTemplateDto {
        return {
            id: row.id,
            guildId: row.guildId,
            name: row.name,
            type: normalizeNewsType(row.type),
            channelId: row.channelId,
            mentionType: normalizeNewsMentionType(row.mentionType),
            mentionRoleId: row.mentionRoleId,
            title: row.title,
            content: row.content,
            color: row.color,
            footer: row.footer,
            authorName: row.authorName,
            imageUrl: row.imageUrl,
            thumbnailUrl: row.thumbnailUrl,
            pinMessage: row.pinMessage,
            crosspost: row.crosspost,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
        };
    }

    private async resolveChannelId(guildId: string, requestedChannelId?: string | null): Promise<string> {
        const explicit = requestedChannelId?.trim();
        if (explicit) return explicit;
        const configured = (await this.config.get(guildId, 'NEWS_CHANNEL_ID'))?.trim();
        if (!configured) {
            throw badRequest('กรุณาเลือกห้องปลายทาง หรือตั้งค่าห้องประกาศข่าวสารเริ่มต้นในหน้า Configuration');
        }
        return configured;
    }

    private async assertValidChannel(guildId: string, channelId: string): Promise<void> {
        if (!this.discord.ready) return;
        const channel = await this.discord.fetchGuildChannel(guildId, channelId);
        if (!channel?.isSendable()) {
            throw badRequest('ไม่พบห้องปลายทางในเซิร์ฟเวอร์นี้ หรือบอทไม่สามารถส่งข้อความในห้องนี้ได้');
        }
    }

    private async requirePost(guildId: string, id: number): Promise<NewsPost> {
        const row = await this.prisma.newsPost.findFirst({ where: { id, guildId } });
        if (!row) throw notFound('ไม่พบประกาศข่าวนี้');
        return row;
    }

    private parseFutureSchedule(raw: string | null | undefined): Date {
        if (!raw) throw badRequest('กรุณาระบุวันและเวลาที่ต้องการส่ง');
        const parsed = parseBangkokDateTimeInput(raw);
        if (!parsed) throw badRequest('รูปแบบวันและเวลาไม่ถูกต้อง');
        if (parsed.getTime() <= Date.now()) {
            throw badRequest('วันและเวลาที่ตั้งส่งต้องอยู่ในอนาคต');
        }
        return parsed;
    }

    private normalizeMention(mentionType: NewsMentionType, mentionRoleId?: string | null): { mentionType: NewsMentionType; mentionRoleId: string | null } {
        if (mentionType === 'role') {
            if (!mentionRoleId) throw badRequest('กรุณาเลือกยศที่ต้องการแท็ก');
            return { mentionType: 'role', mentionRoleId };
        }
        return { mentionType, mentionRoleId: null };
    }

    private async deliverToDiscord(
        guildId: string,
        channelId: string,
        post: {
            type: string;
            mentionType: string;
            mentionRoleId: string | null;
            title: string;
            content: string;
            color: string;
            footer: string;
            authorName: string;
            imageUrl: string;
            thumbnailUrl: string;
            pinMessage: boolean;
            crosspost: boolean;
        },
        sentAt: Date,
    ): Promise<{ messageId: string; warning: string | null }> {
        this.discord.requireReady();
        const channel = await this.discord.fetchGuildChannel(guildId, channelId);
        if (!channel || !channel.isSendable()) {
            throw new ApiException(HttpStatus.NOT_FOUND, 'หาห้องดิสคอร์ดปลายทางไม่พบ หรือบอทไม่สามารถส่งข้อความในห้องนี้ได้');
        }

        const payload = buildNewsDiscordPayload({ ...post, timestamp: sentAt });
        let sent: Message;
        try {
            sent = await (channel as SendableChannels).send(payload);
        } catch (err) {
            this.logger.error(`Error sending news (${guildId}/${channelId}): ${(err as Error).message}`);
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, (err as Error).message);
        }

        const warnings: string[] = [];
        if (post.pinMessage) {
            try {
                if (typeof sent.pin === 'function') await sent.pin();
            } catch {
                warnings.push('ไม่สามารถปักหมุดข้อความได้ (บอทอาจไม่มีสิทธิ์ Manage Messages)');
            }
        }
        if (post.crosspost) {
            if (channel.type === ChannelType.GuildAnnouncement && typeof sent.crosspost === 'function') {
                try {
                    await sent.crosspost();
                } catch {
                    warnings.push('ไม่สามารถกด Publish ข้ามเซิร์ฟเวอร์ได้ (ตรวจสิทธิ์บอทหรือขีดจำกัดของ Discord)');
                }
            } else {
                warnings.push('ห้องที่เลือกไม่ใช่ห้อง Announcement จึงข้ามการ Publish ข้ามเซิร์ฟเวอร์');
            }
        }

        return { messageId: sent.id, warning: warnings.length > 0 ? warnings.join(' · ') : null };
    }

    async list(guildId: string, query: NewsListQuery): Promise<NewsListResponse> {
        const page = Math.max(1, Number(query.page) || 1);
        const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || NEWS_LIMITS.pageSize));
        const status = query.status ?? 'ALL';
        const q = typeof query.q === 'string' ? query.q.trim() : '';

        const where: Prisma.NewsPostWhereInput = { guildId };
        if (status !== 'ALL') {
            where.status = status;
        }
        if (q) {
            where.OR = [
                { title: { contains: q, mode: 'insensitive' } },
                { content: { contains: q, mode: 'insensitive' } },
                { createdBy: { contains: q, mode: 'insensitive' } },
            ];
        }

        const [rows, total, sent, scheduled, draft, failed, defaultChannelId] = await Promise.all([
            this.prisma.newsPost.findMany({
                where,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            this.prisma.newsPost.count({ where }),
            this.prisma.newsPost.count({ where: { guildId, status: 'SENT' } }),
            this.prisma.newsPost.count({ where: { guildId, status: 'SCHEDULED' } }),
            this.prisma.newsPost.count({ where: { guildId, status: 'DRAFT' } }),
            this.prisma.newsPost.count({ where: { guildId, status: 'FAILED' } }),
            this.config.get(guildId, 'NEWS_CHANNEL_ID'),
        ]);

        return {
            items: rows.map((row) => this.toPostDto(row)),
            total,
            page,
            pageSize,
            defaultChannelId: defaultChannelId ?? '',
            summary: { sent, scheduled, draft, failed },
        };
    }

    async send(guildId: string, body: NewsData, actorName = ''): Promise<{ post: NewsPostDto; warning: string | null }> {
        const channelId = await this.resolveChannelId(guildId, body.channelId);
        const type = normalizeNewsType(body.type);
        const { mentionType, mentionRoleId } = this.normalizeMention(normalizeNewsMentionType(body.mentionType), body.mentionRoleId);
        const color = resolveNewsColor(type, body.color);
        const sentAt = new Date();

        const normalized = {
            type,
            channelId,
            mentionType,
            mentionRoleId,
            title: body.title.trim(),
            content: body.content.trim(),
            color,
            footer: body.footer?.trim() ?? '',
            authorName: body.authorName?.trim() ?? '',
            imageUrl: body.imageUrl?.trim() ?? '',
            thumbnailUrl: body.thumbnailUrl?.trim() ?? '',
            pinMessage: Boolean(body.pinMessage),
            crosspost: Boolean(body.crosspost),
        };

        const { messageId, warning } = await this.deliverToDiscord(guildId, channelId, normalized, sentAt);

        const created = await this.prisma.newsPost.create({
            data: {
                guildId,
                status: 'SENT',
                ...normalized,
                messageId,
                sentAt,
                lastError: null,
                createdBy: actorName,
            },
        });

        return { post: this.toPostDto(created), warning };
    }

    async createDraftOrSchedule(guildId: string, body: SaveNewsPostData, actorName = ''): Promise<NewsPostDto> {
        const status = body.status === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT';
        const channelId = status === 'SCHEDULED' ? await this.resolveChannelId(guildId, body.channelId) : (body.channelId?.trim() || (await this.config.get(guildId, 'NEWS_CHANNEL_ID')) || '');

        if (channelId) {
            await this.assertValidChannel(guildId, channelId);
        }

        let scheduledAt: Date | null = null;
        if (status === 'SCHEDULED') {
            const scheduledCount = await this.prisma.newsPost.count({ where: { guildId, status: 'SCHEDULED' } });
            if (scheduledCount >= NEWS_LIMITS.maxScheduledPerGuild) {
                throw badRequest(`ตั้งเวลาประกาศล่วงหน้าได้สูงสุด ${NEWS_LIMITS.maxScheduledPerGuild} รายการต่อเซิร์ฟเวอร์`);
            }
            scheduledAt = this.parseFutureSchedule(body.scheduledAt);
        }

        const type = normalizeNewsType(body.type);
        const { mentionType, mentionRoleId } = this.normalizeMention(normalizeNewsMentionType(body.mentionType), body.mentionRoleId);
        const color = resolveNewsColor(type, body.color);

        const created = await this.prisma.newsPost.create({
            data: {
                guildId,
                status,
                type,
                channelId,
                mentionType,
                mentionRoleId,
                title: body.title.trim(),
                content: body.content.trim(),
                color,
                footer: body.footer?.trim() ?? '',
                authorName: body.authorName?.trim() ?? '',
                imageUrl: body.imageUrl?.trim() ?? '',
                thumbnailUrl: body.thumbnailUrl?.trim() ?? '',
                pinMessage: Boolean(body.pinMessage),
                crosspost: Boolean(body.crosspost),
                scheduledAt,
                createdBy: actorName,
            },
        });

        return this.toPostDto(created);
    }

    async updatePost(guildId: string, id: number, body: UpdateNewsPostData): Promise<NewsPostDto> {
        const current = await this.requirePost(guildId, id);
        const nextType = body.type !== undefined ? normalizeNewsType(body.type) : normalizeNewsType(current.type);
        const nextMentionType = body.mentionType !== undefined ? normalizeNewsMentionType(body.mentionType) : normalizeNewsMentionType(current.mentionType);
        const rawMentionRoleId = body.mentionRoleId !== undefined ? body.mentionRoleId : current.mentionRoleId;
        const { mentionType, mentionRoleId } = this.normalizeMention(nextMentionType, rawMentionRoleId);

        const nextTitle = body.title !== undefined ? body.title.trim() : current.title;
        const nextContent = body.content !== undefined ? body.content.trim() : current.content;
        const nextColor = body.color !== undefined ? resolveNewsColor(nextType, body.color) : current.color;
        const nextFooter = body.footer !== undefined ? body.footer.trim() : current.footer;
        const nextAuthorName = body.authorName !== undefined ? body.authorName.trim() : current.authorName;
        const nextImageUrl = body.imageUrl !== undefined ? body.imageUrl.trim() : current.imageUrl;
        const nextThumbnailUrl = body.thumbnailUrl !== undefined ? body.thumbnailUrl.trim() : current.thumbnailUrl;

        // กรณีประกาศถูกส่งไปแล้ว → แก้ไขข้อความเดิมบน Discord โดยตรง
        if (current.status === 'SENT') {
            if (!current.messageId) {
                throw badRequest('ไม่พบรหัสข้อความ Discord ของประกาศนี้ จึงไม่สามารถแก้ไขบน Discord ได้');
            }
            this.discord.requireReady();
            const channel = await this.discord.fetchGuildChannel(guildId, current.channelId);
            if (!channel || !('messages' in channel)) {
                throw notFound('ไม่พบห้อง Discord ที่ส่งประกาศนี้แล้ว');
            }
            const existingMsg = await channel.messages.fetch(current.messageId).catch(() => null);
            if (!existingMsg) {
                throw notFound('ไม่พบข้อความประกาศนี้ใน Discord แล้ว (อาจถูกลบไปแล้ว)');
            }
            if (!existingMsg.editable) {
                throw badRequest('บอทไม่สามารถแก้ไขข้อความนี้ได้');
            }

            const payload = buildNewsDiscordPayload({
                type: nextType,
                mentionType,
                mentionRoleId,
                title: nextTitle,
                content: nextContent,
                color: nextColor,
                footer: nextFooter,
                authorName: nextAuthorName,
                imageUrl: nextImageUrl,
                thumbnailUrl: nextThumbnailUrl,
                timestamp: current.sentAt ?? current.createdAt,
            });

            try {
                await existingMsg.edit(payload);
            } catch (err) {
                this.logger.error(`Error editing news message (${guildId}/${current.id}): ${(err as Error).message}`);
                throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, 'แก้ไขข้อความบน Discord ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์บอท');
            }

            const updated = await this.prisma.newsPost.update({
                where: { id: current.id },
                data: {
                    type: nextType,
                    mentionType,
                    mentionRoleId,
                    title: nextTitle,
                    content: nextContent,
                    color: nextColor,
                    footer: nextFooter,
                    authorName: nextAuthorName,
                    imageUrl: nextImageUrl,
                    thumbnailUrl: nextThumbnailUrl,
                },
            });
            return this.toPostDto(updated);
        }

        // กรณี DRAFT / SCHEDULED / FAILED
        const nextStatus = body.status ?? (current.status === 'FAILED' ? 'DRAFT' : current.status);
        let nextChannelId = body.channelId !== undefined ? body.channelId.trim() : current.channelId;
        if (nextStatus === 'SCHEDULED' && !nextChannelId) {
            nextChannelId = await this.resolveChannelId(guildId, null);
        }
        if (nextChannelId && nextChannelId !== current.channelId) {
            await this.assertValidChannel(guildId, nextChannelId);
        }

        let nextScheduledAt = current.scheduledAt;
        if (nextStatus === 'SCHEDULED') {
            if (current.status !== 'SCHEDULED') {
                const scheduledCount = await this.prisma.newsPost.count({ where: { guildId, status: 'SCHEDULED' } });
                if (scheduledCount >= NEWS_LIMITS.maxScheduledPerGuild) {
                    throw badRequest(`ตั้งเวลาประกาศล่วงหน้าได้สูงสุด ${NEWS_LIMITS.maxScheduledPerGuild} รายการต่อเซิร์ฟเวอร์`);
                }
            }
            if (body.scheduledAt !== undefined) {
                nextScheduledAt = this.parseFutureSchedule(body.scheduledAt);
            } else if (!nextScheduledAt || nextScheduledAt.getTime() <= Date.now()) {
                throw badRequest('วันและเวลาที่ตั้งส่งต้องอยู่ในอนาคต กรุณาเลือกเวลาใหม่');
            }
        } else {
            nextScheduledAt = null;
        }

        const updated = await this.prisma.newsPost.update({
            where: { id: current.id },
            data: {
                status: nextStatus,
                type: nextType,
                channelId: nextChannelId,
                mentionType,
                mentionRoleId,
                title: nextTitle,
                content: nextContent,
                color: nextColor,
                footer: nextFooter,
                authorName: nextAuthorName,
                imageUrl: nextImageUrl,
                thumbnailUrl: nextThumbnailUrl,
                pinMessage: body.pinMessage !== undefined ? body.pinMessage : current.pinMessage,
                crosspost: body.crosspost !== undefined ? body.crosspost : current.crosspost,
                scheduledAt: nextScheduledAt,
                lastError: null,
            },
        });
        return this.toPostDto(updated);
    }

    async sendExisting(guildId: string, id: number): Promise<{ post: NewsPostDto; warning: string | null }> {
        const current = await this.requirePost(guildId, id);
        if (current.status === 'SENT') {
            throw badRequest('ประกาศนี้ถูกส่งเข้า Discord ไปแล้ว');
        }
        if (current.status === 'SENDING') {
            throw badRequest('ประกาศนี้กำลังถูกส่งอยู่ กรุณารอสักครู่');
        }

        // จองรายการแบบ atomic เพื่อกันชนกับ ScheduledNewsTask
        const claimed = await this.prisma.newsPost.updateMany({
            where: { id: current.id, status: current.status },
            data: { status: 'SENDING' },
        });
        if (claimed.count === 0) {
            throw badRequest('ประกาศนี้กำลังถูกส่งหรือถูกส่งไปแล้ว');
        }

        try {
            const channelId = await this.resolveChannelId(guildId, current.channelId);
            const sentAt = new Date();
            const { messageId, warning } = await this.deliverToDiscord(guildId, channelId, current, sentAt);

            const updated = await this.prisma.newsPost.update({
                where: { id: current.id },
                data: {
                    status: 'SENT',
                    channelId,
                    messageId,
                    sentAt,
                    scheduledAt: null,
                    lastError: null,
                },
            });

            return { post: this.toPostDto(updated), warning };
        } catch (err) {
            await this.prisma.newsPost
                .update({
                    where: { id: current.id },
                    data: {
                        status: current.status === 'DRAFT' ? 'DRAFT' : 'FAILED',
                        lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
                    },
                })
                .catch(() => undefined);
            throw err;
        }
    }

    async removePost(guildId: string, id: number, deleteDiscordMessage = false): Promise<{ discordDeleted: boolean }> {
        const current = await this.requirePost(guildId, id);
        let discordDeleted = false;

        if (deleteDiscordMessage && current.status === 'SENT' && current.messageId && current.channelId && this.discord.ready) {
            try {
                const channel = await this.discord.fetchGuildChannel(guildId, current.channelId);
                if (channel && 'messages' in channel) {
                    const msg = await channel.messages.fetch(current.messageId).catch(() => null);
                    if (msg && typeof msg.delete === 'function') {
                        await msg.delete();
                        discordDeleted = true;
                    }
                }
            } catch (err) {
                this.logger.warn(`ลบข้อความประกาศบน Discord (${guildId}/${current.id}) ไม่สำเร็จ: ${(err as Error).message}`);
            }
        }

        await this.prisma.newsPost.delete({ where: { id: current.id } });
        return { discordDeleted };
    }

    async executeScheduledPost(post: NewsPost, now: Date = new Date()): Promise<boolean> {
        // จองรายการแบบ atomic เพื่อกันการส่งซ้ำหาก worker วิ่งชนกัน
        const claimed = await this.prisma.newsPost.updateMany({
            where: { id: post.id, status: 'SCHEDULED' },
            data: { status: 'SENDING' },
        });
        if (claimed.count === 0) return false;

        try {
            const channelId = await this.resolveChannelId(post.guildId, post.channelId);
            const { messageId } = await this.deliverToDiscord(post.guildId, channelId, post, now);
            await this.prisma.newsPost.update({
                where: { id: post.id },
                data: {
                    status: 'SENT',
                    channelId,
                    messageId,
                    sentAt: now,
                    lastError: null,
                },
            });
            return true;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            this.logger.warn(`ส่งประกาศตามเวลา #${post.id} (${post.guildId}) ไม่สำเร็จ: ${message}`);
            await this.prisma.newsPost.update({
                where: { id: post.id },
                data: {
                    status: 'FAILED',
                    lastError: message.slice(0, 500),
                },
            });
            return false;
        }
    }

    // ---------- เทมเพลตประกาศ ----------
    async listTemplates(guildId: string): Promise<NewsTemplatesResponse> {
        const rows = await this.prisma.newsTemplate.findMany({
            where: { guildId },
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        });
        return { templates: rows.map((row) => this.toTemplateDto(row)) };
    }

    async saveTemplate(guildId: string, body: SaveNewsTemplateData): Promise<NewsTemplateDto> {
        const type = normalizeNewsType(body.type);
        const { mentionType, mentionRoleId } = this.normalizeMention(normalizeNewsMentionType(body.mentionType), body.mentionRoleId);
        const color = resolveNewsColor(type, body.color);

        const data = {
            name: body.name.trim(),
            type,
            channelId: body.channelId?.trim() ?? '',
            mentionType,
            mentionRoleId,
            title: body.title?.trim() ?? '',
            content: body.content?.trim() ?? '',
            color,
            footer: body.footer?.trim() ?? '',
            authorName: body.authorName?.trim() ?? '',
            imageUrl: body.imageUrl?.trim() ?? '',
            thumbnailUrl: body.thumbnailUrl?.trim() ?? '',
            pinMessage: Boolean(body.pinMessage),
            crosspost: Boolean(body.crosspost),
        };

        if (body.id) {
            const existing = await this.prisma.newsTemplate.findFirst({ where: { id: body.id, guildId } });
            if (!existing) throw notFound('ไม่พบเทมเพลตนี้');
            const updated = await this.prisma.newsTemplate.update({ where: { id: existing.id }, data });
            return this.toTemplateDto(updated);
        }

        const count = await this.prisma.newsTemplate.count({ where: { guildId } });
        if (count >= NEWS_LIMITS.maxTemplatesPerGuild) {
            throw badRequest(`บันทึกเทมเพลตได้สูงสุด ${NEWS_LIMITS.maxTemplatesPerGuild} รายการต่อเซิร์ฟเวอร์`);
        }

        const created = await this.prisma.newsTemplate.create({ data: { guildId, ...data } });
        return this.toTemplateDto(created);
    }

    async removeTemplate(guildId: string, id: number): Promise<void> {
        const existing = await this.prisma.newsTemplate.findFirst({ where: { id, guildId } });
        if (!existing) throw notFound('ไม่พบเทมเพลตนี้');
        await this.prisma.newsTemplate.delete({ where: { id: existing.id } });
    }
}
