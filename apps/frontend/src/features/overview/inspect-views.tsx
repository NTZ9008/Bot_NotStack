import type { ActivityInspectResponse, ActivityInspectVoiceSession, ActivityItem } from '@notstack/shared';
import { useMemo, useState } from 'react';
import {
    ChevronDown,
    ChevronUp,
    Copy,
    Hash,
    Shield,
    User,
    Volume2,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatMinutes, formatNumber } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { ACTIVITY_GROUP_TONE, copyText, endReasonBadge } from './inspect-modal.helpers';
import type { InspectTarget } from './inspect-types';

// การ์ดแสดงเหตุการณ์จริง 1 แถว (คลิกข้าม User/Channel/Executor และขยายดู Metadata + Copy JSON ได้)
export function EventFeedCard({
    item,
    onPush,
}: {
    item: ActivityItem;
    onPush: (target: InspectTarget) => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const { fields = [], ...restMetadata } = item.metadata ?? {};
    const hasDetails = fields.length > 0 || Object.keys(restMetadata).length > 0;
    const formattedJson = useMemo(() => (hasDetails ? JSON.stringify(item.metadata, null, 2) : null), [hasDetails, item.metadata]);

    return (
        <article className="rounded-xl border border-border/80 bg-card p-3 transition-colors hover:border-border">
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-[11px] text-muted-foreground">{formatDateTime(item.createdAt)}</span>
                <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold', ACTIVITY_GROUP_TONE[item.group] ?? 'bg-muted text-muted-foreground')}>
                    {item.label}
                </span>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{item.eventKey}</code>
                {item.userId && (
                    <button
                        type="button"
                        onClick={() =>
                            onPush({
                                kind: 'user',
                                userId: item.userId!,
                                userName: item.userName || item.userId!,
                                isBot: item.isBot,
                            })
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                    >
                        <User className="size-3" />
                        {item.userName || item.userId}
                        {item.isBot && <span className="rounded bg-background/60 px-1 text-[9px]">BOT</span>}
                    </button>
                )}
                {item.channelId && (
                    <button
                        type="button"
                        onClick={() =>
                            onPush({
                                kind: 'channel',
                                channelId: item.channelId!,
                                channelName: item.channelName || item.channelId!,
                            })
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-info/10 px-2 py-0.5 font-semibold text-info transition-colors hover:bg-info hover:text-white"
                    >
                        <Hash className="size-3" />
                        {item.channelName || item.channelId}
                    </button>
                )}
                {item.executorId && (
                    <button
                        type="button"
                        onClick={() =>
                            onPush({
                                kind: 'user',
                                userId: item.executorId!,
                                userName: item.executorName || item.executorId!,
                            })
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 font-semibold text-warning transition-colors hover:bg-warning hover:text-white"
                    >
                        <Shield className="size-3" />
                        {item.executorName || item.executorId}
                    </button>
                )}
                {hasDetails && (
                    <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        aria-expanded={expanded}
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/10"
                    >
                        {expanded ? tr('inspect.hideDetails') : tr('inspect.showDetails')}
                        {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </button>
                )}
            </div>

            {item.summary && <p className="mt-1.5 text-sm break-words text-foreground">{item.summary}</p>}

            {expanded && hasDetails && (
                <div className="mt-2.5 space-y-2.5 rounded-xl border border-border/70 bg-muted/40 p-3">
                    {fields.length > 0 && (
                        <dl className="grid gap-2 text-xs sm:grid-cols-2">
                            {fields.map((field, i) => (
                                <div key={`${field.name}-${i}`} className="rounded-lg bg-card p-2 ring-1 ring-border/60">
                                    <dt className="text-[11px] font-medium text-muted-foreground">{field.name}</dt>
                                    <dd className="mt-0.5 font-medium break-words text-foreground">{field.value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                    {formattedJson && (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">Metadata (JSON)</span>
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => copyText(formattedJson, tr('common.copied', { 0: 'JSON' }))}
                                >
                                    <Copy className="size-3" /> {tr('common.copyJson')}
                                </Button>
                            </div>
                            <pre className="max-h-56 overflow-auto rounded-lg border bg-card p-2.5 font-mono text-[11px] leading-relaxed">{formattedJson}</pre>
                        </div>
                    )}
                </div>
            )}
        </article>
    );
}

export function SessionsView({
    sessions,
    summary,
    onPush,
}: {
    sessions: ActivityInspectVoiceSession[];
    summary: ActivityInspectResponse['summary'];
    onPush: (target: InspectTarget) => void;
}) {
    if (sessions.length === 0) {
        return <p className="py-10 text-center text-sm text-muted-foreground">{tr('inspect.noSessions')}</p>;
    }
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border bg-muted/35 p-2.5 sm:p-3">
                    <p className="text-[11px] text-muted-foreground">{tr('inspect.voiceSummary')}</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums sm:text-base">{formatMinutes(summary.voiceMinutes)}</p>
                </div>
                <div className="rounded-xl border bg-muted/35 p-2.5 sm:p-3">
                    <p className="text-[11px] text-muted-foreground">{tr('inspect.sessionCount')}</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums sm:text-base">{formatNumber(summary.voiceSessions)}</p>
                </div>
                <div className="rounded-xl border bg-muted/35 p-2.5 sm:p-3">
                    <p className="text-[11px] text-muted-foreground">{tr('inspect.avgSession')}</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums sm:text-base">{formatMinutes(summary.avgVoiceSessionMinutes)}</p>
                </div>
                <div className="rounded-xl border bg-muted/35 p-2.5 sm:p-3">
                    <p className="text-[11px] text-muted-foreground">{tr('inspect.longestSession')}</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums sm:text-base">{formatMinutes(summary.longestVoiceSessionMinutes)}</p>
                </div>
            </div>
            <div className="space-y-2">
                {sessions.map((session, i) => {
                    const reason = endReasonBadge(session.endReason);
                    return (
                        <div
                            key={`${session.userId}-${session.startedAt}-${i}`}
                            className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card px-3 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-3.5"
                        >
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                <button
                                    type="button"
                                    onClick={() =>
                                        onPush({
                                            kind: 'user',
                                            userId: session.userId,
                                            userName: session.userName,
                                            defaultTab: 'sessions',
                                        })
                                    }
                                    className="inline-flex min-h-7 items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                                >
                                    <User className="size-3" />
                                    {session.userName}
                                </button>
                                {session.channelId ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onPush({
                                                kind: 'channel',
                                                channelId: session.channelId!,
                                                channelName: session.channelName,
                                                defaultTab: 'sessions',
                                            })
                                        }
                                        className="inline-flex min-h-7 items-center gap-1 rounded-md bg-info/10 px-2 py-0.5 font-semibold text-info hover:bg-info hover:text-white"
                                    >
                                        <Volume2 className="size-3" />
                                        {session.channelName}
                                    </button>
                                ) : (
                                    <span className="font-medium text-muted-foreground">{session.channelName}</span>
                                )}
                                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-bold text-primary tabular-nums">
                                    {formatMinutes(session.durationMinutes)}
                                </span>
                                <span className={cn('rounded-full px-2 py-0.5 font-medium', reason.className)}>{reason.label}</span>
                            </div>
                            <span className="font-mono text-[11px] text-muted-foreground">
                                {formatDateTime(session.startedAt)} → {formatDateTime(session.endedAt)}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
