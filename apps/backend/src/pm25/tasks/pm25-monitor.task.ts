import { Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Events, type Guild } from 'discord.js';
import { mapConcurrent } from '../../common/utils/map-concurrent';
import { OnDiscord } from '../../discord/decorators/on-discord.decorator';
import { PluginsService } from '../../plugins/plugins.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Pm25Service } from '../pm25.service';

const TICK_MS = 60_000;
const SUB_CHECK_EVERY_MS = 30 * 60 * 1000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;
const CHECK_CONCURRENCY = 4;
const BATCH_LIMIT = 50;
const SUB_PAGE_SIZE = 100;

// ==========================================
// ⏱️ PM2.5 WORKER — ตรวจค่าฝุ่นพื้นที่ที่ถึงเวลาทุก 1 นาที + ตรวจ DM Subscription ทุก 30 นาที
// ==========================================
@Injectable()
export class Pm25MonitorTask {
    private readonly logger = new Logger('PM25');
    private running = false;
    private lastSubCheckedAt = 0;
    private lastPrunedAt = 0;

    constructor(
        private readonly prisma: PrismaService,
        private readonly pm25: Pm25Service,
        @Optional() private readonly plugins?: PluginsService,
    ) {}

    @OnDiscord(Events.GuildDelete)
    onGuildLeave(guild: Guild): void {
        if (!guild.available) return;
        this.pm25.disableGuildMonitors(guild.id).catch((err: unknown) => {
            this.logger.warn(`ปิด PM2.5 monitors ของกิลด์ ${guild.id} ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
        });
    }

    @Interval(TICK_MS)
    async tick(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const now = new Date();
            const installedGuildIds = await this.getInstalledGuildFilter();

            if (installedGuildIds === null || installedGuildIds.length > 0) {
                const due = await this.prisma.pm25Monitor.findMany({
                    where: {
                        enabled: true,
                        nextCheckAt: { lte: now },
                        ...(installedGuildIds ? { guildId: { in: installedGuildIds } } : {}),
                    },
                    orderBy: [{ nextCheckAt: 'asc' }, { id: 'asc' }],
                    take: BATCH_LIMIT,
                });

                if (due.length > 0) {
                    const eligible = installedGuildIds ? due : await this.filterInstalled(due);
                    await mapConcurrent(eligible, CHECK_CONCURRENCY, async (monitor) => {
                        try {
                            await this.pm25.executeCheck(monitor, { skipSummary: true });
                        } catch (err) {
                            this.logger.error(`ตรวจสอบ PM2.5 #${monitor.id} (${monitor.guildId}) ผิดพลาด: ${err instanceof Error ? err.message : String(err)}`);
                        }
                    });
                }

                if (Date.now() - this.lastSubCheckedAt >= SUB_CHECK_EVERY_MS) {
                    this.lastSubCheckedAt = Date.now();
                    await this.checkSubscriptions(installedGuildIds);
                }
            }

            if (Date.now() - this.lastPrunedAt >= PRUNE_EVERY_MS) {
                this.lastPrunedAt = Date.now();
                await this.pm25.pruneOldLogs();
            }
        } catch (err) {
            this.logger.error(`PM2.5 monitor worker error: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            this.running = false;
        }
    }

    private async checkSubscriptions(installedGuildIds: string[] | null): Promise<void> {
        let lastId = 0;
        while (true) {
            const subs = await this.prisma.pm25UserSubscription.findMany({
                where: {
                    enabled: true,
                    id: { gt: lastId },
                    ...(installedGuildIds ? { guildId: { in: installedGuildIds } } : {}),
                },
                orderBy: { id: 'asc' },
                take: SUB_PAGE_SIZE,
            });
            if (subs.length === 0) break;
            lastId = subs[subs.length - 1]!.id;

            const eligibleSubs = installedGuildIds ? subs : await this.filterInstalled(subs);
            await mapConcurrent(eligibleSubs, CHECK_CONCURRENCY, async (sub) => {
                try {
                    await this.pm25.evaluateUserSubscription(sub);
                } catch (err) {
                    this.logger.warn(`ตรวจ DM sub #${sub.id} ผิดพลาด: ${err instanceof Error ? err.message : String(err)}`);
                }
            });

            if (subs.length < SUB_PAGE_SIZE) break;
        }
    }

    private async getInstalledGuildFilter(): Promise<string[] | null> {
        if (!this.plugins || typeof this.plugins.getInstalledGuildIds !== 'function') return null;
        return this.plugins.getInstalledGuildIds('pm25-monitor');
    }

    private async filterInstalled<T extends { guildId: string }>(items: T[]): Promise<T[]> {
        if (!this.plugins) return items;
        const guildStatus = new Map<string, boolean>();
        const uniqueGuilds = [...new Set(items.map((item) => item.guildId))];
        await Promise.all(
            uniqueGuilds.map(async (guildId) => {
                guildStatus.set(guildId, await this.plugins!.isInstalled(guildId, 'pm25-monitor'));
            }),
        );
        return items.filter((item) => guildStatus.get(item.guildId) === true);
    }
}
