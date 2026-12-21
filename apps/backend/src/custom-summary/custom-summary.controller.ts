import { Body, Controller, Get, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { buildCustomSummaryCsv, type CustomSummarySendDiscordResponse } from '@notstack/shared';
import type { Response } from 'express';
import { RenderRateLimitGuard } from '../auth/guards/rate-limit.guard';
import { Audit, AuditCtx, SkipAudit } from '../common/decorators/audit.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuditContext } from '../common/interfaces/app-request.interface';
import type { User } from '../generated/prisma/client';
import { GuildId } from '../guilds/decorators/guild-id.decorator';
import { GuildRoute } from '../guilds/decorators/guild-route.decorator';
import {
    CustomSummaryCsvRequestDto,
    CustomSummaryPdfRequestDto,
    CustomSummaryRequestDto,
    CustomSummarySendDiscordDto,
} from './dto/custom-summary.dto';
import { CustomSummaryPdfService } from './custom-summary-pdf.service';
import { CustomSummaryService } from './custom-summary.service';

function buildExportFilename(guildId: string, title: string, ext: 'pdf' | 'csv'): { ascii: string; utf8: string } {
    const stamp = new Date().toISOString().slice(0, 10);
    const ascii = `notstack-summary-${guildId}-${stamp}.${ext}`;
    const cleanedTitle = title
        .replace(/[\\/:*?"<>|]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    const utf8 = `${cleanedTitle || 'custom-summary'}-${stamp}.${ext}`;
    return { ascii, utf8 };
}

@GuildRoute()
@Controller('guilds/:guildId/custom-summary')
export class CustomSummaryController {
    constructor(
        private readonly summaryService: CustomSummaryService,
        private readonly pdfService: CustomSummaryPdfService,
    ) {}

    @Get('channels')
    @SkipAudit()
    channels(@GuildId() guildId: string) {
        return this.summaryService.listChannels(guildId);
    }

    @Post()
    @HttpCode(HttpStatus.OK)
    @SkipAudit()
    summary(@GuildId() guildId: string, @Body() body: CustomSummaryRequestDto) {
        return this.summaryService.buildSummary(guildId, body);
    }

    @Post('csv')
    @HttpCode(HttpStatus.OK)
    @Audit('custom_summary.export_csv')
    async exportCsv(
        @GuildId() guildId: string,
        @Body() body: CustomSummaryCsvRequestDto,
        @CurrentUser() user: User | undefined,
        @AuditCtx() audit: AuditContext,
        @Res({ passthrough: true }) res: Response,
    ): Promise<string> {
        const adminName = user?.displayName || user?.discordUsername || user?.username || 'ผู้ดูแลระบบ';
        const summary = await this.summaryService.buildSummary(guildId, body);
        const csv = buildCustomSummaryCsv(summary, {
            title: body.title,
            adminName,
            maskIds: body.maskIds,
            includeDetailedLogs: body.includeDetailedLogs,
        });

        audit.extra = {
            title: body.title,
            maskIds: body.maskIds,
            includeDetailedLogs: body.includeDetailedLogs,
            channelCount: body.channelIds.length,
            modules: summary.filters.modules,
        };

        const { ascii, utf8 } = buildExportFilename(guildId, body.title, 'csv');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`);
        res.setHeader('Cache-Control', 'no-store');
        // ส่งผ่าน Nest แบบเดียวกับ CSV ของกองทุน — Content-Type เป็น text/csv และ helmet ใส่ nosniff ให้ เบราว์เซอร์จึงไม่ render เป็น HTML
        return csv;
    }

    @Post('pdf')
    @UseGuards(RenderRateLimitGuard)
    @HttpCode(HttpStatus.OK)
    @Audit('custom_summary.export_pdf')
    async exportPdf(
        @GuildId() guildId: string,
        @Body() body: CustomSummaryPdfRequestDto,
        @CurrentUser() user: User | undefined,
        @AuditCtx() audit: AuditContext,
        @Res() res: Response,
    ) {
        const adminName = user?.displayName || user?.discordUsername || user?.username || 'ผู้ดูแลระบบ';
        const summary = await this.summaryService.buildSummary(guildId, body);
        const printedAt = new Date();
        const buffer = await this.pdfService.render(summary, {
            title: body.title,
            theme: body.theme,
            detailMode: body.detailMode,
            adminName,
            printedAt,
            maskIds: body.maskIds,
        });

        audit.extra = {
            title: body.title,
            theme: body.theme,
            detailMode: body.detailMode,
            maskIds: body.maskIds,
            channelCount: body.channelIds.length,
            modules: summary.filters.modules,
        };

        const { ascii, utf8 } = buildExportFilename(guildId, body.title, 'pdf');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`);
        res.setHeader('Content-Length', String(buffer.length));
        res.setHeader('Cache-Control', 'no-store');
        res.send(buffer);
    }

    @Post('send-discord')
    @UseGuards(RenderRateLimitGuard)
    @HttpCode(HttpStatus.OK)
    @Audit('custom_summary.send_discord')
    async sendDiscord(
        @GuildId() guildId: string,
        @Body() body: CustomSummarySendDiscordDto,
        @CurrentUser() user: User | undefined,
        @AuditCtx() audit: AuditContext,
    ): Promise<CustomSummarySendDiscordResponse> {
        const adminName = user?.displayName || user?.discordUsername || user?.username || 'ผู้ดูแลระบบ';
        const summary = await this.summaryService.buildSummary(guildId, body);
        const needsPdf = body.format === 'pdf' || body.format === 'both';
        const pdfBuffer = needsPdf
            ? await this.pdfService.render(summary, {
                  title: body.title,
                  theme: body.theme,
                  detailMode: body.detailMode,
                  adminName,
                  printedAt: new Date(),
                  maskIds: body.maskIds,
              })
            : undefined;
        const { utf8 } = buildExportFilename(guildId, body.title, 'pdf');
        const delivered = await this.summaryService.deliverReportToDiscord(guildId, summary, {
            targetChannelId: body.targetChannelId,
            title: body.title,
            adminName,
            maskIds: body.maskIds,
            format: body.format,
            pdfBuffer,
            pdfFilename: utf8,
        });

        audit.targetId = body.targetChannelId;
        audit.extra = {
            title: body.title,
            targetChannelId: body.targetChannelId,
            channelName: delivered.channelName,
            format: body.format,
            theme: body.theme,
            detailMode: body.detailMode,
            maskIds: body.maskIds,
            modules: summary.filters.modules,
        };

        return delivered;
    }
}
