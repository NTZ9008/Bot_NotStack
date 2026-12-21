import { z } from 'zod';
import { passwordSchema, ROLES, usernameSchema, type PublicUser, type UserRole } from './auth';
import { optionalBoolean, optionalDate, optionalId, optionalText, type CursorPage } from './common';

// ==========================================
// 👥 USERS — จัดการผู้ใช้ Dashboard (ADMIN)
// ==========================================
export interface AdminUser extends PublicUser {
    failedLogins: number;
    activeSessions: number;
    isSelf: boolean;
}

const displayNameInput = z
    .unknown()
    .transform((value) => (typeof value === 'string' ? value.trim().slice(0, 64) || null : null))
    .optional()
    .transform((value) => value ?? null);

export const createUserSchema = z.object({
    username: usernameSchema,
    password: passwordSchema,
    role: z.enum(ROLES, { error: 'role ไม่ถูกต้อง' }).default('USER'),
    displayName: displayNameInput,
});
export type CreateUserInput = z.input<typeof createUserSchema>;

// แก้ได้ทีละหลายฟิลด์ — ตรวจค่าและกฎ "ห้ามแก้ตัวเอง" ต่อที่ service (ลำดับข้อความ error เหมือนเดิม)
export interface UpdateUserInput {
    role?: UserRole;
    isActive?: boolean;
    displayName?: string;
    username?: string;
    password?: string;
    unlock?: boolean;
}

export interface RevokeSessionsResponse {
    success: true;
    revoked: number;
}

// ==========================================
// 📜 AUDIT LOGS — การกระทำบน Dashboard
// ==========================================
export interface AuditLogItem {
    id: number;
    // เซิร์ฟเวอร์ที่ถูกแก้ (null = ระบบ login / จัดการผู้ใช้)
    guildId: string | null;
    actorId: number | null;
    actorName: string | null;
    action: string;
    targetType: string | null;
    targetId: string | null;
    success: boolean;
    metadata: unknown;
    ip: string | null;
    userAgent: string | null;
    createdAt: string;
}
export type AuditLogPage = CursorPage<AuditLogItem>;

export const auditLogQuerySchema = z.object({
    action: optionalText(100),
    actorId: optionalId,
    q: optionalText(100),
    success: optionalBoolean,
    from: optionalDate,
    to: optionalDate,
    cursor: optionalId,
    limit: optionalId.transform((value) => Math.min(value ?? 50, 200)),
});
export type AuditLogQuery = z.output<typeof auditLogQuerySchema>;

export const AUDIT_ACTION_LABELS: Record<string, string> = {
    'auth.login': 'เข้าสู่ระบบ',
    'auth.login_failed': 'เข้าสู่ระบบไม่สำเร็จ',
    'auth.logout': 'ออกจากระบบ',
    'auth.logout_all': 'ออกจากระบบทุกอุปกรณ์',
    'auth.account_locked': 'บัญชีถูกล็อก',
    'auth.refresh_reuse_detected': 'ตรวจพบ session ถูกขโมย/ใช้ซ้ำ',
    'auth.password_change': 'เปลี่ยนรหัสผ่าน',
    'auth.discord_register': 'สมัครผ่าน Discord',
    'auth.discord_link': 'เชื่อมต่อ Discord',
    'auth.discord_unlink': 'ยกเลิกเชื่อมต่อ Discord',
    'user.create': 'เพิ่มผู้ใช้',
    'user.update': 'แก้ไขผู้ใช้',
    'user.delete': 'ลบผู้ใช้',
    'user.sessions_revoke': 'บังคับออกจากระบบ',
    'config.update': 'แก้ไข Configuration',
    'news.send': 'ส่งประกาศข่าว',
    'news.draft_create': 'สร้างฉบับร่าง/ตั้งเวลาประกาศ',
    'news.update': 'แก้ไขประกาศข่าว',
    'news.delete': 'ลบประกาศข่าว',
    'news.template_save': 'บันทึกเทมเพลตประกาศ',
    'news.template_delete': 'ลบเทมเพลตประกาศ',
    'room_access.change': 'สิทธิ์เข้าห้อง',
    'pr_bot.update': 'ตั้งค่า PR Bot',
    'pr_bot.secret_rotate': 'สร้าง Webhook Secret ใหม่',
    'room_access.room_add': 'เพิ่มห้อง Room Access',
    'room_access.room_remove': 'เอาห้องออกจาก Room Access',
    'jira.settings_update': 'ตั้งค่า Jira card',
    'jira.panel_send': 'ส่งแผงเปิด Jira card',
    'jira.ticket_close': 'ปิดห้อง Jira card',
    'fund.topic_create': 'สร้างหัวข้อเก็บเงิน',
    'fund.topic_update': 'แก้ไขหัวข้อเก็บเงิน',
    'fund.topic_delete': 'ลบหัวข้อเก็บเงิน',
    'fund.member_add': 'เพิ่มคนในหัวข้อเก็บเงิน',
    'fund.member_update': 'แก้ไขยอดสมาชิก',
    'fund.member_remove': 'ลบคนออกจากหัวข้อเก็บเงิน',
    'fund.payment_add': 'บันทึกการรับเงิน',
    'fund.payment_batch': 'บันทึกการรับเงินเป็นกลุ่ม',
    'fund.payment_update': 'แก้ไขรายการรับเงิน',
    'fund.payment_delete': 'ลบรายการรับเงิน',
    'fund.report_send': 'ส่งรายงานการเก็บเงิน',
    'weather.settings_update': 'ตั้งค่ารายงานสภาพอากาศ',
    'weather.test_send': 'ส่งรายงานสภาพอากาศทดสอบ',
    'welcome.card_create': 'สร้างการ์ดต้อนรับ',
    'welcome.card_update': 'แก้ไขการ์ดต้อนรับ',
    'welcome.card_delete': 'ลบการ์ดต้อนรับ',
    'welcome.test_send': 'ส่งการ์ดต้อนรับทดสอบ',
    'welcome.asset_upload': 'อัปโหลดรูปพื้นหลัง',
    'welcome.asset_rename': 'เปลี่ยนชื่อรูปพื้นหลัง',
    'welcome.asset_delete': 'ลบรูปพื้นหลัง',
    'rank.theme_update': 'แก้ไขธีมการ์ด Rank',
    'rank.my_card_update': 'แต่งการ์ด Rank ของตัวเอง',
    'rank.my_card_reset': 'รีเซ็ตการ์ด Rank ของตัวเอง',
    'rank.level_up_update': 'ตั้งค่าประกาศเลเวลอัป / ยศรางวัล',
    'rank.rewards_sync': 'ปรับยศรางวัลให้สมาชิกเดิม',
    'custom_summary.export_pdf': 'ส่งออกรายงานสรุปเป็น PDF',
    'custom_summary.export_csv': 'ส่งออกรายงานสรุปเป็น CSV',
    'custom_summary.send_discord': 'ส่งรายงานสรุปเข้าห้อง Discord',
    'plugin.install': 'ติดตั้งปลั๊กอิน',
    'plugin.uninstall': 'ถอนการติดตั้งปลั๊กอิน',
    'uptime.target_create': 'เพิ่มรายการตรวจสอบ Uptime',
    'uptime.target_update': 'แก้ไขรายการตรวจสอบ Uptime',
    'uptime.target_delete': 'ลบรายการตรวจสอบ Uptime',
    'uptime.target_check': 'สั่งตรวจสอบสถานะทันที',
    'reminder.create': 'สร้างรายการแจ้งเตือนตามเวลา',
    'reminder.update': 'แก้ไขรายการแจ้งเตือนตามเวลา',
    'reminder.delete': 'ลบรายการแจ้งเตือนตามเวลา',
    'reminder.test_send': 'ทดสอบส่งแจ้งเตือนตามเวลา',
    'reaction_roles.panel_create': 'สร้างแผงรับยศ',
    'reaction_roles.panel_update': 'แก้ไขแผงรับยศ',
    'reaction_roles.panel_delete': 'ลบแผงรับยศ',
    'reaction_roles.panel_publish': 'ส่ง/อัปเดตแผงรับยศเข้า Discord',
    'reaction_roles.item_create': 'เพิ่มยศในแผงรับยศ',
    'reaction_roles.item_update': 'แก้ไขยศในแผงรับยศ',
    'reaction_roles.item_delete': 'ลบยศออกจากแผงรับยศ',
    'tickets.config_update': 'ตั้งค่าระบบ Ticket',
    'tickets.panel_publish': 'ส่ง/อัปเดตแผงเปิด Ticket เข้า Discord',
    'tickets.ticket_close': 'ปิดห้อง Ticket จาก Dashboard',
    'pm25.monitor_create': 'เพิ่มพื้นที่ติดตามฝุ่น PM2.5',
    'pm25.monitor_update': 'แก้ไขพื้นที่ติดตามฝุ่น PM2.5',
    'pm25.monitor_delete': 'ลบพื้นที่ติดตามฝุ่น PM2.5',
    'pm25.monitor_check': 'สั่งตรวจค่าฝุ่น PM2.5 ทันที',
    'pm25.test_alert': 'ทดสอบส่งแจ้งเตือนฝุ่น PM2.5',
};

export const AUDIT_GROUP_LABELS: Record<string, string> = {
    auth: 'การเข้าสู่ระบบ',
    user: 'จัดการผู้ใช้',
    config: 'Configuration',
    news: 'ประกาศข่าว',
    room_access: 'Room Access',
    voice_guard: 'Voice Guard',
    log_settings: 'Log Management',
    pr_bot: 'PR Bot',
    grafana: 'Grafana Alert',
    jira: 'เปิด Jira card',
    welcome: 'Welcome Announcement',
    weather: 'Weather',
    rank: 'การ์ด Rank & เลเวลอัป',
    fund: 'เก็บเงินตามเป้า',
    custom_summary: 'สร้างรายงานสรุป (Custom Summary)',
    plugin: 'ปลั๊กอิน',
    uptime: 'ตรวจสอบสถานะเว็บ & API',
    reminder: 'แจ้งเตือนและนัดหมายตามเวลา',
    reaction_roles: 'รับยศด้วยปุ่มกด & เมนูเลือก',
    tickets: 'ระบบเปิด Ticket แจ้งปัญหา',
    pm25: 'ติดตามฝุ่น PM2.5',
};

export function auditLabel(action: string): string {
    if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
    const group = action.split('.')[0] ?? action;
    return AUDIT_GROUP_LABELS[group] ?? action;
}

// ==========================================
// 🛰️ ACTIVITY — เหตุการณ์ในเซิร์ฟเวอร์ Discord (กราฟหน้า Overview + ตาราง Activity Log)
// ==========================================
export interface ActivityItem {
    id: number;
    eventKey: string;
    guildId: string | null;
    userId: string | null;
    userName: string | null;
    isBot: boolean;
    channelId: string | null;
    channelName: string | null;
    executorId: string | null;
    executorName: string | null;
    summary: string | null;
    metadata: ActivityMetadata | null;
    createdAt: string;
    label: string;
    group: string;
}
export type ActivityPage = CursorPage<ActivityItem>;

export interface ActivityMetadata {
    fields?: { name: string; value: string }[];
    [key: string]: unknown;
}

export const ACTIVITY_INTERVALS = ['hour', 'day'] as const;
export type ActivityInterval = (typeof ACTIVITY_INTERVALS)[number];

// ช่วงเวลาที่จะดู — ไม่ระบุ = 7 วันล่าสุด (คำนวณต่อที่ service)
const rangeQuery = {
    from: optionalDate,
    to: optionalDate,
    interval: z
        .unknown()
        .transform((value) => (value === 'hour' || value === 'day' ? value : undefined))
        .optional(),
    includeBots: z
        .unknown()
        .transform((value) => value === 'true')
        .optional()
        .transform((value) => value ?? false),
};

export const activityStatsQuerySchema = z.object({
    ...rangeQuery,
    hours: z.coerce.number().int().min(1).max(8760).optional(),
    fresh: z
        .unknown()
        .transform((value) => value === 'true')
        .optional(),
    tz: optionalText(64),
    limit: optionalId.transform((value) => Math.min(value ?? 10, 50)),
});
export type ActivityStatsQuery = z.output<typeof activityStatsQuerySchema>;

const snowflakeQuery = z
    .unknown()
    .transform((value) => (typeof value === 'string' && /^\d{5,25}$/.test(value) ? value : undefined))
    .optional();

export const activityQuerySchema = z.object({
    ...rangeQuery,
    // eventKey รับได้หลายค่า คั่นด้วย , (เช่น voiceJoin,voiceLeave)
    eventKey: z
        .unknown()
        .transform((value) =>
            typeof value === 'string' && value
                ? value
                      .split(',')
                      .map((key) => key.trim())
                      .filter(Boolean)
                      .slice(0, 50)
                : undefined,
        )
        .optional(),
    userId: snowflakeQuery,
    channelId: snowflakeQuery,
    executorId: snowflakeQuery,
    q: optionalText(100),
    cursor: optionalId,
    limit: optionalId.transform((value) => Math.min(value ?? 50, 200)),
});
export type ActivityQuery = z.output<typeof activityQuerySchema>;

export const ACTIVITY_INSPECT_KINDS = ['bucket', 'user', 'channel', 'event', 'metric'] as const;
export type ActivityInspectKind = (typeof ACTIVITY_INSPECT_KINDS)[number];

export const ACTIVITY_INSPECT_METRICS = ['activeUsers', 'messages', 'voice', 'memberChange'] as const;
export type ActivityInspectMetric = (typeof ACTIVITY_INSPECT_METRICS)[number];

export const activityInspectQuerySchema = z.object({
    ...rangeQuery,
    kind: z.enum(ACTIVITY_INSPECT_KINDS),
    tz: optionalText(64),
    userId: snowflakeQuery,
    channelId: snowflakeQuery,
    executorId: snowflakeQuery,
    eventKey: z
        .unknown()
        .transform((value) =>
            typeof value === 'string' && value
                ? value
                      .split(',')
                      .map((key) => key.trim())
                      .filter(Boolean)
                      .slice(0, 50)
                : undefined,
        )
        .optional(),
    metric: z.enum(ACTIVITY_INSPECT_METRICS).optional(),
    limit: optionalId.transform((value) => Math.min(value ?? 12, 50)),
});
export type ActivityInspectQuery = z.output<typeof activityInspectQuerySchema>;

export type ActivityVoiceSessionEndReason = 'left' | 'switched' | 'moved' | 'disconnected' | 'ongoing';

export interface ActivityInspectVoiceSession {
    userId: string;
    userName: string;
    channelId: string | null;
    channelName: string;
    startedAt: string;
    endedAt: string;
    durationMinutes: number;
    endReason: ActivityVoiceSessionEndReason;
}

export interface ActivityInspectMemberContext {
    userId: string;
    displayName: string;
    username: string | null;
    avatarUrl: string | null;
    isBot: boolean;
    inGuild: boolean;
    joinedAt: string | null;
    presenceStatus: 'online' | 'idle' | 'dnd' | 'offline' | null;
    roles: { id: string; name: string; color: string | null }[];
}

export interface ActivityInspectChannelContext {
    channelId: string;
    name: string;
    type: string;
    categoryName: string | null;
    activeMembersNow: number;
}

export interface ActivityInspectTopUser extends ActivityTopUser {
    voiceMinutes: number;
}

export interface ActivityInspectTopChannel {
    channelId: string;
    channelName: string;
    total: number;
    uniqueUsers: number;
    voiceMinutes: number;
}

export interface ActivityInspectExecutor {
    executorId: string;
    executorName: string;
    total: number;
}

export interface ActivityInspectResponse {
    kind: ActivityInspectKind;
    range: { from: string; to: string; interval: ActivityInterval; timeZone: string; includeBots: boolean };
    summary: {
        totalEvents: number;
        previousPeriodEvents: number | null;
        serverTotalEvents: number;
        uniqueUsers: number;
        uniqueChannels: number;
        uniqueExecutors: number;
        messages: number;
        commands: number;
        voiceJoins: number;
        voiceLeaves: number;
        voiceMinutes: number;
        voiceSessions: number;
        avgVoiceSessionMinutes: number;
        longestVoiceSessionMinutes: number;
        serverJoin: number;
        serverLeave: number;
        firstEventAt: string | null;
        lastEventAt: string | null;
        peakBucketLabel: string | null;
        peakBucketCount: number;
    };
    labels: string[];
    series: number[];
    hourlyDistribution: number[];
    breakdown: { eventKey: string; label: string; group: string; total: number }[];
    topUsers: ActivityInspectTopUser[];
    topChannels: ActivityInspectTopChannel[];
    topExecutors: ActivityInspectExecutor[];
    voiceSessions: ActivityInspectVoiceSession[];
    memberContext?: ActivityInspectMemberContext | null;
    channelContext?: ActivityInspectChannelContext | null;
}

export interface ActivityTopUser {
    userId: string;
    userName: string;
    isBot: boolean;
    total: number;
    messages: number;
    voiceJoins: number;
    commands: number;
    lastSeen: string;
    avatarUrl?: string | null;
}

export interface ActivityStats {
    range: { from: string; to: string; interval: ActivityInterval; timeZone: string; includeBots: boolean };
    labels: string[];
    datasets: {
        serverJoin: number[];
        serverLeave: number[];
        voiceJoin: number[];
        voiceLeave: number[];
        total: number[];
    };
    summary: {
        totalEvents: number;
        serverJoin: number;
        serverLeave: number;
        voiceJoin: number;
        voiceLeave: number;
        messages: number;
        activeUsers: number;
        voiceMinutes: number;
    };
    topUsers: ActivityTopUser[];
    topVoiceChannels: { channelId: string; channelName: string; joins: number; members: number }[];
    topVoiceUsers: { userId: string; userName: string; minutes: number; sessions: number }[];
    voiceChannelMinutes: { channelId: string; channelName: string; minutes: number }[];
    breakdown: { eventKey: string; label: string; group: string; total: number }[];
    truncated: boolean;
}

export interface ActivityEventType {
    key: string;
    label: string;
    group: string;
}

export interface ActivityMeta {
    total: number;
    since: string | null;
    retentionDays: number;
    enabled: boolean;
    eventTypes: ActivityEventType[];
}
