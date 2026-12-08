import type { ActivityInspectMetric, ActivityInspectVoiceSession, ActivityInterval, ActivityItem } from '@notstack/shared';

export type TrendView = 'all' | 'members' | 'voice';
export type InspectTab = 'overview' | 'events' | 'sessions' | 'people';

export type InspectTarget =
    | {
          kind: 'bucket';
          bucketIndex: number;
          bucket: string;
          interval: ActivityInterval;
          view?: TrendView;
          eventKeys?: string[];
          label: string;
      }
    | {
          kind: 'user';
          userId: string;
          userName: string;
          avatarUrl?: string | null;
          isBot?: boolean;
          defaultTab?: InspectTab;
      }
    | {
          kind: 'channel';
          channelId: string;
          channelName: string;
          defaultTab?: InspectTab;
      }
    | {
          kind: 'event';
          eventKey: string;
          label: string;
          group?: string;
      }
    | {
          kind: 'metric';
          metric: ActivityInspectMetric;
          label: string;
          defaultTab?: InspectTab;
      };

const TREND_MEMBER_KEYS = ['memberJoin', 'memberLeave', 'memberKick', 'memberBan', 'memberPrune'];
const TREND_VOICE_KEYS = ['voiceJoin', 'voiceLeave', 'voiceSwitch', 'voiceMoved', 'voiceDisconnected'];
const METRIC_VOICE_KEYS = [...TREND_VOICE_KEYS, 'voiceStateChange'];

export function trendViewEventKeys(view?: TrendView): string[] | undefined {
    if (view === 'members') return TREND_MEMBER_KEYS;
    if (view === 'voice') return TREND_VOICE_KEYS;
    return undefined;
}

export function metricFeedEventKeys(metric: ActivityInspectMetric): string[] | undefined {
    if (metric === 'messages') return ['messageSent'];
    if (metric === 'voice') return METRIC_VOICE_KEYS;
    if (metric === 'memberChange') return TREND_MEMBER_KEYS;
    return undefined;
}

/**
 * แปลง bucket string ('YYYY-MM-DD HH:00') ตามโซนเวลาของผู้ใช้เป็นขอบเขตเวลา [from, to]
 * และจำกัดไม่ให้เกินช่วง [rangeFrom, rangeTo] ของหน้า Overview
 */
export function bucketTimeRange(
    bucket: string,
    interval: ActivityInterval,
    rangeFrom: string,
    rangeTo: string,
): { from: string; to: string } {
    const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(bucket.trim());
    if (!match) return { from: rangeFrom, to: rangeTo };
    const [, y, m, d, h] = match;
    const start = new Date(Number(y), Number(m) - 1, Number(d), interval === 'hour' ? Number(h) : 0, 0, 0, 0);
    const end =
        interval === 'hour'
            ? new Date(start.getTime() + 3600_000 - 1)
            : new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999);

    const minMs = new Date(rangeFrom).getTime();
    const maxMs = new Date(rangeTo).getTime();
    const clampedFrom = Number.isFinite(minMs) ? Math.max(start.getTime(), minMs) : start.getTime();
    const clampedTo = Number.isFinite(maxMs) ? Math.min(end.getTime(), maxMs) : end.getTime();
    if (clampedFrom > clampedTo) return { from: start.toISOString(), to: end.toISOString() };
    return { from: new Date(clampedFrom).toISOString(), to: new Date(clampedTo).toISOString() };
}

export interface DeltaInfo {
    direction: 'up' | 'down' | 'flat' | 'new';
    pct: number | null;
    formatted: string;
}

export function formatDeltaPercent(current: number, previous: number | null): DeltaInfo | null {
    if (previous === null) return null;
    if (previous === 0) {
        if (current === 0) return { direction: 'flat', pct: 0, formatted: '0%' };
        return { direction: 'new', pct: null, formatted: '+100%' };
    }
    const raw = Math.round(((current - previous) / previous) * 100);
    if (raw === 0) return { direction: 'flat', pct: 0, formatted: '0%' };
    return {
        direction: raw > 0 ? 'up' : 'down',
        pct: raw,
        formatted: `${raw > 0 ? '+' : ''}${raw}%`,
    };
}

// ป้องกัน CSV formula injection (Excel) และ escape เครื่องหมายคำพูดตาม RFC 4180
export function escapeCsvCell(value: unknown): string {
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function buildEventsCsv(items: ActivityItem[]): string {
    const headers = ['id', 'createdAt', 'eventKey', 'label', 'group', 'userId', 'userName', 'isBot', 'channelId', 'channelName', 'executorId', 'executorName', 'summary'];
    const lines = [
        headers.join(','),
        ...items.map((item) =>
            [
                item.id,
                item.createdAt,
                item.eventKey,
                item.label,
                item.group,
                item.userId ?? '',
                item.userName ?? '',
                item.isBot,
                item.channelId ?? '',
                item.channelName ?? '',
                item.executorId ?? '',
                item.executorName ?? '',
                item.summary ?? '',
            ]
                .map(escapeCsvCell)
                .join(','),
        ),
    ];
    return `\uFEFF${lines.join('\r\n')}`;
}

export function buildSessionsCsv(sessions: ActivityInspectVoiceSession[]): string {
    const headers = ['userId', 'userName', 'channelId', 'channelName', 'startedAt', 'endedAt', 'durationMinutes', 'endReason'];
    const lines = [
        headers.join(','),
        ...sessions.map((s) =>
            [s.userId, s.userName, s.channelId ?? '', s.channelName, s.startedAt, s.endedAt, s.durationMinutes, s.endReason].map(escapeCsvCell).join(','),
        ),
    ];
    return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function targetBreadcrumbLabel(target: InspectTarget): string {
    switch (target.kind) {
        case 'bucket':
            return target.label;
        case 'user':
            return target.userName;
        case 'channel':
            return `#${target.channelName}`;
        case 'event':
            return target.label;
        case 'metric':
            return target.label;
    }
}
