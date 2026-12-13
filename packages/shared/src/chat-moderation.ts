import { z } from 'zod';
import { SNOWFLAKE_RE } from './common';

// ==========================================
// 🛡️ CHAT MODERATION & AUTO-REPLY — ตั้งค่าต่อเซิร์ฟเวอร์ (เก็บในตาราง config ใต้ key CHAT_MODERATION_SETTINGS)
// ==========================================

export const CHAT_MODERATION_CONFIG_KEY = 'CHAT_MODERATION_SETTINGS';

export const ANTI_SPAM_ACTIONS = ['delete', 'timeout'] as const;
export type AntiSpamAction = (typeof ANTI_SPAM_ACTIONS)[number];

export const AUTO_REPLY_MATCH_TYPES = ['exact', 'contains'] as const;
export type AutoReplyMatchType = (typeof AUTO_REPLY_MATCH_TYPES)[number];

export const CHAT_MODERATION_LIMITS = {
    minSpamLimit: 2,
    maxSpamLimit: 20,
    minSpamWindowSeconds: 2,
    maxSpamWindowSeconds: 60,
    minTimeoutMinutes: 1,
    maxTimeoutMinutes: 60,
    maxExemptRoles: 20,
    maxWordListItems: 100,
    maxWordLength: 60,
    maxAutoReplies: 30,
    maxTriggerLength: 100,
    maxResponseLength: 500,
} as const;

const wordListSchema = z
    .array(z.string().trim().min(1).max(CHAT_MODERATION_LIMITS.maxWordLength))
    .max(CHAT_MODERATION_LIMITS.maxWordListItems)
    .transform((items) => [...new Set(items.map((w) => w.toLowerCase()))]);

const roleIdListSchema = z
    .array(z.string().trim().regex(SNOWFLAKE_RE, 'Role ID ไม่ถูกต้อง'))
    .max(CHAT_MODERATION_LIMITS.maxExemptRoles)
    .transform((items) => [...new Set(items)]);

export const autoReplyRuleSchema = z.object({
    id: z.string().trim().min(1).max(64),
    trigger: z.string().trim().min(1, 'กรุณากรอกคำกระตุ้น').max(CHAT_MODERATION_LIMITS.maxTriggerLength, 'คำกระตุ้นยาวเกินกำหนด'),
    matchType: z.enum(AUTO_REPLY_MATCH_TYPES).default('contains'),
    response: z.string().trim().min(1, 'กรุณากรอกข้อความตอบกลับ').max(CHAT_MODERATION_LIMITS.maxResponseLength, 'ข้อความตอบกลับยาวเกินกำหนด'),
    enabled: z.boolean().default(true),
});

export type AutoReplyRule = z.infer<typeof autoReplyRuleSchema>;

export const chatModerationSettingsSchema = z.object({
    antiSpam: z.object({
        limit: z.number().int().min(CHAT_MODERATION_LIMITS.minSpamLimit).max(CHAT_MODERATION_LIMITS.maxSpamLimit).default(6),
        windowSeconds: z.number().int().min(CHAT_MODERATION_LIMITS.minSpamWindowSeconds).max(CHAT_MODERATION_LIMITS.maxSpamWindowSeconds).default(5),
        action: z.enum(ANTI_SPAM_ACTIONS).default('delete'),
        timeoutMinutes: z.number().int().min(CHAT_MODERATION_LIMITS.minTimeoutMinutes).max(CHAT_MODERATION_LIMITS.maxTimeoutMinutes).default(5),
        exemptRoleIds: roleIdListSchema.default([]),
    }),
    badWords: z.object({
        extraHardWords: wordListSchema.default([]),
        extraSuspiciousWords: wordListSchema.default([]),
        allowedWords: wordListSchema.default([]),
        exemptRoleIds: roleIdListSchema.default([]),
    }),
    autoReplies: z.array(autoReplyRuleSchema).max(CHAT_MODERATION_LIMITS.maxAutoReplies).default([]),
    useDefaultAutoReplies: z.boolean().default(true),
});

export type ChatModerationSettings = z.infer<typeof chatModerationSettingsSchema>;

export function defaultChatModerationSettings(): ChatModerationSettings {
    return {
        antiSpam: {
            limit: 6,
            windowSeconds: 5,
            action: 'delete',
            timeoutMinutes: 5,
            exemptRoleIds: [],
        },
        badWords: {
            extraHardWords: [],
            extraSuspiciousWords: [],
            allowedWords: [],
            exemptRoleIds: [],
        },
        autoReplies: [],
        useDefaultAutoReplies: true,
    };
}

export function normalizeChatModerationSettings(raw: unknown): ChatModerationSettings {
    const parsed = chatModerationSettingsSchema.safeParse(raw);
    return parsed.success ? parsed.data : defaultChatModerationSettings();
}
