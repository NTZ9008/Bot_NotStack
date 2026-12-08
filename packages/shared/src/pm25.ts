import { z } from 'zod';
import { SNOWFLAKE_RE } from './common';

// ==========================================
// 🌫️ PM2.5 AIR QUALITY MONITOR — ติดตามค่าฝุ่น PM2.5 จากสถานีจริง (Air4Thai + Open-Meteo)
// พร้อมแจ้งเตือนเมื่อทะลุเกณฑ์, กราฟพยากรณ์ 24 ชม. และ Outgoing Webhook สำหรับ Smart Home / n8n
// ==========================================

export const PM25_SOURCES = ['auto', 'air4thai', 'openmeteo'] as const;
export type Pm25Source = (typeof PM25_SOURCES)[number];

export const PM25_INTERVAL_MINUTES = [15, 30, 60] as const;
export type Pm25IntervalMinutes = (typeof PM25_INTERVAL_MINUTES)[number];

export const PM25_ALERT_STATES = ['NORMAL', 'ALERT'] as const;
export type Pm25AlertState = (typeof PM25_ALERT_STATES)[number];

export const PM25_LEVEL_KEYS = ['EXCELLENT', 'GOOD', 'MODERATE', 'UNHEALTHY_SENSITIVE', 'UNHEALTHY'] as const;
export type Pm25LevelKey = (typeof PM25_LEVEL_KEYS)[number];

export const PM25_THRESHOLD_PRESETS = [25, 37.5, 50, 75] as const;

export const PM25_LIMITS = {
    maxMonitorsPerGuild: 15,
    maxNameLength: 80,
    maxStationIdLength: 40,
    maxWebhookUrlLength: 500,
    minThreshold: 10,
    maxThreshold: 300,
    retentionHours: 168, // 7 วัน
    hysteresisRatio: 0.85, // กลับเข้าสู่ภาวะปกติเมื่อค่าลดลงต่ำกว่า 85% ของเกณฑ์ เพื่อกันแจ้งเตือนซ้ำถี่ๆ
} as const;

export interface Pm25LevelDefinition {
    key: Pm25LevelKey;
    max: number;
    emoji: string;
    labelTh: string;
    labelEn: string;
    adviceTh: string;
    adviceEn: string;
    color: string;
    colorInt: number;
}

// เกณฑ์ PM2.5 มาตรฐานกรมควบคุมมลพิษไทย (ประกาศปี 2566) หน่วย µg/m³
export const PM25_LEVELS: readonly Pm25LevelDefinition[] = [
    {
        key: 'EXCELLENT',
        max: 15.0,
        emoji: '🔵',
        labelTh: 'คุณภาพอากาศดีมาก',
        labelEn: 'Excellent',
        adviceTh: 'เหมาะสำหรับกิจกรรมกลางแจ้งและการท่องเที่ยว',
        adviceEn: 'Ideal for all outdoor activities.',
        color: '#0EA5E9',
        colorInt: 0x0ea5e9,
    },
    {
        key: 'GOOD',
        max: 25.0,
        emoji: '🟢',
        labelTh: 'คุณภาพอากาศดี',
        labelEn: 'Good',
        adviceTh: 'ทำกิจกรรมกลางแจ้งได้ตามปกติ',
        adviceEn: 'Safe for normal outdoor activities.',
        color: '#22C55E',
        colorInt: 0x22c55e,
    },
    {
        key: 'MODERATE',
        max: 37.5,
        emoji: '🟡',
        labelTh: 'ปานกลาง',
        labelEn: 'Moderate',
        adviceTh: 'ประชาชนทั่วไปทำกิจกรรมได้ปกติ กลุ่มเสี่ยงควรสังเกตอาการ',
        adviceEn: 'Acceptable; sensitive groups should monitor symptoms.',
        color: '#EAB308',
        colorInt: 0xeab308,
    },
    {
        key: 'UNHEALTHY_SENSITIVE',
        max: 75.0,
        emoji: '🟠',
        labelTh: 'เริ่มมีผลกระทบต่อสุขภาพ',
        labelEn: 'Unhealthy for Sensitive',
        adviceTh: 'ควรสวมหน้ากากป้องกัน PM2.5 (N95/KF94) และลดเวลาอยู่กลางแจ้ง',
        adviceEn: 'Wear a PM2.5 mask (N95) and limit prolonged outdoor exertion.',
        color: '#F97316',
        colorInt: 0xf97316,
    },
    {
        key: 'UNHEALTHY',
        max: Number.POSITIVE_INFINITY,
        emoji: '🔴',
        labelTh: 'มีผลกระทบต่อสุขภาพ',
        labelEn: 'Unhealthy',
        adviceTh: 'งดกิจกรรมกลางแจ้ง สวมหน้ากาก N95 และเปิดเครื่องฟอกอากาศภายในอาคาร',
        adviceEn: 'Avoid outdoor activities, wear N95, and run indoor air purifiers.',
        color: '#EF4444',
        colorInt: 0xef4444,
    },
] as const;

export function pm25LevelInfo(value: number | null | undefined): Pm25LevelDefinition {
    if (value === null || value === undefined || !Number.isFinite(value)) return PM25_LEVELS[0]!;
    return PM25_LEVELS.find((level) => value <= level.max) ?? PM25_LEVELS[PM25_LEVELS.length - 1]!;
}

export function roundPm25(value: number): number {
    return Math.round(value * 10) / 10;
}

export const pm25IntervalSchema = z.union([z.literal(15), z.literal(30), z.literal(60)]);
export const pm25SourceSchema = z.enum(PM25_SOURCES);

const optionalWebhookSchema = z
    .union([z.string().trim().max(PM25_LIMITS.maxWebhookUrlLength, 'Webhook URL ยาวเกินกำหนด'), z.literal(''), z.null()])
    .transform((v) => (v ? v : null))
    .refine((val) => {
        if (!val) return true;
        try {
            const u = new URL(val);
            return u.protocol === 'http:' || u.protocol === 'https:';
        } catch {
            return false;
        }
    }, 'Webhook URL ต้องถูกต้องและขึ้นต้นด้วย http:// หรือ https://')
    .optional();

const strictFiniteNumber = (min: number, max: number, minMsg: string, maxMsg = minMsg) =>
    z.preprocess(
        (val) => (val === '' || val === null || val === undefined || typeof val === 'boolean' ? Number.NaN : val),
        z.coerce.number({ message: minMsg }).refine(Number.isFinite, minMsg).min(min, minMsg).max(max, maxMsg),
    );

const pm25BaseFields = {
    name: z.string().trim().min(1, 'กรุณากรอกชื่อพื้นที่').max(PM25_LIMITS.maxNameLength, 'ชื่อพื้นที่ยาวเกินกำหนด'),
    stationId: z
        .union([z.string().trim().max(PM25_LIMITS.maxStationIdLength), z.literal(''), z.null()])
        .transform((v) => (v ? v : null))
        .optional(),
    lat: strictFiniteNumber(-90, 90, 'ละติจูดไม่ถูกต้อง'),
    lon: strictFiniteNumber(-180, 180, 'ลองจิจูดไม่ถูกต้อง'),
    source: pm25SourceSchema,
    threshold: strictFiniteNumber(
        PM25_LIMITS.minThreshold,
        PM25_LIMITS.maxThreshold,
        `เกณฑ์แจ้งเตือนต้องไม่ต่ำกว่า ${PM25_LIMITS.minThreshold} µg/m³`,
        `เกณฑ์แจ้งเตือนต้องไม่เกิน ${PM25_LIMITS.maxThreshold} µg/m³`,
    ),
    intervalMinutes: pm25IntervalSchema,
    channelId: z.string().trim().regex(SNOWFLAKE_RE, 'กรุณาเลือกห้องแจ้งเตือน'),
    mentionRoleId: z
        .union([z.string().trim().regex(SNOWFLAKE_RE, 'Role ID ไม่ถูกต้อง'), z.literal(''), z.null()])
        .transform((v) => (v ? v : null))
        .optional(),
    webhookUrl: optionalWebhookSchema,
    enabled: z.boolean().optional(),
};

export const pm25MonitorInputSchema = z.object({
    ...pm25BaseFields,
    source: pm25BaseFields.source.default('auto'),
    threshold: pm25BaseFields.threshold.default(37.5),
    intervalMinutes: pm25BaseFields.intervalMinutes.default(30),
});

export const updatePm25MonitorSchema = z
    .object(pm25BaseFields)
    .partial()
    .refine((obj) => Object.keys(obj).length > 0, 'ต้องระบุข้อมูลอย่างน้อย 1 ฟิลด์');

export type CreatePm25MonitorInput = z.infer<typeof pm25MonitorInputSchema>;
export type UpdatePm25MonitorInput = z.infer<typeof updatePm25MonitorSchema>;

export interface Pm25StationInfo {
    stationId: string;
    nameTh: string;
    nameEn: string;
    areaTh: string;
    areaEn: string;
    lat: number;
    lon: number;
    pm25: number | null;
    pm10: number | null;
    aqi: number | null;
    o3: number | null;
    co: number | null;
    no2: number | null;
    so2: number | null;
    updatedAt: string | null;
    distanceKm?: number;
    level: Pm25LevelKey | null;
}

export interface Pm25LocationMatch {
    kind: 'station' | 'place';
    name: string;
    subtitle: string;
    stationId: string | null;
    lat: number;
    lon: number;
    pm25: number | null;
}

export interface Pm25ForecastPoint {
    time: string;
    pm25: number;
    pm10: number | null;
}

export interface Pm25ReadingPoint {
    checkedAt: string;
    pm25: number;
    pm10: number | null;
    aqi: number | null;
    source: string;
    stationName: string | null;
}

export interface Pm25MonitorSummary {
    id: number;
    guildId: string;
    name: string;
    stationId: string | null;
    lat: number;
    lon: number;
    source: Pm25Source;
    threshold: number;
    intervalMinutes: Pm25IntervalMinutes;
    channelId: string;
    mentionRoleId: string | null;
    webhookUrl: string | null;
    enabled: boolean;
    lastPm25: number | null;
    lastPm10: number | null;
    lastAqi: number | null;
    lastLevel: Pm25LevelKey | null;
    lastSource: string | null;
    lastStationName: string | null;
    lastAlertState: Pm25AlertState;
    lastAlertAt: string | null;
    lastCheckedAt: string | null;
    nextCheckAt: string;
    createdAt: string;
    updatedAt: string;
    avg24h: number | null;
    max24h: number | null;
    min24h: number | null;
    checks24hCount: number;
}

export interface Pm25ThailandSnapshot {
    updatedAt: string | null;
    stationCount: number;
    avgPm25: number | null;
    overStandardCount: number;
    topPolluted: Pm25StationInfo[];
    topCleanest: Pm25StationInfo[];
}

export interface Pm25OverviewResponse {
    monitors: Pm25MonitorSummary[];
    summary: {
        totalMonitors: number;
        enabledMonitors: number;
        alertCount: number;
        normalCount: number;
        highestPm25: number | null;
        avgPm25: number | null;
    };
    thailand: Pm25ThailandSnapshot;
}

export interface Pm25MonitorDetailResponse {
    monitor: Pm25MonitorSummary;
    series24h: Pm25ReadingPoint[];
    forecast24h: Pm25ForecastPoint[];
    nearbyStations: Pm25StationInfo[];
}

export interface Pm25StationsResponse {
    updatedAt: string | null;
    stations: Pm25StationInfo[];
}
