import { z } from 'zod';
import { HEX_COLOR_RE, SNOWFLAKE_RE, optionalText } from './common';

// ==========================================
// 📰 NEWS / ANNOUNCEMENTS — ส่งประกาศ, ฉบับร่าง, ตั้งเวลาส่ง, แก้ไขบน Discord และเทมเพลต
// ==========================================
export const NEWS_TYPES = ['general', 'urgent', 'update', 'event', 'maintenance'] as const;
export type NewsType = (typeof NEWS_TYPES)[number];

export const NEWS_STATUSES = ['DRAFT', 'SCHEDULED', 'SENT', 'FAILED'] as const;
export type NewsStatus = (typeof NEWS_STATUSES)[number];

export const NEWS_MENTION_TYPES = ['none', 'role', 'here', 'everyone'] as const;
export type NewsMentionType = (typeof NEWS_MENTION_TYPES)[number];

export const NEWS_PRESETS: Record<NewsType, { color: string; prefix: string; label: string }> = {
    general: { color: '#3B82F6', prefix: '📰', label: '📰 ข่าวทั่วไป — General News' },
    urgent: { color: '#EF4444', prefix: '🚨', label: '📢 ข่าวด่วน — Urgent News' },
    update: { color: '#10B981', prefix: '🚀', label: '🚀 อัปเดตระบบ — Patch / Update' },
    event: { color: '#8B5CF6', prefix: '🎉', label: '🎉 กิจกรรม — Event' },
    maintenance: { color: '#F59E0B', prefix: '🛠️', label: '🛠️ ปิดปรับปรุง — Maintenance' },
};

// ลิมิตเดียวกับฝั่ง Discord
export const NEWS_LIMITS = {
    title: 256,
    content: 4000,
    footer: 2048,
    authorName: 256,
    url: 500,
    templateName: 80,
    maxTemplatesPerGuild: 30,
    maxScheduledPerGuild: 50,
    pageSize: 20,
} as const;

export const NEWS_DEFAULT_FOOTER = 'NotStack News Delivery';

// รับเฉพาะลิงก์รูป http/https — กัน javascript: หรือ data: หลุดเข้าไปใน embed
export const isHttpUrl = (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > NEWS_LIMITS.url || /\s/.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

export function normalizeNewsType(value: unknown): NewsType {
    return typeof value === 'string' && NEWS_TYPES.includes(value as NewsType) ? (value as NewsType) : 'general';
}

export function normalizeNewsStatus(value: unknown): NewsStatus {
    return typeof value === 'string' && NEWS_STATUSES.includes(value as NewsStatus) ? (value as NewsStatus) : 'SENT';
}

export function normalizeNewsMentionType(value: unknown): NewsMentionType {
    return typeof value === 'string' && NEWS_MENTION_TYPES.includes(value as NewsMentionType) ? (value as NewsMentionType) : 'none';
}

const optionalChannelId = z
    .union([z.string(), z.null()])
    .transform((value) => (typeof value === 'string' ? value.trim() : ''))
    .refine((value) => !value || SNOWFLAKE_RE.test(value), 'Discord Channel ID ไม่ถูกต้อง')
    .optional();

const optionalRoleId = z
    .union([z.string(), z.null()])
    .transform((value) => (typeof value === 'string' ? value.trim() || null : null))
    .refine((value) => value === null || SNOWFLAKE_RE.test(value), 'Discord Role ID ไม่ถูกต้อง')
    .optional();

const optionalColor = z
    .string()
    .trim()
    .refine((value) => !value || HEX_COLOR_RE.test(value), 'สีต้องอยู่ในรูปแบบ #RRGGBB')
    .optional();

const optionalImageUrl = (label: string) =>
    z
        .string()
        .trim()
        .max(NEWS_LIMITS.url, `${label}ยาวเกิน ${NEWS_LIMITS.url} ตัวอักษร`)
        .refine((value) => !value || isHttpUrl(value), `${label}ต้องขึ้นต้นด้วย http:// หรือ https://`)
        .optional();

const newsTypeSchema = z
    .unknown()
    .transform((value): NewsType => normalizeNewsType(value))
    .optional()
    .transform((value): NewsType => value ?? 'general');

const newsMentionTypeSchema = z
    .unknown()
    .transform((value): NewsMentionType => normalizeNewsMentionType(value))
    .optional()
    .transform((value): NewsMentionType => value ?? 'none');

const newsCoreFields = {
    type: newsTypeSchema,
    channelId: optionalChannelId,
    mentionType: newsMentionTypeSchema,
    mentionRoleId: optionalRoleId,
    title: z
        .string({ error: 'Title and content are required' })
        .trim()
        .min(1, 'Title and content are required')
        .max(NEWS_LIMITS.title, `หัวข้อยาวเกิน ${NEWS_LIMITS.title} ตัวอักษร`),
    content: z
        .string({ error: 'Title and content are required' })
        .trim()
        .min(1, 'Title and content are required')
        .max(NEWS_LIMITS.content, `เนื้อหายาวเกิน ${NEWS_LIMITS.content} ตัวอักษร`),
    color: optionalColor,
    footer: z.string().trim().max(NEWS_LIMITS.footer, `ข้อความท้ายยาวเกิน ${NEWS_LIMITS.footer} ตัวอักษร`).optional(),
    authorName: z.string().trim().max(NEWS_LIMITS.authorName, `ชื่อผู้ประกาศยาวเกิน ${NEWS_LIMITS.authorName} ตัวอักษร`).optional(),
    imageUrl: optionalImageUrl('ลิงก์รูปภาพ'),
    thumbnailUrl: optionalImageUrl('ลิงก์รูปย่อ'),
    pinMessage: z.boolean().optional(),
    crosspost: z.boolean().optional(),
};

function refineMentionRole(data: { mentionType?: NewsMentionType; mentionRoleId?: string | null }, ctx: z.RefinementCtx): void {
    if (data.mentionType === 'role' && !data.mentionRoleId) {
        ctx.addIssue({ code: 'custom', path: ['mentionRoleId'], message: 'กรุณาเลือกยศที่ต้องการแท็ก' });
    }
}

export const newsSchema = z.object(newsCoreFields).superRefine(refineMentionRole);
export type NewsInput = z.input<typeof newsSchema>;
export type NewsData = z.output<typeof newsSchema>;

export const saveNewsPostSchema = z
    .object({
        ...newsCoreFields,
        status: z.enum(['DRAFT', 'SCHEDULED']).default('DRAFT'),
        scheduledAt: z.union([z.string().trim(), z.null()]).optional(),
    })
    .superRefine((data, ctx) => {
        refineMentionRole(data, ctx);
        if (data.status === 'SCHEDULED' && !data.scheduledAt) {
            ctx.addIssue({ code: 'custom', path: ['scheduledAt'], message: 'กรุณาระบุวันและเวลาที่ต้องการส่ง' });
        }
    });
export type SaveNewsPostInput = z.input<typeof saveNewsPostSchema>;
export type SaveNewsPostData = z.output<typeof saveNewsPostSchema>;

export const updateNewsPostSchema = z
    .object({
        type: z.enum(NEWS_TYPES).optional(),
        channelId: optionalChannelId,
        mentionType: z.enum(NEWS_MENTION_TYPES).optional(),
        mentionRoleId: optionalRoleId,
        title: z.string().trim().min(1, 'กรุณากรอกหัวข้อประกาศ').max(NEWS_LIMITS.title).optional(),
        content: z.string().trim().min(1, 'กรุณากรอกเนื้อหาประกาศ').max(NEWS_LIMITS.content).optional(),
        color: optionalColor,
        footer: z.string().trim().max(NEWS_LIMITS.footer).optional(),
        authorName: z.string().trim().max(NEWS_LIMITS.authorName).optional(),
        imageUrl: optionalImageUrl('ลิงก์รูปภาพ'),
        thumbnailUrl: optionalImageUrl('ลิงก์รูปย่อ'),
        pinMessage: z.boolean().optional(),
        crosspost: z.boolean().optional(),
        status: z.enum(['DRAFT', 'SCHEDULED']).optional(),
        scheduledAt: z.union([z.string().trim(), z.null()]).optional(),
    })
    .refine((obj) => Object.keys(obj).length > 0, 'ต้องระบุข้อมูลที่ต้องการแก้ไขอย่างน้อย 1 ฟิลด์')
    .superRefine(refineMentionRole);
export type UpdateNewsPostInput = z.input<typeof updateNewsPostSchema>;
export type UpdateNewsPostData = z.output<typeof updateNewsPostSchema>;

export const deleteNewsPostSchema = z.object({
    deleteDiscordMessage: z.boolean().optional(),
});
export type DeleteNewsPostInput = z.input<typeof deleteNewsPostSchema>;

export const newsListQuerySchema = z.object({
    status: z.enum(['ALL', ...NEWS_STATUSES]).default('ALL'),
    q: optionalText(100),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(NEWS_LIMITS.pageSize),
});
export type NewsListQuery = z.input<typeof newsListQuerySchema>;

export const newsTemplateSchema = z
    .object({
        id: z.number().int().positive().optional(),
        name: z
            .string({ error: 'กรุณากรอกชื่อเทมเพลต' })
            .trim()
            .min(1, 'กรุณากรอกชื่อเทมเพลต')
            .max(NEWS_LIMITS.templateName, `ชื่อเทมเพลตยาวเกิน ${NEWS_LIMITS.templateName} ตัวอักษร`),
        type: newsTypeSchema,
        channelId: optionalChannelId,
        mentionType: newsMentionTypeSchema,
        mentionRoleId: optionalRoleId,
        title: z.string().trim().max(NEWS_LIMITS.title).optional(),
        content: z.string().trim().max(NEWS_LIMITS.content).optional(),
        color: optionalColor,
        footer: z.string().trim().max(NEWS_LIMITS.footer).optional(),
        authorName: z.string().trim().max(NEWS_LIMITS.authorName).optional(),
        imageUrl: optionalImageUrl('ลิงก์รูปภาพ'),
        thumbnailUrl: optionalImageUrl('ลิงก์รูปย่อ'),
        pinMessage: z.boolean().optional(),
        crosspost: z.boolean().optional(),
    })
    .superRefine(refineMentionRole);
export type SaveNewsTemplateInput = z.input<typeof newsTemplateSchema>;
export type SaveNewsTemplateData = z.output<typeof newsTemplateSchema>;

export interface NewsPostDto {
    id: number;
    guildId: string;
    status: NewsStatus;
    type: NewsType;
    channelId: string;
    messageId: string | null;
    mentionType: NewsMentionType;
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
    scheduledAt: string | null;
    sentAt: string | null;
    lastError: string | null;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
}

export interface NewsListResponse {
    items: NewsPostDto[];
    total: number;
    page: number;
    pageSize: number;
    defaultChannelId: string;
    summary: {
        sent: number;
        scheduled: number;
        draft: number;
        failed: number;
    };
}

export interface SendNewsResponse {
    success: true;
    message: string;
    post: NewsPostDto;
    warning?: string | null;
}

export interface NewsTemplateDto {
    id: number;
    guildId: string;
    name: string;
    type: NewsType;
    channelId: string;
    mentionType: NewsMentionType;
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
    createdAt: string;
    updatedAt: string;
}

export interface NewsTemplatesResponse {
    templates: NewsTemplateDto[];
}
