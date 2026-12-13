import {
    ACTIVITY_ONLY_EVENTS,
    LOG_EVENT_MAP,
    type ActivityStats,
    type ActivityVoiceSessionEndReason,
} from '@notstack/shared';
import { toast } from 'sonner';
import { tr } from '@/lib/i18n';
import { bucketTimeRange, metricFeedEventKeys, trendViewEventKeys, type InspectTarget } from './inspect-types';

export const ACTIVITY_GROUP_TONE: Record<string, string> = {
    สมาชิก: 'bg-success/15 text-success',
    ข้อความ: 'bg-highlight/15 text-highlight',
    'ช่อง & เธรด': 'bg-warning/15 text-warning',
    'บทบาท & เซิร์ฟเวอร์': 'bg-warning/15 text-warning',
    ห้องเสียง: 'bg-info/15 text-info',
    'ความปลอดภัย & AutoMod': 'bg-destructive/15 text-destructive',
};

export const PRESENCE_DOT: Record<'online' | 'idle' | 'dnd' | 'offline', string> = {
    online: 'bg-success',
    idle: 'bg-warning',
    dnd: 'bg-destructive',
    offline: 'bg-muted-foreground/60',
};

export function presenceLabel(status: 'online' | 'idle' | 'dnd' | 'offline'): string {
    switch (status) {
        case 'online':
            return tr('inspect.presenceOnline');
        case 'idle':
            return tr('inspect.presenceIdle');
        case 'dnd':
            return tr('inspect.presenceDnd');
        case 'offline':
            return tr('inspect.presenceOffline');
    }
}

export function endReasonBadge(reason: ActivityVoiceSessionEndReason): { label: string; className: string } {
    switch (reason) {
        case 'ongoing':
            return { label: tr('inspect.endOngoing'), className: 'bg-success/15 text-success' };
        case 'switched':
            return { label: tr('inspect.endSwitched'), className: 'bg-info/15 text-info' };
        case 'moved':
            return { label: tr('inspect.endMoved'), className: 'bg-warning/15 text-warning' };
        case 'disconnected':
            return { label: tr('inspect.endDisconnected'), className: 'bg-destructive/15 text-destructive' };
        case 'left':
        default:
            return { label: tr('inspect.endLeft'), className: 'bg-muted text-muted-foreground' };
    }
}

export function eventAccentColor(eventKey: string): string {
    const def = LOG_EVENT_MAP.get(eventKey) ?? ACTIVITY_ONLY_EVENTS[eventKey as keyof typeof ACTIVITY_ONLY_EVENTS];
    return def?.color ?? 'var(--chart-1)';
}

export function kindBadgeLabel(kind: InspectTarget['kind']): string {
    switch (kind) {
        case 'bucket':
            return tr('inspect.kindBucket');
        case 'user':
            return tr('inspect.kindUser');
        case 'channel':
            return tr('inspect.kindChannel');
        case 'event':
            return tr('inspect.kindEvent');
        case 'metric':
            return tr('inspect.kindMetric');
    }
}

export function resolveInspectScope(target: InspectTarget, stats: ActivityStats) {
    if (target.kind === 'bucket') {
        const bounds = bucketTimeRange(target.bucket, target.interval, stats.range.from, stats.range.to);
        const eventKeys = target.eventKeys?.length ? target.eventKeys : trendViewEventKeys(target.view);
        return {
            from: bounds.from,
            to: bounds.to,
            interval: 'hour' as const,
            eventKeys,
            userId: undefined,
            channelId: undefined,
            metric: undefined,
        };
    }
    if (target.kind === 'user') {
        return {
            from: stats.range.from,
            to: stats.range.to,
            interval: stats.range.interval,
            eventKeys: undefined,
            userId: target.userId,
            channelId: undefined,
            metric: undefined,
        };
    }
    if (target.kind === 'channel') {
        return {
            from: stats.range.from,
            to: stats.range.to,
            interval: stats.range.interval,
            eventKeys: undefined,
            userId: undefined,
            channelId: target.channelId,
            metric: undefined,
        };
    }
    if (target.kind === 'event') {
        return {
            from: stats.range.from,
            to: stats.range.to,
            interval: stats.range.interval,
            eventKeys: [target.eventKey],
            userId: undefined,
            channelId: undefined,
            metric: undefined,
        };
    }
    return {
        from: stats.range.from,
        to: stats.range.to,
        interval: stats.range.interval,
        eventKeys: metricFeedEventKeys(target.metric),
        userId: undefined,
        channelId: undefined,
        metric: target.metric,
    };
}

export function copyText(text: string, successLabel: string) {
    void navigator.clipboard.writeText(text).then(
        () => toast.success(successLabel),
        () => toast.error(tr('common.copyFailed')),
    );
}
