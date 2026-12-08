import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { DiscordService } from '../discord/discord.service';
import { PrismaService } from '../prisma/prisma.service';

export interface HealthResponse {
    status: 'ok' | 'error';
    database: boolean;
    // false ได้ถ้าไม่ได้ตั้ง TOKEN หรือบอทยังเชื่อมต่อ Discord ไม่เสร็จ — ไม่นับเป็น error ของ API
    discord: boolean;
    uptimeSec: number;
}

// ==========================================
// ❤️ HEALTH — GET /api/health (ไม่ต้อง login) สำหรับเช็คหลัง deploy / ระบบเฝ้าดู uptime
// 200 = API + ฐานข้อมูลใช้ได้, 503 = ต่อฐานข้อมูลไม่ได้
// ==========================================
@Public()
@Controller('health')
export class HealthController {
    private activeProbe?: Promise<boolean>;

    constructor(
        private readonly prisma: PrismaService,
        private readonly discord: DiscordService,
    ) {}

    private probeDatabase(): Promise<boolean> {
        if (this.activeProbe) return this.activeProbe;
        const job = (async () => {
            try {
                if (typeof this.prisma.$transaction === 'function') {
                    await this.prisma.$transaction(
                        async (tx) => {
                            await tx.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
                            await tx.$queryRaw`SELECT 1`;
                        },
                        { maxWait: 1000, timeout: 4000 },
                    );
                } else {
                    await Promise.race([
                        this.prisma.$queryRaw`SELECT 1`,
                        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000).unref?.()),
                    ]);
                }
                return true;
            } catch {
                return false;
            }
        })().finally(() => {
            if (this.activeProbe === job) this.activeProbe = undefined;
        });
        this.activeProbe = job;
        return job;
    }

    @Get()
    async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
        const database = await this.probeDatabase();
        res.status(database ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
        res.setHeader('Cache-Control', 'no-store');
        return { status: database ? 'ok' : 'error', database, discord: this.discord.ready !== null, uptimeSec: Math.round(process.uptime()) };
    }
}
