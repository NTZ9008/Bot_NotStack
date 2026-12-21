import type { ActivityStats } from '@notstack/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { activityInspectQuery, activitySliceQuery, type ActivityInspectParams } from '@/api/admin';
import {
    ArrowLeft,
    ArrowUpRight,
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    Download,
    ExternalLink,
    Maximize2,
    Minimize2,
    RotateCcw,
    Search,
    Shield,
    Zap,
} from '@/components/icons';
import { SearchInput } from '@/components/search-input';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { fallbackAvatar, formatDateTime, formatMinutes, formatNumber, shortBucketLabel } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { HourlyHeatmap, ScopedTrendChart } from './inspect-charts';
import { ContextBanner, SummaryGrid } from './inspect-context-summary';
import { eventAccentColor, kindBadgeLabel, resolveInspectScope } from './inspect-modal.helpers';
import {
    buildEventsCsv,
    buildSessionsCsv,
    downloadTextFile,
    targetBreadcrumbLabel,
    type InspectTab,
    type InspectTarget,
} from './inspect-types';
import { EventFeedCard, SessionsView } from './inspect-views';

// เนื้อหาภายใน Modal — remount ใหม่เมื่อเปลี่ยน target บน stack เพื่อรีเซ็ตตัวกรองภายในอัตโนมัติ
function InspectModalBody({
    guildId,
    stats,
    target,
    stack,
    expanded,
    onToggleExpand,
    onPush,
    onReplaceTop,
    onPopTo,
    onClose,
}: {
    guildId: string;
    stats: ActivityStats;
    target: InspectTarget;
    stack: InspectTarget[];
    expanded: boolean;
    onToggleExpand: () => void;
    onPush: (target: InspectTarget) => void;
    onReplaceTop: (target: InspectTarget) => void;
    onPopTo: (index: number) => void;
    onClose: () => void;
}) {
    const navigate = useNavigate();
    const initialTab: InspectTab =
        target.kind === 'user' || target.kind === 'channel' || target.kind === 'metric' ? (target.defaultTab ?? 'overview') : 'overview';
    const [tab, setTab] = useState<InspectTab>(initialTab);
    const [includeBots, setIncludeBots] = useState(stats.range.includeBots);
    const [eventFilter, setEventFilter] = useState<string | null>(null);
    const [searchDraft, setSearchDraft] = useState('');
    const [searchQuery, setSearchQuery] = useState('');

    const scope = useMemo(() => resolveInspectScope(target, stats), [target, stats]);

    const inspectParams: ActivityInspectParams = useMemo(
        () => ({
            kind: target.kind,
            from: scope.from,
            to: scope.to,
            interval: scope.interval,
            includeBots,
            userId: scope.userId,
            channelId: scope.channelId,
            eventKey: scope.eventKeys?.length ? scope.eventKeys.join(',') : undefined,
            metric: scope.metric,
            limit: 15,
        }),
        [target.kind, scope, includeBots],
    );

    const inspectQuery = useQuery(activityInspectQuery(guildId, inspectParams));

    const feedEventKey = eventFilter ?? (scope.eventKeys?.length ? scope.eventKeys.join(',') : undefined);
    const feedQuery = useInfiniteQuery(
        activitySliceQuery(guildId, {
            from: scope.from,
            to: scope.to,
            includeBots,
            eventKey: feedEventKey,
            userId: scope.userId,
            channelId: scope.channelId,
            q: searchQuery || undefined,
        }),
    );

    const data = inspectQuery.data;
    const feedItems = useMemo(() => feedQuery.data?.pages.flatMap((page) => page.items) ?? [], [feedQuery.data]);
    const hasSessions = (data?.voiceSessions.length ?? 0) > 0 || target.kind === 'channel' || (target.kind === 'metric' && target.metric === 'voice');
    const hasPeople = (data?.topUsers.length ?? 0) > 0 && target.kind !== 'user';

    // ปุ่มเลื่อนช่วงเวลาซ้าย-ขวาเมื่อเจาะลึกจากจุดบนกราฟ
    const canPrevBucket = target.kind === 'bucket' && target.bucketIndex > 0;
    const canNextBucket = target.kind === 'bucket' && target.bucketIndex < stats.labels.length - 1;
    const stepBucket = (delta: -1 | 1) => {
        if (target.kind !== 'bucket') return;
        const nextIndex = target.bucketIndex + delta;
        const nextBucket = stats.labels[nextIndex];
        if (!nextBucket) return;
        onReplaceTop({
            ...target,
            bucketIndex: nextIndex,
            bucket: nextBucket,
            label: shortBucketLabel(nextBucket, target.interval),
        });
    };

    const handleExportCsv = () => {
        const slug = `${target.kind}-${Date.now()}`;
        if (tab === 'sessions' && data) {
            downloadTextFile(buildSessionsCsv(data.voiceSessions), `inspect-sessions-${slug}.csv`, 'text/csv;charset=utf-8');
        } else {
            downloadTextFile(buildEventsCsv(feedItems), `inspect-events-${slug}.csv`, 'text/csv;charset=utf-8');
        }
        toast.success(tr('inspect.exportedCsv'));
    };

    const handleExportJson = () => {
        const payload = {
            exportedAt: new Date().toISOString(),
            target,
            inspect: data ?? null,
            events: feedItems,
        };
        downloadTextFile(JSON.stringify(payload, null, 2), `inspect-${target.kind}-${Date.now()}.json`, 'application/json;charset=utf-8');
        toast.success(tr('inspect.exportedJson'));
    };

    const handleOpenInActivityLog = () => {
        const search: Record<string, string | boolean | undefined> = {
            source: 'discord',
            ...(scope.userId ? { userId: scope.userId } : {}),
            ...(scope.channelId ? { channelId: scope.channelId } : {}),
            ...(feedEventKey && !feedEventKey.includes(',') ? { eventKey: feedEventKey } : {}),
            ...(searchQuery ? { q: searchQuery } : {}),
            ...(includeBots ? { includeBots: true } : {}),
        };
        onClose();
        void navigate({ to: '/servers/$guildId/audit-logs', params: { guildId }, search });
    };

    const title = targetBreadcrumbLabel(target);
    const hasLocalFeedFilters = Boolean(eventFilter || searchQuery || searchDraft.trim() || includeBots !== stats.range.includeBots);

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* แถบจับด้านบนเฉพาะมือถือ (Bottom-Sheet cue) */}
            <div aria-hidden="true" className="flex justify-center bg-card pt-2 sm:hidden">
                <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            {/* ส่วนหัว: Breadcrumb + ปุ่มนำทาง + ชื่อเป้าหมาย */}
            <div className="shrink-0 space-y-2 border-b border-border bg-card px-4 py-3 pr-11 sm:space-y-2.5 sm:px-5 sm:py-4 sm:pr-12">
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <nav aria-label="Breadcrumb" className="flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 text-xs text-muted-foreground">
                        <button
                            type="button"
                            onClick={onClose}
                            className="shrink-0 rounded-full bg-muted px-2.5 py-1 font-medium whitespace-nowrap transition-colors hover:bg-accent hover:text-foreground sm:py-0.5"
                        >
                            {tr('inspect.overviewRoot')}
                        </button>
                        {stack.map((item, i) => {
                            const isLast = i === stack.length - 1;
                            const label = targetBreadcrumbLabel(item);
                            return (
                                <span key={`${item.kind}-${label}-${i}`} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
                                    <ChevronRight className="size-3.5 opacity-60" />
                                    {isLast ? (
                                        <span className="font-semibold text-foreground">{label}</span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => onPopTo(i)}
                                            className="rounded-full bg-muted px-2.5 py-1 font-medium transition-colors hover:bg-accent hover:text-foreground sm:py-0.5"
                                        >
                                            {label}
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </nav>

                    <div className="flex flex-wrap items-center gap-1.5">
                        {stack.length > 1 && (
                            <Button type="button" variant="outline" size="xs" className="h-8 sm:h-7" onClick={() => onPopTo(stack.length - 2)}>
                                <ArrowLeft className="size-3.5" /> {tr('inspect.actionBack')}
                            </Button>
                        )}
                        {target.kind === 'bucket' && (
                            <div className="inline-flex items-center gap-1">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    className="h-8 sm:h-7"
                                    disabled={!canPrevBucket}
                                    onClick={() => stepBucket(-1)}
                                >
                                    <ChevronLeft className="size-3.5" />
                                    <span>{tr('inspect.actionPrevBucket')}</span>
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    className="h-8 sm:h-7"
                                    disabled={!canNextBucket}
                                    onClick={() => stepBucket(1)}
                                >
                                    <span>{tr('inspect.actionNextBucket')}</span>
                                    <ChevronRight className="size-3.5" />
                                </Button>
                            </div>
                        )}
                        <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            className="hidden sm:inline-flex"
                            onClick={onToggleExpand}
                            title={expanded ? tr('inspect.actionShrink') : tr('inspect.actionExpand')}
                        >
                            {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                            <span>{expanded ? tr('inspect.actionShrink') : tr('inspect.actionExpand')}</span>
                        </Button>
                    </div>
                </div>

                <DialogHeader className="space-y-1 text-left">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <Badge variant="secondary">{kindBadgeLabel(target.kind)}</Badge>
                        {target.kind === 'event' && <code className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] sm:text-xs">{target.eventKey}</code>}
                        <DialogTitle className="text-base font-bold sm:text-lg">{title}</DialogTitle>
                    </div>
                    <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs">
                        <span className="inline-flex items-center gap-1">
                            <CalendarDays className="size-3.5 shrink-0" />
                            {formatDateTime(scope.from)} — {formatDateTime(scope.to)}
                        </span>
                        {data?.summary.firstEventAt && data?.summary.lastEventAt && (
                            <span className="hidden sm:inline">
                                {tr('inspect.firstLastSeen', {
                                    first: formatDateTime(data.summary.firstEventAt),
                                    last: formatDateTime(data.summary.lastEventAt),
                                })}
                            </span>
                        )}
                    </DialogDescription>
                </DialogHeader>
            </div>

            {/* เนื้อหาหลักที่เลื่อนได้ */}
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-3.5 sm:space-y-4 sm:px-5 sm:py-4">
                {inspectQuery.isLoading ? (
                    <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4">
                            {[0, 1, 2, 3].map((n) => (
                                <Skeleton key={n} className="h-24 rounded-2xl" />
                            ))}
                        </div>
                        <Skeleton className="h-44 rounded-2xl" />
                        <Skeleton className="h-48 rounded-2xl" />
                    </div>
                ) : inspectQuery.error ? (
                    <ErrorState error={inspectQuery.error} onRetry={() => void inspectQuery.refetch()} />
                ) : (
                    data && (
                        <>
                            <ContextBanner
                                data={data}
                                target={target}
                                onOpenLevels={(uid) => {
                                    onClose();
                                    void navigate({ to: '/servers/$guildId/levels', params: { guildId }, search: { q: uid } });
                                }}
                                onOpenDashboardAudit={(uid) => {
                                    onClose();
                                    void navigate({
                                        to: '/servers/$guildId/audit-logs',
                                        params: { guildId },
                                        search: { source: 'dashboard', q: uid },
                                    });
                                }}
                            />
                            <SummaryGrid data={data} />

                            {/* แท็บสลับมุมมองภายใน Modal — มือถือเลื่อนแนวนอนได้เต็มความกว้าง */}
                            <div className="flex flex-col gap-2 border-b border-border pb-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                                <div role="tablist" className="flex w-full overflow-x-auto rounded-full bg-muted p-1 ring-1 ring-border sm:inline-flex sm:w-auto">
                                    {(
                                        [
                                            { id: 'overview', label: tr('inspect.tabOverview') },
                                            { id: 'events', label: `${tr('inspect.tabEvents')} (${formatNumber(data.summary.totalEvents)})` },
                                            ...(hasSessions ? [{ id: 'sessions', label: `${tr('inspect.tabSessions')} (${formatNumber(data.voiceSessions.length)})` }] : []),
                                            ...(hasPeople ? [{ id: 'people', label: `${tr('inspect.tabPeople')} (${formatNumber(data.topUsers.length)})` }] : []),
                                        ] as { id: InspectTab; label: string }[]
                                    ).map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={tab === item.id}
                                            onClick={() => setTab(item.id)}
                                            className={cn(
                                                'h-9 shrink-0 rounded-full px-3.5 text-xs font-semibold whitespace-nowrap transition-colors sm:h-8',
                                                tab === item.id
                                                    ? 'bg-card text-foreground shadow-sm dark:bg-primary dark:text-white'
                                                    : 'text-muted-foreground hover:text-foreground',
                                            )}
                                        >
                                            {item.label}
                                        </button>
                                    ))}
                                </div>

                                <Label className="flex h-9 w-fit cursor-pointer items-center gap-2 self-end rounded-full border border-border bg-card px-3 text-xs font-medium text-muted-foreground sm:h-8 sm:self-auto">
                                    {tr('common.includeBots')}
                                    <Switch checked={includeBots} onCheckedChange={setIncludeBots} />
                                </Label>
                            </div>

                            {/* แท็บ 1: ภาพรวมเจาะลึก */}
                            {tab === 'overview' && (
                                <div className="space-y-4">
                                    <div className="grid gap-4 lg:grid-cols-2">
                                        <div className="space-y-2 rounded-2xl border border-border/80 bg-card p-4">
                                            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                                {tr('inspect.trendScoped')}
                                            </h3>
                                            <ScopedTrendChart
                                                labels={data.labels}
                                                series={data.series}
                                                interval={data.range.interval}
                                                onSelectBucket={
                                                    target.kind !== 'bucket'
                                                        ? (idx, bucket) => {
                                                              const mainIdx = stats.labels.indexOf(bucket);
                                                              onPush({
                                                                  kind: 'bucket',
                                                                  bucketIndex: mainIdx >= 0 ? mainIdx : idx,
                                                                  bucket,
                                                                  interval: data.range.interval,
                                                                  eventKeys: scope.eventKeys,
                                                                  label: shortBucketLabel(bucket, data.range.interval),
                                                              });
                                                          }
                                                        : undefined
                                                }
                                            />
                                        </div>
                                        <div className="space-y-2 rounded-2xl border border-border/80 bg-card p-4">
                                            <HourlyHeatmap distribution={data.hourlyDistribution} />
                                        </div>
                                    </div>

                                    {/* สัดส่วนเหตุการณ์ — คลิกกรองบันทึก หรือกด ↗ เจาะลึกประเภทนั้น */}
                                    {data.breakdown.length > 0 && (
                                        <div className="space-y-2.5 rounded-2xl border border-border/80 bg-card p-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr('inspect.breakdown')}</h3>
                                                <span className="text-[11px] text-muted-foreground">{tr('inspect.breakdownHint')}</span>
                                            </div>
                                            <div className="grid gap-2 sm:grid-cols-2">
                                                {data.breakdown.slice(0, 10).map((row) => {
                                                    const pct = data.summary.totalEvents > 0 ? Math.round((row.total / data.summary.totalEvents) * 100) : 0;
                                                    return (
                                                        <div
                                                            key={row.eventKey}
                                                            className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/25 px-2.5 py-2"
                                                        >
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEventFilter(row.eventKey);
                                                                    setTab('events');
                                                                }}
                                                                className="min-w-0 flex-1 text-left"
                                                                title={tr('inspect.filterByType')}
                                                            >
                                                                <div className="flex items-center justify-between gap-2 text-xs">
                                                                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                                                                        <span
                                                                            className="size-2.5 shrink-0 rounded-full"
                                                                            style={{ background: eventAccentColor(row.eventKey) }}
                                                                        />
                                                                        <span className="truncate">{row.label}</span>
                                                                    </span>
                                                                    <span className="shrink-0 font-bold tabular-nums">
                                                                        {formatNumber(row.total)}{' '}
                                                                        <span className="font-normal text-muted-foreground">({pct}%)</span>
                                                                    </span>
                                                                </div>
                                                                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                                                                    <div
                                                                        className="h-full rounded-full"
                                                                        style={{
                                                                            width: `${Math.max(4, pct)}%`,
                                                                            background: eventAccentColor(row.eventKey),
                                                                        }}
                                                                    />
                                                                </div>
                                                            </button>
                                                            {target.kind !== 'event' && (
                                                                <Button
                                                                    type="button"
                                                                    size="icon-xs"
                                                                    variant="ghost"
                                                                    title={tr('inspect.inspectType')}
                                                                    aria-label={`${tr('inspect.inspectType')}: ${row.label}`}
                                                                    onClick={() =>
                                                                        onPush({
                                                                            kind: 'event',
                                                                            eventKey: row.eventKey,
                                                                            label: row.label,
                                                                            group: row.group,
                                                                        })
                                                                    }
                                                                >
                                                                    <ArrowUpRight className="size-3.5" />
                                                                </Button>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {/* รายการข้าม entity: Top Users / Top Channels / Top Executors */}
                                    <div className="grid gap-4 lg:grid-cols-2">
                                        {data.topUsers.length > 0 && target.kind !== 'user' && (
                                            <div className="space-y-2 rounded-2xl border border-border/80 bg-card p-4">
                                                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr('inspect.topUsers')}</h3>
                                                <div className="space-y-1.5">
                                                    {data.topUsers.slice(0, 6).map((u, idx) => (
                                                        <button
                                                            key={u.userId}
                                                            type="button"
                                                            onClick={() =>
                                                                onPush({
                                                                    kind: 'user',
                                                                    userId: u.userId,
                                                                    userName: u.userName,
                                                                    avatarUrl: u.avatarUrl,
                                                                    isBot: u.isBot,
                                                                })
                                                            }
                                                            className="flex w-full items-center gap-2.5 rounded-xl border border-transparent bg-muted/30 px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/40 hover:bg-accent"
                                                        >
                                                            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted font-bold tabular-nums">
                                                                {idx + 1}
                                                            </span>
                                                            <img
                                                                src={u.avatarUrl ?? fallbackAvatar(u.userId)}
                                                                alt=""
                                                                width={26}
                                                                height={26}
                                                                className="size-6.5 shrink-0 rounded-full object-cover"
                                                            />
                                                            <div className="min-w-0 flex-1">
                                                                <p className="flex items-center gap-1.5 truncate font-semibold">
                                                                    {u.userName}
                                                                    {u.isBot && <Badge variant="secondary">BOT</Badge>}
                                                                </p>
                                                                <p className="truncate text-[11px] text-muted-foreground">
                                                                    {tr('common.messages')} {formatNumber(u.messages)} · {tr('report.voiceTime')}{' '}
                                                                    {formatMinutes(u.voiceMinutes)}
                                                                </p>
                                                            </div>
                                                            <span className="shrink-0 font-bold text-primary tabular-nums">
                                                                {formatNumber(u.total)} <ArrowUpRight className="inline size-3.5" />
                                                            </span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {data.topChannels.length > 0 && target.kind !== 'channel' && (
                                            <div className="space-y-2 rounded-2xl border border-border/80 bg-card p-4">
                                                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr('inspect.topChannels')}</h3>
                                                <div className="space-y-1.5">
                                                    {data.topChannels.slice(0, 6).map((ch, idx) => (
                                                        <button
                                                            key={ch.channelId}
                                                            type="button"
                                                            onClick={() =>
                                                                onPush({
                                                                    kind: 'channel',
                                                                    channelId: ch.channelId,
                                                                    channelName: ch.channelName,
                                                                })
                                                            }
                                                            className="flex w-full items-center gap-2.5 rounded-xl border border-transparent bg-muted/30 px-2.5 py-2 text-left text-xs transition-colors hover:border-info/50 hover:bg-accent"
                                                        >
                                                            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-info/15 font-bold text-info tabular-nums">
                                                                {idx + 1}
                                                            </span>
                                                            <div className="min-w-0 flex-1">
                                                                <p className="truncate font-semibold">#{ch.channelName}</p>
                                                                <p className="truncate text-[11px] text-muted-foreground">
                                                                    {tr('report.membersCount', { count: formatNumber(ch.uniqueUsers) })}
                                                                    {ch.voiceMinutes > 0 && ` · ${formatMinutes(ch.voiceMinutes)}`}
                                                                </p>
                                                            </div>
                                                            <span className="shrink-0 font-bold text-info tabular-nums">
                                                                {formatNumber(ch.total)} <ArrowUpRight className="inline size-3.5" />
                                                            </span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {data.topExecutors.length > 0 && (
                                            <div className="space-y-2 rounded-2xl border border-border/80 bg-card p-4">
                                                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr('inspect.topExecutors')}</h3>
                                                <div className="space-y-1.5">
                                                    {data.topExecutors.slice(0, 6).map((ex) => (
                                                        <button
                                                            key={ex.executorId}
                                                            type="button"
                                                            onClick={() =>
                                                                onPush({
                                                                    kind: 'user',
                                                                    userId: ex.executorId,
                                                                    userName: ex.executorName,
                                                                })
                                                            }
                                                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-transparent bg-muted/30 px-3 py-2 text-left text-xs transition-colors hover:border-warning/50 hover:bg-accent"
                                                        >
                                                            <span className="flex min-w-0 items-center gap-2 font-semibold">
                                                                <Shield className="size-3.5 shrink-0 text-warning" />
                                                                <span className="truncate">{ex.executorName}</span>
                                                            </span>
                                                            <span className="shrink-0 font-bold tabular-nums">
                                                                {tr('report.timesCount', { count: formatNumber(ex.total) })} <ArrowUpRight className="inline size-3.5" />
                                                            </span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* แท็บ 2: บันทึกเหตุการณ์จริงแบบสด + ตัวกรอง + ค้นหา + โหลดเพิ่ม */}
                            {tab === 'events' && (
                                <div className="space-y-3">
                                    <form
                                        className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            setSearchQuery(searchDraft.trim());
                                        }}
                                    >
                                        <SearchInput
                                            className="w-full sm:min-w-52 sm:flex-1"
                                            placeholder={tr('inspect.searchPlaceholder')}
                                            value={searchDraft}
                                            onChange={(v) => {
                                                setSearchDraft(v);
                                                if (!v.trim() && searchQuery) setSearchQuery('');
                                            }}
                                        />
                                        <div className="flex items-center gap-2">
                                            <Button type="submit" size="sm" className="h-9 flex-1 sm:h-8 sm:flex-none">
                                                <Search className="size-3.5" /> {tr('common.search')}
                                            </Button>
                                            {hasLocalFeedFilters && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="ghost"
                                                    className="h-9 sm:h-8"
                                                    onClick={() => {
                                                        setEventFilter(null);
                                                        setSearchDraft('');
                                                        setSearchQuery('');
                                                        setIncludeBots(stats.range.includeBots);
                                                    }}
                                                >
                                                    <RotateCcw className="size-3.5" /> {tr('common.resetFilters')}
                                                </Button>
                                            )}
                                        </div>
                                    </form>

                                    {data.breakdown.length > 1 && (
                                        <div className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                                            <button
                                                type="button"
                                                onClick={() => setEventFilter(null)}
                                                className={cn(
                                                    'shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-2.5 sm:py-1',
                                                    eventFilter === null
                                                        ? 'border-primary bg-primary text-primary-foreground'
                                                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                                )}
                                            >
                                                {tr('inspect.allEventTypes')} ({formatNumber(data.summary.totalEvents)})
                                            </button>
                                            {data.breakdown.slice(0, 10).map((row) => (
                                                <button
                                                    key={row.eventKey}
                                                    type="button"
                                                    onClick={() => setEventFilter((cur) => (cur === row.eventKey ? null : row.eventKey))}
                                                    className={cn(
                                                        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-2.5 sm:py-1',
                                                        eventFilter === row.eventKey
                                                            ? 'border-primary bg-primary text-primary-foreground'
                                                            : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                                    )}
                                                >
                                                    <span className="size-2 rounded-full" style={{ background: eventAccentColor(row.eventKey) }} />
                                                    {row.label} ({formatNumber(row.total)})
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    {feedQuery.isLoading ? (
                                        <div className="space-y-2">
                                            {[0, 1, 2, 3].map((n) => (
                                                <Skeleton key={n} className="h-16 rounded-xl" />
                                            ))}
                                        </div>
                                    ) : feedQuery.error ? (
                                        <ErrorState error={feedQuery.error} onRetry={() => void feedQuery.refetch()} />
                                    ) : feedItems.length === 0 ? (
                                        <p className="py-10 text-center text-sm text-muted-foreground">{tr('inspect.noEventsMatch')}</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {feedItems.map((item) => (
                                                <EventFeedCard key={item.id} item={item} onPush={onPush} />
                                            ))}
                                            {feedQuery.hasNextPage && (
                                                <div className="pt-2 text-center">
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        disabled={feedQuery.isFetchingNextPage}
                                                        onClick={() => void feedQuery.fetchNextPage()}
                                                    >
                                                        <Zap className="size-3.5" />
                                                        {feedQuery.isFetchingNextPage ? tr('common.loadingData') : tr('inspect.actionLoadMore')}
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* แท็บ 3: Voice Sessions */}
                            {tab === 'sessions' && <SessionsView sessions={data.voiceSessions} summary={data.summary} onPush={onPush} />}

                            {/* แท็บ 4: ผู้เกี่ยวข้องทั้งหมดในรายการนี้ — การ์ดบนมือถือ / ตารางบนหน้าจอกว้าง */}
                            {tab === 'people' && (
                                <>
                                    <div className="space-y-2 md:hidden">
                                        {data.topUsers.map((u, idx) => {
                                            const share = data.summary.totalEvents > 0 ? Math.round((u.total / data.summary.totalEvents) * 100) : 0;
                                            return (
                                                <button
                                                    key={u.userId}
                                                    type="button"
                                                    onClick={() =>
                                                        onPush({
                                                            kind: 'user',
                                                            userId: u.userId,
                                                            userName: u.userName,
                                                            avatarUrl: u.avatarUrl,
                                                            isBot: u.isBot,
                                                        })
                                                    }
                                                    className="w-full rounded-2xl border border-border/80 bg-card p-3 text-left transition-colors active:bg-accent"
                                                >
                                                    <div className="flex items-center gap-2.5">
                                                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-bold tabular-nums">
                                                            {idx + 1}
                                                        </span>
                                                        <img
                                                            src={u.avatarUrl ?? fallbackAvatar(u.userId)}
                                                            alt=""
                                                            width={32}
                                                            height={32}
                                                            className="size-8 shrink-0 rounded-full object-cover"
                                                        />
                                                        <div className="min-w-0 flex-1">
                                                            <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                                                                {u.userName}
                                                                {u.isBot && <Badge variant="secondary">BOT</Badge>}
                                                            </p>
                                                            <p className="truncate font-mono text-[10px] text-muted-foreground">{u.userId}</p>
                                                        </div>
                                                        <div className="shrink-0 text-right">
                                                            <p className="text-sm font-bold text-primary tabular-nums">
                                                                {formatNumber(u.total)} <ArrowUpRight className="inline size-3.5" />
                                                            </p>
                                                            <p className="text-[10px] text-muted-foreground tabular-nums">{share}%</p>
                                                        </div>
                                                    </div>
                                                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-border/60 pt-2 text-[11px]">
                                                        <div>
                                                            <span className="text-muted-foreground">{tr('common.messages')}</span>
                                                            <p className="font-semibold tabular-nums">{formatNumber(u.messages)}</p>
                                                        </div>
                                                        <div>
                                                            <span className="text-muted-foreground">{tr('report.voiceTime')}</span>
                                                            <p className="font-semibold tabular-nums">{formatMinutes(u.voiceMinutes)}</p>
                                                        </div>
                                                        <div>
                                                            <span className="text-muted-foreground">{tr('common.command')}</span>
                                                            <p className="font-semibold tabular-nums">{formatNumber(u.commands)}</p>
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="hidden overflow-x-auto rounded-2xl border border-border md:block">
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-muted/60 text-[11px] font-semibold text-muted-foreground uppercase">
                                                <tr>
                                                    <th className="px-3 py-2.5">#</th>
                                                    <th className="px-3 py-2.5">{tr('common.user')}</th>
                                                    <th className="px-3 py-2.5 text-right">{tr('common.event')}</th>
                                                    <th className="px-3 py-2.5 text-right">{tr('inspect.sharePct')}</th>
                                                    <th className="px-3 py-2.5 text-right">{tr('common.messages')}</th>
                                                    <th className="px-3 py-2.5 text-right">{tr('report.voiceTime')}</th>
                                                    <th className="px-3 py-2.5 text-right">{tr('common.command')}</th>
                                                    <th className="px-3 py-2.5 text-right">{tr('common.recent')}</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border/70">
                                                {data.topUsers.map((u, idx) => {
                                                    const share = data.summary.totalEvents > 0 ? Math.round((u.total / data.summary.totalEvents) * 100) : 0;
                                                    return (
                                                        <tr
                                                            key={u.userId}
                                                            className="cursor-pointer transition-colors hover:bg-accent/70"
                                                            onClick={() =>
                                                                onPush({
                                                                    kind: 'user',
                                                                    userId: u.userId,
                                                                    userName: u.userName,
                                                                    avatarUrl: u.avatarUrl,
                                                                    isBot: u.isBot,
                                                                })
                                                            }
                                                        >
                                                            <td className="px-3 py-2.5 font-bold tabular-nums">{idx + 1}</td>
                                                            <td className="px-3 py-2.5">
                                                                <div className="flex items-center gap-2">
                                                                    <img
                                                                        src={u.avatarUrl ?? fallbackAvatar(u.userId)}
                                                                        alt=""
                                                                        width={24}
                                                                        height={24}
                                                                        className="size-6 shrink-0 rounded-full object-cover"
                                                                    />
                                                                    <div className="min-w-0">
                                                                        <p className="flex items-center gap-1.5 font-semibold">
                                                                            {u.userName}
                                                                            {u.isBot && <Badge variant="secondary">BOT</Badge>}
                                                                        </p>
                                                                        <p className="font-mono text-[10px] text-muted-foreground">{u.userId}</p>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-2.5 text-right font-bold tabular-nums">{formatNumber(u.total)}</td>
                                                            <td className="px-3 py-2.5 text-right text-muted-foreground tabular-nums">{share}%</td>
                                                            <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(u.messages)}</td>
                                                            <td className="px-3 py-2.5 text-right tabular-nums">{formatMinutes(u.voiceMinutes)}</td>
                                                            <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(u.commands)}</td>
                                                            <td className="px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground">
                                                                {formatDateTime(u.lastSeen)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </>
                            )}
                        </>
                    )
                )}
            </div>

            {/* ส่วนท้าย: สถานะ + Export CSV / JSON + ลิงก์ไป Activity Log (รองรับ safe-area บนมือถือ) */}
            <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-muted/40 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
                <span className="text-[11px] text-muted-foreground sm:text-xs">{tr('inspect.eventsLoaded', { count: formatNumber(feedItems.length) })}</span>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                    <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-9 sm:h-7"
                        disabled={feedItems.length === 0 && !(tab === 'sessions' && data?.voiceSessions.length)}
                        onClick={handleExportCsv}
                    >
                        <Download className="size-3.5" /> {tr('inspect.actionExportCsv')}
                    </Button>
                    <Button type="button" variant="outline" size="xs" className="h-9 sm:h-7" disabled={!data} onClick={handleExportJson}>
                        <Download className="size-3.5" /> {tr('inspect.actionExportJson')}
                    </Button>
                    <Button type="button" size="xs" className="col-span-2 h-9 sm:col-span-1 sm:h-7" onClick={handleOpenInActivityLog}>
                        {tr('inspect.actionOpenActivityLog')} <ExternalLink className="size-3.5" />
                    </Button>
                </div>
            </div>
        </div>
    );
}

export function OverviewInspectModal({
    guildId,
    stats,
    stack,
    onPush,
    onReplaceTop,
    onPopTo,
    onClose,
}: {
    guildId: string;
    stats: ActivityStats;
    stack: InspectTarget[];
    onPush: (target: InspectTarget) => void;
    onReplaceTop: (target: InspectTarget) => void;
    onPopTo: (index: number) => void;
    onClose: () => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const current = stack[stack.length - 1] ?? null;
    const bodyKey = current
        ? `${current.kind}:${'bucket' in current ? `${current.bucket}:${current.view ?? ''}` : 'userId' in current ? `${current.userId}:${current.defaultTab ?? ''}` : 'channelId' in current ? `${current.channelId}:${current.defaultTab ?? ''}` : 'eventKey' in current ? current.eventKey : `${current.metric}:${current.defaultTab ?? ''}`}`
        : 'empty';

    return (
        <Dialog open={current !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                className={cn(
                    // Mobile-first: Bottom sheet เต็มความกว้าง (92dvh) → บนจอ sm+ เป็น Dialog ตรงกลาง
                    'inset-x-0 top-auto bottom-0 left-0 flex h-[92dvh] max-h-[92dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-3xl rounded-b-none p-0 transition-[max-width,height] duration-200 sm:inset-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-auto sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl',
                    expanded ? 'sm:h-[94dvh] sm:max-h-[94dvh] sm:max-w-[96vw]' : 'sm:max-h-[90dvh] sm:max-w-4xl lg:max-w-5xl',
                )}
            >
                {current && (
                    <InspectModalBody
                        key={bodyKey}
                        guildId={guildId}
                        stats={stats}
                        target={current}
                        stack={stack}
                        expanded={expanded}
                        onToggleExpand={() => setExpanded((v) => !v)}
                        onPush={onPush}
                        onReplaceTop={onReplaceTop}
                        onPopTo={onPopTo}
                        onClose={onClose}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

