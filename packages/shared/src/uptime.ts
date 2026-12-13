import { z } from 'zod';
import { SNOWFLAKE_RE } from './common';

// ==========================================
// 💓 UPTIME MONITOR — ตรวจสอบสถานะเว็บ / API อัตโนมัติแยกตามเซิร์ฟเวอร์
// ==========================================

export const UPTIME_INTERVAL_MINUTES = [1, 5, 15] as const;
export type UptimeIntervalMinutes = (typeof UPTIME_INTERVAL_MINUTES)[number];

export const UPTIME_METHODS = ['GET', 'HEAD', 'POST'] as const;
export type UptimeHttpMethod = (typeof UPTIME_METHODS)[number];

export const UPTIME_STATUSES = ['UNKNOWN', 'UP', 'DOWN'] as const;
export type UptimeStatus = (typeof UPTIME_STATUSES)[number];

export const UPTIME_FORBIDDEN_HEADERS = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'te']);
const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export const UPTIME_LIMITS = {
    maxTargetsPerGuild: 25,
    maxNameLength: 80,
    maxUrlLength: 500,
    maxHeaders: 10,
    maxHeaderValueLength: 500,
    maxKeywordLength: 120,
    maxFailureThreshold: 5,
    maxSslWarnDays: 90,
    timeoutMs: 10_000,
    retentionHours: 72,
} as const;

export const uptimeIntervalSchema = z.union([z.literal(1), z.literal(5), z.literal(15)]);
export const uptimeMethodSchema = z.enum(UPTIME_METHODS);

export const uptimeHeadersSchema = z
    .record(z.string(), z.string())
    .superRefine((obj, ctx) => {
        const entries = Object.entries(obj);
        if (entries.length > UPTIME_LIMITS.maxHeaders) {
            ctx.addIssue({ code: 'custom', message: `กำหนด HTTP Header ได้สูงสุด ${UPTIME_LIMITS.maxHeaders} รายการ` });
            return;
        }
        for (const [rawKey, rawVal] of entries) {
            const key = rawKey.trim();
            if (!key || !HTTP_HEADER_NAME_RE.test(key)) {
                ctx.addIssue({ code: 'custom', message: `ชื่อ Header ไม่ถูกต้อง: ${rawKey}` });
                return;
            }
            if (UPTIME_FORBIDDEN_HEADERS.has(key.toLowerCase())) {
                ctx.addIssue({ code: 'custom', message: `ไม่อนุญาตให้กำหนด Header: ${key}` });
                return;
            }
            if (/[\r\n]/.test(rawVal) || rawVal.length > UPTIME_LIMITS.maxHeaderValueLength) {
                ctx.addIssue({ code: 'custom', message: `ค่า Header "${key}" ไม่ถูกต้องหรือยาวเกินกำหนด` });
                return;
            }
        }
    })
    .transform((obj) => {
        const clean: Record<string, string> = {};
        for (const [k, v] of Object.entries(obj)) {
            const key = k.trim();
            if (key) clean[key] = v.trim();
        }
        return clean;
    });

export const uptimeTargetInputSchema = z.object({
    name: z.string().trim().min(1, 'กรุณากรอกชื่อรายการ').max(UPTIME_LIMITS.maxNameLength, 'ชื่อรายการยาวเกินกำหนด'),
    url: z
        .string()
        .trim()
        .min(1, 'กรุณากรอก URL')
        .max(UPTIME_LIMITS.maxUrlLength, 'URL ยาวเกินกำหนด')
        .refine((val) => {
            try {
                const u = new URL(val);
                return u.protocol === 'http:' || u.protocol === 'https:';
            } catch {
                return false;
            }
        }, 'URL ต้องถูกต้องและขึ้นต้นด้วย http:// หรือ https://'),
    method: uptimeMethodSchema.optional(),
    headers: uptimeHeadersSchema.optional(),
    expectedStatusCode: z
        .union([z.number().int().min(100, 'HTTP Status ต้องอยู่ระหว่าง 100–599').max(599, 'HTTP Status ต้องอยู่ระหว่าง 100–599'), z.null()])
        .optional(),
    keyword: z
        .union([z.string().trim().max(UPTIME_LIMITS.maxKeywordLength, 'คำค้นหายาวเกินกำหนด'), z.null()])
        .transform((v) => (v && v.length > 0 ? v : null))
        .optional(),
    failureThreshold: z
        .number()
        .int()
        .min(1, 'จำนวนครั้งที่ล้มก่อนแจ้งเตือนต้องอยู่ระหว่าง 1–5')
        .max(UPTIME_LIMITS.maxFailureThreshold, 'จำนวนครั้งที่ล้มก่อนแจ้งเตือนต้องอยู่ระหว่าง 1–5')
        .optional(),
    sslExpiryWarnDays: z
        .union([
            z.number().int().min(1, 'จำนวนวันเตือน SSL ต้องอยู่ระหว่าง 1–90').max(UPTIME_LIMITS.maxSslWarnDays, 'จำนวนวันเตือน SSL ต้องอยู่ระหว่าง 1–90'),
            z.null(),
        ])
        .optional(),
    intervalMinutes: uptimeIntervalSchema,
    channelId: z.string().trim().regex(SNOWFLAKE_RE, 'กรุณาเลือกห้องแจ้งเตือน'),
    mentionRoleId: z
        .union([z.string().trim().regex(SNOWFLAKE_RE, 'Role ID ไม่ถูกต้อง'), z.literal(''), z.null()])
        .transform((v) => (v ? v : null))
        .optional(),
    enabled: z.boolean().optional(),
});

export const updateUptimeTargetSchema = uptimeTargetInputSchema
    .partial()
    .refine((obj) => Object.keys(obj).length > 0, 'ต้องระบุข้อมูลอย่างน้อย 1 ฟิลด์');

export type CreateUptimeTargetInput = z.infer<typeof uptimeTargetInputSchema>;
export type UpdateUptimeTargetInput = z.infer<typeof updateUptimeTargetSchema>;

export interface UptimeTargetSummary {
    id: number;
    guildId: string;
    name: string;
    url: string;
    method: UptimeHttpMethod;
    headers: Record<string, string>;
    expectedStatusCode: number | null;
    keyword: string | null;
    failureThreshold: number;
    consecutiveFailures: number;
    sslExpiryWarnDays: number | null;
    sslExpiresAt: string | null;
    intervalMinutes: UptimeIntervalMinutes;
    channelId: string;
    mentionRoleId: string | null;
    enabled: boolean;
    lastStatus: UptimeStatus;
    lastStatusCode: number | null;
    lastLatencyMs: number | null;
    lastCheckedAt: string | null;
    nextCheckAt: string;
    createdAt: string;
    updatedAt: string;
    uptime24hPercent: number | null;
    checks24hCount: number;
    up24hCount: number;
    avgLatency24hMs: number | null;
}

export interface UptimeLatencyPoint {
    checkedAt: string;
    status: 'UP' | 'DOWN';
    statusCode: number | null;
    latencyMs: number | null;
    error: string | null;
}

export interface UptimeTargetDetailResponse {
    target: UptimeTargetSummary;
    series24h: UptimeLatencyPoint[];
}

export interface UptimeOverviewResponse {
    targets: UptimeTargetSummary[];
    summary: {
        totalTargets: number;
        enabledTargets: number;
        upCount: number;
        downCount: number;
        unknownCount: number;
        overallUptime24hPercent: number | null;
    };
}
