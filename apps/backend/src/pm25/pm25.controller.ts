import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type {
    Pm25LocationMatch,
    Pm25MonitorDetailResponse,
    Pm25MonitorSummary,
    Pm25OverviewResponse,
    Pm25StationsResponse,
    SuccessResponse,
} from '@notstack/shared';
import type { Response } from 'express';
import { RenderRateLimitGuard } from '../auth/guards/rate-limit.guard';
import { Audit, AuditCtx } from '../common/decorators/audit.decorator';
import type { AuditContext } from '../common/interfaces/app-request.interface';
import { requireId } from '../common/utils/parse.util';
import { GuildId } from '../guilds/decorators/guild-id.decorator';
import { GuildRoute } from '../guilds/decorators/guild-route.decorator';
import { RequirePlugin } from '../plugins/decorators/require-plugin.decorator';
import { CreatePm25MonitorDto, UpdatePm25MonitorDto } from './dto/pm25-monitor.dto';
import { Pm25Service } from './pm25.service';

@GuildRoute()
@RequirePlugin('pm25-monitor')
@Controller('guilds/:guildId/pm25')
export class Pm25Controller {
    constructor(private readonly pm25: Pm25Service) {}

    @Get()
    list(@GuildId() guildId: string): Promise<Pm25OverviewResponse> {
        return this.pm25.list(guildId);
    }

    @Get('stations')
    stations(): Promise<Pm25StationsResponse> {
        return this.pm25.getStations();
    }

    @Get('search')
    search(@Query('q') q?: string): Promise<Pm25LocationMatch[]> {
        return this.pm25.searchLocations(String(q ?? '').slice(0, 100));
    }

    @Get(':id')
    detail(@GuildId() guildId: string, @Param('id') idParam: string): Promise<Pm25MonitorDetailResponse> {
        return this.pm25.detail(guildId, requireId(idParam, 'ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้'));
    }

    @UseGuards(RenderRateLimitGuard)
    @Get(':id/chart')
    async chart(@GuildId() guildId: string, @Param('id') idParam: string, @Res() res: Response): Promise<void> {
        const id = requireId(idParam, 'ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้');
        const png = await this.pm25.chartBuffer(guildId, id);
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        res.send(png);
    }

    @Audit('pm25.monitor_create')
    @Post()
    async create(@GuildId() guildId: string, @Body() body: CreatePm25MonitorDto, @AuditCtx() audit: AuditContext): Promise<Pm25MonitorSummary> {
        const created = await this.pm25.create(guildId, body);
        audit.targetId = created.id;
        audit.extra = { name: created.name, threshold: created.threshold, source: created.source };
        return created;
    }

    @Audit('pm25.monitor_update')
    @Patch(':id')
    update(
        @GuildId() guildId: string,
        @Param('id') idParam: string,
        @Body() body: UpdatePm25MonitorDto,
        @AuditCtx() audit: AuditContext,
    ): Promise<Pm25MonitorSummary> {
        return this.updateMonitor(guildId, idParam, body, audit);
    }

    @Audit('pm25.monitor_update')
    @Post(':id/update')
    @HttpCode(HttpStatus.OK)
    updatePost(
        @GuildId() guildId: string,
        @Param('id') idParam: string,
        @Body() body: UpdatePm25MonitorDto,
        @AuditCtx() audit: AuditContext,
    ): Promise<Pm25MonitorSummary> {
        return this.updateMonitor(guildId, idParam, body, audit);
    }

    private updateMonitor(guildId: string, idParam: string, body: UpdatePm25MonitorDto, audit: AuditContext): Promise<Pm25MonitorSummary> {
        const id = requireId(idParam, 'ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้');
        audit.targetId = id;
        return this.pm25.update(guildId, id, body);
    }

    @Audit('pm25.monitor_delete')
    @Delete(':id')
    @HttpCode(HttpStatus.OK)
    remove(@GuildId() guildId: string, @Param('id') idParam: string, @AuditCtx() audit: AuditContext): Promise<SuccessResponse> {
        return this.deleteMonitor(guildId, idParam, audit);
    }

    @Audit('pm25.monitor_delete')
    @Post(':id/delete')
    @HttpCode(HttpStatus.OK)
    removePost(@GuildId() guildId: string, @Param('id') idParam: string, @AuditCtx() audit: AuditContext): Promise<SuccessResponse> {
        return this.deleteMonitor(guildId, idParam, audit);
    }

    private async deleteMonitor(guildId: string, idParam: string, audit: AuditContext): Promise<SuccessResponse> {
        const id = requireId(idParam, 'ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้');
        audit.targetId = id;
        await this.pm25.remove(guildId, id);
        return { success: true };
    }

    @Audit('pm25.monitor_check')
    @UseGuards(RenderRateLimitGuard)
    @Post(':id/check')
    @HttpCode(HttpStatus.OK)
    async checkNow(@GuildId() guildId: string, @Param('id') idParam: string, @AuditCtx() audit: AuditContext): Promise<Pm25MonitorSummary> {
        const id = requireId(idParam, 'ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้');
        audit.targetId = id;
        return this.pm25.checkNow(guildId, id);
    }

    @Audit('pm25.test_alert')
    @UseGuards(RenderRateLimitGuard)
    @Post(':id/test-alert')
    @HttpCode(HttpStatus.OK)
    async testAlert(
        @GuildId() guildId: string,
        @Param('id') idParam: string,
        @AuditCtx() audit: AuditContext,
    ): Promise<{ discordSent: boolean; webhookSent: boolean; pm25: number | null }> {
        const id = requireId(idParam, 'ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้');
        audit.targetId = id;
        return this.pm25.sendTestAlert(guildId, id);
    }
}
