import { Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { mapConcurrent } from '../../common/utils/map-concurrent';
import { DiscordService } from '../../discord/discord.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NewsService } from '../news.service';

const TICK_MS = 15_000;
const BATCH_LIMIT = 50;
const SEND_CONCURRENCY = 5;

// ==========================================
// ⏱️ WORKER — ตรวจประกาศที่ตั้งเวลาส่งไว้ทุก 15 วินาที
// ==========================================
@Injectable()
export class ScheduledNewsTask {
    private readonly logger = new Logger('News');
    private running = false;

    constructor(
        private readonly prisma: PrismaService,
        private readonly news: NewsService,
        @Optional() private readonly discord?: DiscordService,
    ) {}

    @Interval(TICK_MS)
    async tick(): Promise<void> {
        if (this.running) return;
        if (this.discord && !this.discord.ready) return;

        this.running = true;
        try {
            const now = new Date();
            const due = await this.prisma.newsPost.findMany({
                where: { status: 'SCHEDULED', scheduledAt: { lte: now } },
                orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
                take: BATCH_LIMIT,
            });
            if (due.length === 0) return;

            await mapConcurrent(due, SEND_CONCURRENCY, async (post) => {
                try {
                    await this.news.executeScheduledPost(post, now);
                } catch (err) {
                    this.logger.error(`ประมวลผลประกาศตามเวลา #${post.id} (${post.guildId}) ผิดพลาด: ${err instanceof Error ? err.message : String(err)}`);
                }
            });
        } catch (err) {
            this.logger.error(`Scheduled news worker error: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            this.running = false;
        }
    }
}
