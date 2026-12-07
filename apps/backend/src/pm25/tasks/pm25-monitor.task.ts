import { Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { mapConcurrent } from '../../common/utils/map-concurrent';
import { PluginsService } from '../../plugins/plugins.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Pm25Service } from '../pm25.service';

const TICK_MS = 60_000;
const SUB_CHECK_EVERY_MS = 30 * 60 * 1000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;
const CHECK_CONCURRENCY = 4;
const BATCH_LIMIT = 50;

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

    @Interval(TICK_MS)
    async tick(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const now = new Date();
            const due = await this.prisma.pm25Monitor.findMany({
                where: { enabled: true, nextCheckAt: { lte: now } },
                orderBy: [{ nextCheckAt: 'asc' }, { id: 'asc' }],
                take: BATCH_LIMIT,
            });

            if (due.length > 0) {
                const eligible = await this.filterInstalled(due);
                await mapConcurrent(eligible, CHECK_CONCURRENCY, async (monitor) => {
                    try {
                        await this.pm25.executeCheck(monitor);
                    } catch (err) {
                        this.logger.error(`ตรวจสอบ PM2.5 #${monitor.id} (${monitor.guildId}) ผิดพลาด: ${err instanceof Error ? err.message : String(err)}`);
                    }
                });
            }

            if (Date.now() - this.lastSubCheckedAt >= SUB_CHECK_EVERY_MS) {
                this.lastSubCheckedAt = Date.now();
                const subs = await this.prisma.pm25UserSubscription.findMany({ where: { enabled: true }, take: 100 });
                if (subs.length > 0) {
                    const eligibleSubs = await this.filterInstalled(subs);
                    await mapConcurrent(eligibleSubs, CHECK_CONCURRENCY, async (sub) => {
                        try {
                            await this.pm25.evaluateUserSubscription(sub);
                        } catch (err) {
                            this.logger.warn(`ตรวจ DM sub #${sub.id} ผิดพลาด: ${err instanceof Error ? err.message : String(err)}`);
                        }
                    });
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
