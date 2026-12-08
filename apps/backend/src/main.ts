import 'reflect-metadata';
import { Logger, RequestMethod } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WELCOME_MAX_UPLOAD_BYTES } from '@notstack/shared';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { AppModule } from './app.module';
import { allowedOrigins } from './config/allowed-origins';
import type { Env } from './config/env.validation';
import { MetricsService } from './monitoring/metrics.service';

// ==========================================
// 🚀 BOOTSTRAP — API (/api/*) + GitHub webhook (/webhook/github*) และบอท Discord ในโปรเซสเดียวกัน
// (บอท login หลังจากทุกโมดูลพร้อม) — หน้า Dashboard deploy แยก (หรือเสิร์ฟจาก FRONTEND_DIST ถ้าตั้งไว้)
// ==========================================
async function bootstrap(): Promise<void> {
    // ปิด body parser ของ Nest แล้วตั้งเองตามลำดับด้านล่าง (webhook ต้องได้ raw body ก่อนถูก parse เป็น JSON)
    const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
    const logger = new Logger('Server');
    const config = app.get<ConfigService<Env, true>>(ConfigService);

    app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
    const limiter = (limit: number) =>
        rateLimit({
            windowMs: 60_000,
            limit,
            standardHeaders: 'draft-8',
            legacyHeaders: false,
            handler: (req, res) => {
                logger.warn(JSON.stringify({ event: 'rate_limit_exceeded', ip: req.ip }));
                res.status(429).json({ error: 'Too many requests' });
            },
        });
    app.use(
        helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'", 'https://static.cloudflareinsights.com'],
                    styleSrc: ["'self'", "'unsafe-inline'"],
                    fontSrc: ["'self'", 'data:'],
                    // รูปจาก Discord CDN / ไอคอน OpenWeatherMap + รูปประกอบข่าวที่แอดมินใส่ลิงก์มาเอง
                    imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
                    connectSrc: ["'self'", 'https://cloudflareinsights.com'],
                    objectSrc: ["'none'"],
                },
            },
            // หน้าเว็บที่อยู่คนละ origin (CORS_ORIGINS รวมถึง Cloudflare Workers) ต้องโหลดรูปจาก API ได้ (รูปพื้นหลังการ์ด / เรดาร์)
            crossOriginResourcePolicy: { policy: 'cross-origin' },
        }),
    );
    app.use('/api/metrics', limiter(60));
    app.use(app.get(MetricsService).middleware);
    app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });
    app.use(limiter(600));
    app.use('/webhook', limiter(120));

    const corsOrigins = config.get('CORS_ORIGINS', { infer: true });
    if (corsOrigins.length) {
        app.enableCors({
            origin: allowedOrigins(corsOrigins).cors,
            credentials: true,
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
            allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
            exposedHeaders: ['Content-Disposition', 'X-Preview-Vars', 'Server-Timing'],
            maxAge: 600,
        });
    }

    // บีบอัดคำตอบ (JSON / CSV / ไฟล์หน้าเว็บ) ที่ใหญ่กว่า 1KB — รูปภาพบีบซ้ำไม่ได้จึงถูกข้ามอัตโนมัติ
    // ยกเว้น Server-Sent Events (/api/live) — compression พักข้อมูลไว้รอครบก้อน เหตุการณ์สดจะไม่ถึงหน้าเว็บ
    app.use(
        compression({
            threshold: 1024,
            filter: (req, res) => !String(res.getHeader('Content-Type') ?? '').startsWith('text/event-stream') && compression.filter(req, res),
        }),
    );
    app.use(cookieParser());

    // GitHub webhook: ต้องใช้ raw body ตรวจลายเซ็น HMAC
    app.use('/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
    app.use(express.json({ limit: '1mb' }));
    // อัปโหลดรูปพื้นหลังการ์ดต้อนรับเป็นไฟล์ดิบ (จำกัดเฉพาะ route อัปโหลดรูปต้อนรับเท่านั้น)
    app.use('/api/guilds/:guildId/welcome/assets', express.raw({ type: 'image/*', limit: WELCOME_MAX_UPLOAD_BYTES }));

    // error จาก body parser (เช่นไฟล์ใหญ่เกิน, JSON พัง) — ตอบเป็น JSON เหมือน error อื่น
    app.use((err: Error & { status?: number; statusCode?: number; expose?: boolean }, req: Request, res: Response, next: NextFunction) => {
        if (res.headersSent) return next(err);
        const status = err.status ?? err.statusCode ?? 500;
        if (status >= 500) logger.error(`${req.method} ${req.originalUrl}: ${err.stack ?? err.message}`);
        const message = status === 413 ? 'ไฟล์ใหญ่เกินกำหนด' : err.expose ? err.message : 'Internal Server Error';
        res.status(status).json({ error: message });
    });

    app.setGlobalPrefix('api', {
        exclude: [
            { path: 'webhook/github', method: RequestMethod.POST },
            { path: 'webhook/github/:guildId', method: RequestMethod.POST },
            { path: 'webhook/grafana', method: RequestMethod.POST },
            { path: 'webhook/grafana/:guildId', method: RequestMethod.POST },
        ],
    });
    app.enableShutdownHooks();

    const port = config.get('PORT', { infer: true });
    const host = config.get('HOST', { infer: true });
    if (host) await app.listen(port, host);
    else await app.listen(port);
    logger.log(`🚀 API running on http://localhost:${port}`);
}

void bootstrap();
