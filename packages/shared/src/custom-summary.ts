import { z } from 'zod';
import { SNOWFLAKE_RE, optionalDate, optionalText } from './common';
import type { PluginId } from './plugins';

function sanitizeCsvCell(value: unknown): string {
    const raw = String(value ?? '');
    const noControls = raw.replace(/[\r\n\0]/g, ' ');
    return /^[=+\-@]/.test(noControls) ? `'${noControls}` : noControls;
}

// ==========================================
// 📊 CUSTOM LOG SUMMARY & REPORT BUILDER
// ประเภทข้อมูลและ Schema ที่ใช้ร่วมกันระหว่าง Backend และ Frontend
// ==========================================

export const CUSTOM_SUMMARY_CORE_MODULES = ['voice', 'messages', 'server'] as const;
export const CUSTOM_SUMMARY_PLUGIN_MODULES = ['githubPr', 'devops'] as const;
export const CUSTOM_SUMMARY_MODULES = [...CUSTOM_SUMMARY_CORE_MODULES, ...CUSTOM_SUMMARY_PLUGIN_MODULES] as const;
export type CustomSummaryModule = (typeof CUSTOM_SUMMARY_MODULES)[number];

/** กรองโมดูลรายงานให้เหลือเฉพาะ Core และปลั๊กอินที่ติดตั้งจริงในเซิร์ฟเวอร์ */
export function filterActiveSummaryModules(modules: readonly CustomSummaryModule[], installedPlugins?: readonly PluginId[]): CustomSummaryModule[] {
    if (!installedPlugins) return [...modules];
    const set = new Set<PluginId>(installedPlugins);
    const hasPr = set.has('github-pr');
    const hasDevops = set.has('grafana-alert') || set.has('jira-card');
    return modules.filter((mod) => {
        if (mod === 'githubPr') return hasPr;
        if (mod === 'devops') return hasDevops;
        return true;
    });
}

export const CUSTOM_SUMMARY_CHANNEL_GROUPS = ['text', 'voice', 'devops'] as const;
export type CustomSummaryChannelGroup = (typeof CUSTOM_SUMMARY_CHANNEL_GROUPS)[number];

export const CUSTOM_SUMMARY_PDF_THEMES = ['dark', 'light'] as const;
export type CustomSummaryPdfTheme = (typeof CUSTOM_SUMMARY_PDF_THEMES)[number];

export const CUSTOM_SUMMARY_DETAIL_MODES = ['executive', 'detailed'] as const;
export type CustomSummaryDetailMode = (typeof CUSTOM_SUMMARY_DETAIL_MODES)[number];

export const CUSTOM_SUMMARY_SEND_FORMATS = ['both', 'embed', 'pdf'] as const;
export type CustomSummarySendFormat = (typeof CUSTOM_SUMMARY_SEND_FORMATS)[number];

export interface CustomSummaryChannelOption {
    id: string;
    name: string;
    category: string;
    group: CustomSummaryChannelGroup;
    isVoice: boolean;
    isDevops: boolean;
    devopsTags: ('pr' | 'grafana' | 'jira')[];
    historicalOnly?: boolean;
}

const channelIdListSchema = z.array(z.string().trim().regex(SNOWFLAKE_RE, 'รูปแบบ Channel ID ไม่ถูกต้อง')).max(300, 'เลือกห้องได้สูงสุด 300 ห้อง').default([]);

const rawModuleSchema = z.enum([...CUSTOM_SUMMARY_MODULES, 'devopsOther'] as const);

const modulesSchema = z
    .array(rawModuleSchema)
    .min(1, 'กรุณาเลือกประเภทกิจกรรมอย่างน้อย 1 รายการ')
    .transform((items): CustomSummaryModule[] => {
        const expanded: CustomSummaryModule[] = [];
        for (const item of items) {
            if (item === 'devopsOther') expanded.push('server', 'devops');
            else expanded.push(item);
        }
        return [...new Set(expanded)];
    })
    .default([...CUSTOM_SUMMARY_MODULES]);

const optionalSnowflake = z
    .unknown()
    .transform((value) => (typeof value === 'string' && SNOWFLAKE_RE.test(value.trim()) ? value.trim() : undefined))
    .optional();

export const customSummaryRequestSchema = z
    .object({
        from: optionalDate,
        to: optionalDate,
        hours: z.coerce.number().int().min(1).max(8760).optional(),
        interval: z.enum(['auto', 'hour', 'day']).default('auto'),
        channelIds: channelIdListSchema,
        modules: modulesSchema,
        userId: optionalSnowflake,
        userQuery: optionalText(100),
        includeBots: z.boolean().default(false),
        includeDetailedLogs: z.boolean().default(true),
        detailedLogLimit: z.coerce.number().int().min(10).max(500).default(200),
    })
    .refine((data) => !(data.from && data.to && data.from.getTime() > data.to.getTime()), {
        message: 'วันเวลาเริ่มต้นต้องไม่มากกว่าวันเวลาสิ้นสุด',
    });

export type CustomSummaryRequestInput = z.input<typeof customSummaryRequestSchema>;
export type CustomSummaryRequest = z.output<typeof customSummaryRequestSchema>;

export const customSummaryPdfRequestSchema = customSummaryRequestSchema.extend({
    title: z
        .string({ error: 'กรุณาระบุชื่อหัวข้อรายงาน' })
        .trim()
        .min(1, 'กรุณาระบุชื่อหัวข้อรายงาน')
        .max(160, 'ชื่อหัวข้อรายงานต้องไม่เกิน 160 ตัวอักษร')
        .default('รายงานสรุปกิจกรรมเซิร์ฟเวอร์'),
    theme: z.enum(CUSTOM_SUMMARY_PDF_THEMES).default('dark'),
    detailMode: z.enum(CUSTOM_SUMMARY_DETAIL_MODES).default('executive'),
    maskIds: z.boolean().default(false),
});

export type CustomSummaryPdfRequestInput = z.input<typeof customSummaryPdfRequestSchema>;
export type CustomSummaryPdfRequest = z.output<typeof customSummaryPdfRequestSchema>;

export const customSummaryCsvRequestSchema = customSummaryRequestSchema.extend({
    title: z
        .string({ error: 'กรุณาระบุชื่อหัวข้อรายงาน' })
        .trim()
        .min(1, 'กรุณาระบุชื่อหัวข้อรายงาน')
        .max(160, 'ชื่อหัวข้อรายงานต้องไม่เกิน 160 ตัวอักษร')
        .default('รายงานสรุปกิจกรรมเซิร์ฟเวอร์'),
    maskIds: z.boolean().default(false),
});

export type CustomSummaryCsvRequestInput = z.input<typeof customSummaryCsvRequestSchema>;
export type CustomSummaryCsvRequest = z.output<typeof customSummaryCsvRequestSchema>;

export const customSummarySendDiscordSchema = customSummaryPdfRequestSchema.extend({
    targetChannelId: z.string({ error: 'กรุณาเลือกห้องปลายทาง' }).trim().regex(SNOWFLAKE_RE, 'กรุณาเลือกห้องปลายทาง'),
    format: z.enum(CUSTOM_SUMMARY_SEND_FORMATS).default('both'),
});

export type CustomSummarySendDiscordInput = z.input<typeof customSummarySendDiscordSchema>;
export type CustomSummarySendDiscordRequest = z.output<typeof customSummarySendDiscordSchema>;

export interface CustomSummarySendDiscordResponse {
    success: true;
    channelId: string;
    channelName: string;
    messageId: string;
    format: CustomSummarySendFormat;
}

export interface CustomSummaryVoiceKpi {
    totalSeconds: number;
    totalMinutes: number;
    joins: number;
    leaves: number;
    switches: number;
    sessions: number;
    avgSessionMinutes: number;
    activeAtCutoffCount: number;
}

export interface CustomSummaryMessagesKpi {
    totalSent: number;
    deleted: number;
    edited: number;
    busiestChannel: { channelId: string; channelName: string; count: number } | null;
}

export interface CustomSummaryGithubPrKpi {
    totalNotifications: number;
    openedOrUpdated: number;
    merged: number;
    closed: number;
    mergeRatePercent: number;
    uniquePrCount: number;
}

export interface CustomSummaryServerKpi {
    memberJoin: number;
    memberLeave: number;
    netMembers: number;
    commandsUsed: number;
}

export interface CustomSummaryDevopsKpi {
    grafanaSent: number;
    grafanaFiring: number;
    grafanaResolved: number;
    jiraCreated: number;
    jiraIssueCreated: number;
    jiraClosed: number;
}

export interface CustomSummaryTimelinePoint {
    bucket: string;
    label: string;
    messages: number;
    voiceJoins: number;
    voiceLeaves: number;
    voiceMinutes: number;
    prSent: number;
    prMerged: number;
    prClosed: number;
    grafanaAlerts: number;
    jiraCards: number;
    memberJoin: number;
    memberLeave: number;
}

export interface CustomSummaryVoiceChannelRow {
    channelId: string;
    channelName: string;
    totalSeconds: number;
    totalMinutes: number;
    joins: number;
    leaves: number;
    sessions: number;
    avgSessionMinutes: number;
    uniqueUsers: number;
    activeAtCutoffCount: number;
}

export interface CustomSummaryPrRepoRow {
    repoFullName: string;
    channelId: string;
    channelName: string;
    sent: number;
    merged: number;
    closed: number;
    total: number;
}

export interface CustomSummaryPrChannelRow {
    channelId: string;
    channelName: string;
    sent: number;
    merged: number;
    closed: number;
    total: number;
}

export interface CustomSummaryChannelRow {
    channelId: string;
    channelName: string;
    kind: CustomSummaryChannelGroup;
    messages: number;
    voiceSeconds: number;
    voiceMinutes: number;
    voiceJoins: number;
    voiceLeaves: number;
    prEvents: number;
    grafanaAlerts: number;
    jiraCards: number;
    otherEvents: number;
    totalActivity: number;
}

export interface CustomSummaryContributorRow {
    userId: string;
    userName: string;
    isBot: boolean;
    voiceSeconds: number;
    voiceMinutes: number;
    voiceSessions: number;
    voiceJoins: number;
    messages: number;
    prActivity: number;
    jiraTickets: number;
    commandsUsed: number;
    totalScore: number;
    lastSeen: string | null;
}

export interface CustomSummaryLogRow {
    id: string;
    createdAt: string;
    source: 'activity' | 'pr' | 'grafana' | 'jira';
    eventKey: string;
    eventLabel: string;
    userId: string | null;
    userName: string | null;
    isBot: boolean;
    channelId: string | null;
    channelName: string | null;
    summary: string;
}

export interface CustomSummaryResponse {
    guild: {
        id: string;
        name: string;
        iconUrl: string | null;
    };
    range: {
        from: string;
        to: string;
        cutoff: string;
        interval: 'hour' | 'day';
        timeZone: 'Asia/Bangkok';
    };
    filters: {
        channelIds: string[];
        selectedChannels: CustomSummaryChannelOption[];
        modules: CustomSummaryModule[];
        userId: string | null;
        userQuery: string | null;
        includeBots: boolean;
    };
    availableChannels: CustomSummaryChannelOption[];
    kpis: {
        voice: CustomSummaryVoiceKpi;
        messages: CustomSummaryMessagesKpi;
        server: CustomSummaryServerKpi;
        githubPr: CustomSummaryGithubPrKpi;
        devops: CustomSummaryDevopsKpi;
        activeUsers: number;
        totalEvents: number;
    };
    timeline: CustomSummaryTimelinePoint[];
    voiceChannels: CustomSummaryVoiceChannelRow[];
    prBreakdown: {
        byRepo: CustomSummaryPrRepoRow[];
        byChannel: CustomSummaryPrChannelRow[];
    };
    channelBreakdown: CustomSummaryChannelRow[];
    topContributors: CustomSummaryContributorRow[];
    detailedLogs: CustomSummaryLogRow[];
    detailedLogsTruncated: boolean;
    installedPlugins?: PluginId[];
    generatedAt: string;
}

function escapeSummaryCsvCell(cell: unknown): string {
    // ตัวเลขเป็นค่าจากระบบ ไม่ใช่ข้อความผู้ใช้ — ห้ามเติม ' หน้าเลขติดลบ ไม่งั้น Excel อ่านเป็นข้อความ
    if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
    let str = String(cell ?? '');
    let start = 0;
    while (start < str.length && (str.charCodeAt(start) <= 0x20 || /\s/.test(str[start]!))) start++;
    const first = str[start];
    if ((first && '=+-@'.includes(first)) || /^[\t\r\n]/.test(str)) {
        str = `'${str}`;
    }
    return str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r') ? `"${str.replace(/"/g, '""')}"` : str;
}

function csvRow(cells: readonly unknown[]): string {
    return cells.map(escapeSummaryCsvCell).join(',');
}

/** สร้างไฟล์ CSV รายงานสรุปกิจกรรมแบบหลายส่วน พร้อม UTF-8 BOM และป้องกัน Formula Injection */
export function buildCustomSummaryCsv(
    summary: CustomSummaryResponse,
    options: { title?: string; adminName?: string; maskIds?: boolean; includeDetailedLogs?: boolean } = {},
): string {
    const maskIds = options.maskIds === true;
    const includeLogs = options.includeDetailedLogs !== false;
    const activeModules = new Set(filterActiveSummaryModules(summary.filters.modules, summary.installedPlugins));
    const idValue = (id: string | null | undefined) => (maskIds ? '[HIDDEN]' : (id ?? '-'));
    const lines: string[] = [];

    lines.push(csvRow(['หัวข้อรายงาน', options.title?.trim() || `รายงานสรุปกิจกรรมเซิร์ฟเวอร์ — ${summary.guild.name}`]));
    lines.push(csvRow(['เซิร์ฟเวอร์', summary.guild.name, 'Guild ID', idValue(summary.guild.id)]));
    lines.push(csvRow(['ช่วงเวลาเริ่มต้น (UTC)', summary.range.from, 'ช่วงเวลาสิ้นสุด (UTC)', summary.range.to]));
    lines.push(csvRow(['เขตเวลาอ้างอิง', summary.range.timeZone, 'ความละเอียดกราฟ', summary.range.interval]));
    if (options.adminName) lines.push(csvRow(['ส่งออกโดย', options.adminName, 'เวลาสร้างรายงาน', summary.generatedAt]));
    lines.push('');

    lines.push(csvRow(['=== สรุปตัวชี้วัดหลัก (KPIs) ===']));
    lines.push(csvRow(['หมวดหมู่', 'ตัวชี้วัด', 'ค่า']));
    lines.push(csvRow(['ภาพรวม', 'ผู้ใช้ที่มีกิจกรรม', summary.kpis.activeUsers]));
    lines.push(csvRow(['ภาพรวม', 'เหตุการณ์รวมทั้งหมด', summary.kpis.totalEvents]));
    if (activeModules.has('voice')) {
        lines.push(csvRow(['ห้องเสียง', 'เวลาใช้งานรวม (นาที)', summary.kpis.voice.totalMinutes]));
        lines.push(csvRow(['ห้องเสียง', 'จำนวนเซสชัน', summary.kpis.voice.sessions]));
        lines.push(csvRow(['ห้องเสียง', 'เฉลี่ยต่อเซสชัน (นาที)', summary.kpis.voice.avgSessionMinutes]));
    }
    if (activeModules.has('messages')) {
        lines.push(csvRow(['ข้อความ', 'ข้อความที่ส่ง', summary.kpis.messages.totalSent]));
        lines.push(csvRow(['ข้อความ', 'ข้อความที่แก้ไข', summary.kpis.messages.edited]));
        lines.push(csvRow(['ข้อความ', 'ข้อความที่ลบ', summary.kpis.messages.deleted]));
    }
    if (activeModules.has('server')) {
        lines.push(csvRow(['เซิร์ฟเวอร์', 'สมาชิกเข้า', summary.kpis.server.memberJoin]));
        lines.push(csvRow(['เซิร์ฟเวอร์', 'สมาชิกออก', summary.kpis.server.memberLeave]));
        lines.push(csvRow(['เซิร์ฟเวอร์', 'สมาชิกสุทธิ', summary.kpis.server.netMembers]));
        lines.push(csvRow(['เซิร์ฟเวอร์', 'คำสั่งที่ใช้งาน', summary.kpis.server.commandsUsed]));
    }
    if (activeModules.has('githubPr')) {
        lines.push(csvRow(['GitHub PR', 'การแจ้งเตือน PR รวม', summary.kpis.githubPr.totalNotifications]));
        lines.push(csvRow(['GitHub PR', 'PR ที่ Merge', summary.kpis.githubPr.merged]));
        lines.push(csvRow(['GitHub PR', 'อัตรา Merge (%)', summary.kpis.githubPr.mergeRatePercent]));
    }
    if (activeModules.has('devops')) {
        lines.push(csvRow(['DevOps', 'Grafana Alerts ทั้งหมด', summary.kpis.devops.grafanaSent]));
        lines.push(csvRow(['DevOps', 'Jira Tickets เปิดใหม่', summary.kpis.devops.jiraCreated]));
        lines.push(csvRow(['DevOps', 'Jira Tickets ปิดแล้ว', summary.kpis.devops.jiraClosed]));
    }
    lines.push('');

    lines.push(csvRow(['=== แนวโน้มตามช่วงเวลา (Timeline) ===']));
    lines.push(
        csvRow([
            'ช่วงเวลา',
            'ป้ายกำกับ',
            'ข้อความ',
            'เข้าห้องเสียง',
            'เวลาห้องเสียง (นาที)',
            'PR ส่ง',
            'PR Merged',
            'Grafana Alerts',
            'Jira Cards',
            'สมาชิกเข้า',
            'สมาชิกออก',
        ]),
    );
    for (const point of summary.timeline) {
        lines.push(
            csvRow([
                point.bucket,
                point.label,
                point.messages,
                point.voiceJoins,
                point.voiceMinutes,
                point.prSent,
                point.prMerged,
                point.grafanaAlerts,
                point.jiraCards,
                point.memberJoin,
                point.memberLeave,
            ]),
        );
    }
    lines.push('');

    lines.push(csvRow(['=== สรุปรายห้อง (Channel Breakdown) ===']));
    lines.push(
        csvRow([
            'ชื่อห้อง',
            'Channel ID',
            'ประเภท',
            'ข้อความ',
            'เวลาห้องเสียง (นาที)',
            'เข้าห้องเสียง',
            'PR Events',
            'Grafana Alerts',
            'Jira Cards',
            'กิจกรรมรวม',
        ]),
    );
    for (const ch of summary.channelBreakdown) {
        lines.push(
            csvRow([
                ch.channelName,
                idValue(ch.channelId),
                ch.kind,
                ch.messages,
                ch.voiceMinutes,
                ch.voiceJoins,
                ch.prEvents,
                ch.grafanaAlerts,
                ch.jiraCards,
                ch.totalActivity,
            ]),
        );
    }
    lines.push('');

    lines.push(csvRow(['=== สมาชิกที่มีส่วนร่วมสูงสุด (Top Contributors) ===']));
    lines.push(
        csvRow([
            'อันดับ',
            'ชื่อผู้ใช้',
            'User ID',
            'บอท',
            'ข้อความ',
            'เวลาห้องเสียง (นาที)',
            'เซสชันห้องเสียง',
            'คำสั่งที่ใช้',
            'กิจกรรม PR',
            'Jira Tickets',
            'คะแนนรวม',
            'เห็นล่าสุด',
        ]),
    );
    summary.topContributors.forEach((user, idx) => {
        lines.push(
            csvRow([
                idx + 1,
                user.userName,
                idValue(user.userId),
                user.isBot ? 'BOT' : 'USER',
                user.messages,
                user.voiceMinutes,
                user.voiceSessions,
                user.commandsUsed,
                user.prActivity,
                user.jiraTickets,
                user.totalScore,
                user.lastSeen ?? '-',
            ]),
        );
    });

    if (includeLogs && summary.detailedLogs.length > 0) {
        lines.push('');
        lines.push(csvRow(['=== บันทึกรายบรรทัด (Detailed Logs) ===']));
        lines.push(csvRow(['เวลา', 'แหล่งที่มา', 'เหตุการณ์', 'ผู้ใช้', 'User ID', 'ห้อง', 'Channel ID', 'สรุป']));
        for (const log of summary.detailedLogs) {
            lines.push(
                csvRow([
                    log.createdAt,
                    log.source,
                    log.eventLabel,
                    log.userName ?? '-',
                    idValue(log.userId),
                    log.channelName ?? '-',
                    idValue(log.channelId),
                    log.summary,
                ]),
            );
        }
    }

    return `\uFEFF${lines.join('\r\n')}`;
}
