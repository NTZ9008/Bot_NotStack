import type { ActivityInspectResponse } from '@notstack/shared';
import {
    Activity,
    Clock3,
    Copy,
    ExternalLink,
    Hash,
    Headphones,
    MessageSquare,
    Radio,
    TrendingDown,
    TrendingUp,
    Users,
    Volume2,
} from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fallbackAvatar, formatDateTime, formatMinutes, formatNumber, shortBucketLabel } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { copyText, PRESENCE_DOT, presenceLabel } from './inspect-modal.helpers';
import { formatDeltaPercent, type InspectTarget } from './inspect-types';

// แถบแสดงข้อมูลสดจาก Discord cache สำหรับสมาชิกหรือช่องที่กำลังเจาะลึก
export function ContextBanner({
    data,
    target,
    onOpenLevels,
    onOpenDashboardAudit,
}: {
    data: ActivityInspectResponse;
    target: InspectTarget;
    onOpenLevels?: (userId: string) => void;
    onOpenDashboardAudit?: (userId: string) => void;
}) {
    if (target.kind === 'user' && data.memberContext) {
        const m = data.memberContext;
        return (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border/80 bg-muted/35 p-3.5">
                <img
                    src={m.avatarUrl ?? fallbackAvatar(m.userId)}
                    alt=""
                    width={48}
                    height={48}
                    className="size-12 shrink-0 rounded-full object-cover ring-2 ring-border"
                />
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold">{m.displayName}</span>
                        {m.username && <span className="text-xs text-muted-foreground">@{m.username}</span>}
                        {m.isBot && <Badge variant="secondary">BOT</Badge>}
                        <Badge variant={m.inGuild ? 'secondary' : 'outline'}>{m.inGuild ? tr('inspect.inServer') : tr('inspect.leftServer')}</Badge>
                        {m.presenceStatus && (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-medium">
                                <span className={cn('size-2 rounded-full', PRESENCE_DOT[m.presenceStatus])} />
                                {presenceLabel(m.presenceStatus)}
                            </span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <button
                            type="button"
                            onClick={() => copyText(m.userId, tr('inspect.copiedId'))}
                            className="inline-flex items-center gap-1 font-mono hover:text-foreground"
                        >
                            ID: {m.userId} <Copy className="size-3" />
                        </button>
                        {m.joinedAt && <span>{tr('inspect.joinedServerAt', { date: formatDateTime(m.joinedAt) })}</span>}
                    </div>
                    {m.roles.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[11px] text-muted-foreground">{tr('inspect.memberRoles')}:</span>
                            {m.roles.map((role) => (
                                <span
                                    key={role.id}
                                    className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-2 py-0.5 text-[11px] font-medium"
                                >
                                    {role.color && <span className="size-2 rounded-full" style={{ background: role.color }} />}
                                    {role.name}
                                </span>
                            ))}
                        </div>
                    )}
                    {(onOpenLevels || onOpenDashboardAudit) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                            {onOpenLevels && !m.isBot && (
                                <Button type="button" size="xs" variant="outline" className="h-7 text-[11px]" onClick={() => onOpenLevels(m.userId)}>
                                    {tr('inspect.viewLevelsXp')} <ExternalLink className="size-3" />
                                </Button>
                            )}
                            {onOpenDashboardAudit && (
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    className="h-7 text-[11px]"
                                    onClick={() => onOpenDashboardAudit(m.userId)}
                                >
                                    {tr('inspect.viewDashboardAudit')} <ExternalLink className="size-3" />
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        );
    }

    if (target.kind === 'channel' && data.channelContext) {
        const c = data.channelContext;
        return (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-muted/35 p-3.5">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-info/15 text-info">
                        {c.type === 'voice' || c.type === 'stage' ? <Volume2 className="size-5" /> : <Hash className="size-5" />}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-semibold">{c.name}</span>
                            <Badge variant="outline" className="uppercase">
                                {c.type}
                            </Badge>
                            {c.categoryName && <span className="text-xs text-muted-foreground">{tr('inspect.category', { name: c.categoryName })}</span>}
                        </div>
                        <button
                            type="button"
                            onClick={() => copyText(c.channelId, tr('inspect.copiedId'))}
                            className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground"
                        >
                            ID: {c.channelId} <Copy className="size-3" />
                        </button>
                    </div>
                </div>
                {(c.type === 'voice' || c.type === 'stage') && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success">
                        <Radio className="size-3.5" />
                        {tr('inspect.activeNow', { count: formatNumber(c.activeMembersNow) })}
                    </span>
                )}
            </div>
        );
    }

    return null;
}

export function SummaryGrid({ data }: { data: ActivityInspectResponse }) {
    const { summary } = data;
    const sharePct = summary.serverTotalEvents > 0 ? Math.round((summary.totalEvents / summary.serverTotalEvents) * 100) : 0;
    const delta = formatDeltaPercent(summary.totalEvents, summary.previousPeriodEvents);
    const netMembers = summary.serverJoin - summary.serverLeave;
    const showVoice = summary.voiceMinutes > 0 || summary.voiceJoins > 0 || summary.voiceSessions > 0;
    const showMemberNet = data.kind === 'metric' || summary.serverJoin > 0 || summary.serverLeave > 0;

    return (
        <div className="grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4">
            <div className="rounded-2xl border border-border/80 bg-card p-3 sm:p-3.5">
                <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground sm:text-xs">
                    <span className="truncate">{tr('inspect.totalEvents')}</span>
                    <Activity className="size-3.5 shrink-0 text-primary" />
                </div>
                <p className="mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{formatNumber(summary.totalEvents)}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] sm:gap-1.5 sm:text-[11px]">
                    {summary.serverTotalEvents > 0 && (
                        <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-muted-foreground">
                            {tr('inspect.ofServer', { pct: sharePct })}
                        </span>
                    )}
                    {delta && (
                        <span
                            className={cn(
                                'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold',
                                delta.direction === 'up' || delta.direction === 'new'
                                    ? 'bg-success/15 text-success'
                                    : delta.direction === 'down'
                                      ? 'bg-destructive/15 text-destructive'
                                      : 'bg-muted text-muted-foreground',
                            )}
                            title={
                                delta.direction === 'new'
                                    ? tr('inspect.deltaNew')
                                    : delta.direction === 'flat'
                                      ? tr('inspect.deltaFlat')
                                      : tr('inspect.deltaVsPrior', { delta: delta.formatted, prev: formatNumber(summary.previousPeriodEvents ?? 0) })
                            }
                        >
                            {delta.direction === 'up' || delta.direction === 'new' ? (
                                <TrendingUp className="size-3" />
                            ) : delta.direction === 'down' ? (
                                <TrendingDown className="size-3" />
                            ) : null}
                            {delta.direction === 'new' ? tr('inspect.deltaNew') : delta.formatted}
                        </span>
                    )}
                </div>
            </div>

            <div className="rounded-2xl border border-border/80 bg-card p-3 sm:p-3.5">
                <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground sm:text-xs">
                    <span className="truncate">{tr('inspect.uniqueUsers')}</span>
                    <Users className="size-3.5 shrink-0 text-primary" />
                </div>
                <p className="mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{formatNumber(summary.uniqueUsers)}</p>
                <p className="mt-1.5 truncate text-[10px] text-muted-foreground sm:text-[11px]">
                    {tr('inspect.uniqueChannels')}: <strong>{formatNumber(summary.uniqueChannels)}</strong>
                    {summary.uniqueExecutors > 0 && (
                        <>
                            {' '}
                            · {tr('audit.executor')}: <strong>{formatNumber(summary.uniqueExecutors)}</strong>
                        </>
                    )}
                </p>
            </div>

            {showVoice ? (
                <div className="rounded-2xl border border-border/80 bg-card p-3 sm:p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground sm:text-xs">
                        <span className="truncate">{tr('inspect.voiceSummary')}</span>
                        <Headphones className="size-3.5 shrink-0 text-info" />
                    </div>
                    <p className="mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{formatMinutes(summary.voiceMinutes)}</p>
                    <p className="mt-1.5 truncate text-[10px] text-muted-foreground sm:text-[11px]">
                        {formatNumber(summary.voiceSessions)} {tr('inspect.sessionCount')} · {tr('inspect.avgSession')}{' '}
                        <strong>{formatMinutes(summary.avgVoiceSessionMinutes)}</strong>
                    </p>
                </div>
            ) : (
                <div className="rounded-2xl border border-border/80 bg-card p-3 sm:p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground sm:text-xs">
                        <span className="truncate">{tr('common.messages')}</span>
                        <MessageSquare className="size-3.5 shrink-0 text-highlight" />
                    </div>
                    <p className="mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{formatNumber(summary.messages)}</p>
                    <p className="mt-1.5 truncate text-[10px] text-muted-foreground sm:text-[11px]">
                        {tr('common.command')}: <strong>{formatNumber(summary.commands)}</strong>
                    </p>
                </div>
            )}

            <div className="rounded-2xl border border-border/80 bg-card p-3 sm:p-3.5">
                <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground sm:text-xs">
                    <span className="truncate">{showMemberNet && data.kind === 'metric' ? tr('report.memberChange') : tr('inspect.peakWindow')}</span>
                    <Clock3 className="size-3.5 shrink-0 text-primary" />
                </div>
                {showMemberNet && data.kind === 'metric' && (summary.serverJoin > 0 || summary.serverLeave > 0) ? (
                    <>
                        <p
                            className={cn(
                                'mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl',
                                netMembers > 0 && 'text-success',
                                netMembers < 0 && 'text-destructive',
                            )}
                        >
                            {netMembers > 0 ? '+' : ''}
                            {formatNumber(netMembers)}
                        </p>
                        <p className="mt-1.5 truncate text-[10px] text-muted-foreground sm:text-[11px]">
                            {tr('report.joinLeave', { join: formatNumber(summary.serverJoin), leave: formatNumber(summary.serverLeave) })}
                        </p>
                    </>
                ) : (
                    <>
                        <p className="mt-1 truncate text-base font-bold tracking-tight tabular-nums sm:text-lg">
                            {summary.peakBucketLabel ? shortBucketLabel(summary.peakBucketLabel, data.range.interval) : '—'}
                        </p>
                        <p className="mt-1.5 truncate text-[10px] text-muted-foreground sm:text-[11px]">
                            {summary.peakBucketCount > 0 ? tr('report.timesCount', { count: formatNumber(summary.peakBucketCount) }) : tr('inspect.noSummaryData')}
                        </p>
                    </>
                )}
            </div>
        </div>
    );
}
