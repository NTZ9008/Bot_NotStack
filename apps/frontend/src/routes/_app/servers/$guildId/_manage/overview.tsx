import { tr, byLang } from '../../../../../lib/i18n';
import type { ActivityStats } from '@notstack/shared';
import { DateTimeInput } from '@/components/date-time-input';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Activity, ArrowUpRight, Award, CalendarDays, Clock3, Crown, FileSearch, Headphones, MessageSquare, RefreshCw, TrendingDown, TrendingUp, UserPlus, Users } from '@/components/icons';
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { ViewportContent } from '@/components/viewport-content';
import { activityStatsQuery, type StatsParams } from '@/api/admin';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { GettingStarted } from '@/components/getting-started';
import { RankBadge } from '@/components/rank-badge';
import { OverviewStatsSkeleton } from '@/components/skeleton/guild-pages';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { formatDateTime, formatMinutes, formatNumber, shortBucketLabel, toLocalInput } from '@/lib/format';
import { KpiStrip, PillTabs, RankList, ReportCard, type Kpi } from '@/components/report';
import { OverviewInspectModal } from '@/features/overview/inspect-modal';
import type { InspectTarget } from '@/features/overview/inspect-types';
import { useGuildId } from '@/hooks/use-guild';

export const Route = createFileRoute('/_app/servers/$guildId/_manage/overview')({
    loader: ({ context, params }) => context.queryClient.ensureQueryData(activityStatsQuery(params.guildId, { includeBots: false })).catch(() => undefined),
    component: OverviewPage,
});

const Charts = lazy(() => import('@/features/overview/charts'));
function ChartsSkeleton() {
    return <div role="status" className="h-72 animate-pulse rounded-xl bg-muted/50" aria-label={tr('overview.loadingChart')} />;
}

const PRESETS = byLang(() => [
    { value: '24', label: tr('common.n24Hrs') },
    { value: '168', label: tr('common.n7Days') },
    { value: '720', label: tr('common.n30Days') },
    { value: '2160', label: tr('common.n90Days') },
    { value: 'custom', label: tr('common.custom') },
]);

function rangeFromPreset(preset: string, custom: { from: string; to: string }): Pick<StatsParams, 'from' | 'to' | 'hours'> {
    if (preset === 'custom') {
        return {
            from: custom.from ? new Date(custom.from).toISOString() : undefined,
            to: custom.to ? new Date(custom.to).toISOString() : undefined,
        };
    }
    return preset === '168' ? {} : { hours: Number(preset) };
}

type TopUser = ActivityStats['topUsers'][number] & { rank: number };

const userCell = (name: string, id: string, isBot = false) => (
    <div>
        <p className="flex items-center gap-1.5 font-medium">
            {name}
            {isBot && <Badge variant="secondary">BOT</Badge>}
        </p>
        <p className="font-mono text-xs text-muted-foreground">{id}</p>
    </div>
);

// ลิงก์ในแถวไม่ให้ไปเปิด Inspect ของแถวซ้อน (คลิกแถว = เปิด Inspect)
const stopRowClick = (e: { stopPropagation: () => void }) => e.stopPropagation();

function buildTopUserColumns(guildId: string): ColumnDef<TopUser>[] {
    return [
        { accessorKey: 'rank', header: '#', cell: ({ row }) => <RankBadge rank={row.original.rank} /> },
        { id: 'user', header: tr('common.user'), cell: ({ row: { original: u } }) => userCell(u.userName, u.userId, u.isBot) },
        { accessorKey: 'total', header: tr('common.event'), cell: ({ row }) => <strong>{formatNumber(row.original.total)}</strong> },
        { accessorKey: 'messages', header: tr('common.messages'), cell: ({ row }) => formatNumber(row.original.messages) },
        { accessorKey: 'voiceJoins', header: tr('overview.voiceJoins'), cell: ({ row }) => formatNumber(row.original.voiceJoins) },
        { accessorKey: 'commands', header: tr('common.command'), cell: ({ row }) => formatNumber(row.original.commands) },
        { accessorKey: 'lastSeen', header: tr('common.recent'), cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.lastSeen)}</span> },
        {
            id: 'quickLinks',
            header: tr('inspect.quickLinks'),
            cell: ({ row: { original: u } }) => (
                <div className="flex items-center gap-1">
                    {!u.isBot && (
                        <Button asChild size="xs" variant="ghost" className="h-7 px-2 text-xs" title={tr('inspect.viewLevelsXp')}>
                            <Link to="/servers/$guildId/levels" params={{ guildId }} search={{ q: u.userId }} onClick={stopRowClick}>
                                <Award className="size-3.5" />
                            </Link>
                        </Button>
                    )}
                    <Button asChild size="xs" variant="ghost" className="h-7 px-2 text-xs" title={tr('inspect.viewDiscordActivity')}>
                        <Link
                            to="/servers/$guildId/audit-logs"
                            params={{ guildId }}
                            search={{ source: 'discord', userId: u.userId }}
                            onClick={stopRowClick}
                        >
                            <FileSearch className="size-3.5" />
                        </Link>
                    </Button>
                </div>
            ),
        },
    ];
}

// ไฮไลต์: ประโยคสั้นๆ ที่ไม่ซ้ำกับโพเดียม/รายการด้านล่าง (สมาชิกเพิ่ม-ลด + ช่วงที่คึกคักที่สุด) — คลิกเพื่อเจาะลึกได้
function highlights(data: ActivityStats): { icon: typeof Crown; text: string; tone?: 'up' | 'down'; target: InspectTarget }[] {
    const { summary } = data;
    const net = summary.serverJoin - summary.serverLeave;
    const list: { icon: typeof Crown; text: string; tone?: 'up' | 'down'; target: InspectTarget }[] = [
        {
            ...(net > 0
                ? { icon: TrendingUp, text: tr('report.hlGrow', { count: formatNumber(net) }), tone: 'up' as const }
                : net < 0
                  ? { icon: TrendingDown, text: tr('report.hlShrink', { count: formatNumber(-net) }), tone: 'down' as const }
                  : { icon: Users, text: tr('report.hlSteady') }),
            target: { kind: 'metric', metric: 'memberChange', label: tr('report.memberChange'), defaultTab: 'events' },
        },
    ];
    const totals = data.datasets.total;
    const peak = totals.reduce((best, v, i) => (v > (totals[best] ?? 0) ? i : best), 0);
    const peakBucket = data.labels[peak];
    if ((totals[peak] ?? 0) > 0 && peakBucket) {
        const peakLabel = shortBucketLabel(peakBucket, data.range.interval);
        list.push({
            icon: Clock3,
            text: tr('report.hlBusiest', { label: peakLabel, count: formatNumber(totals[peak] ?? 0) }),
            target: { kind: 'bucket', bucketIndex: peak, bucket: peakBucket, interval: data.range.interval, view: 'all', label: peakLabel },
        });
    }
    return list;
}

// แท่นรางวัล 3 อันดับแรก (เรียง 2-1-3 แบบโพเดียมจริง) — แท่นค่อยๆ ยกขึ้นทีละแท่น แล้วรูปโผล่ตาม
const PODIUM = [
    { place: 2, height: 'h-20', delay: 120, tone: 'from-[oklch(0.75_0.03_270)] to-[oklch(0.6_0.04_270)]' },
    { place: 1, height: 'h-28', delay: 240, tone: 'from-primary to-[#1c2fd6]' },
    { place: 3, height: 'h-14', delay: 0, tone: 'from-[oklch(0.72_0.1_55)] to-[oklch(0.58_0.11_45)]' },
] as const;

function Podium({ users, onInspect }: { users: ActivityStats['topUsers']; onInspect: (target: InspectTarget) => void }) {
    if (users.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">{tr('overview.noDataInThisPeriodYet2')}</p>;
    return (
        <ol className="grid grid-cols-3 items-end gap-2 pt-6">
            {PODIUM.map(({ place, height, delay, tone }) => {
                const user = users[place - 1];
                const inner = (
                    <>
                        {user && (
                            <div className="dash-pop mb-2 flex w-full flex-col items-center gap-1" style={{ animationDelay: `${delay + 350}ms` }}>
                                <span className="relative">
                                    {place === 1 && (
                                        <Crown className="absolute -top-5 left-1/2 size-5 -translate-x-1/2 fill-amber-400 text-amber-500 drop-shadow transition-transform duration-500 ease-spring group-hover/podium:-translate-y-0.5" />
                                    )}
                                    <span
                                        className={cn(
                                            'grid place-items-center overflow-hidden rounded-full bg-gradient-to-br font-bold text-white uppercase shadow-lg ring-4 ring-card transition-transform duration-500 ease-spring group-hover/podium:-translate-y-0.5',
                                            tone,
                                            place === 1 ? 'size-12 text-base sm:size-14 sm:text-lg' : 'size-10 text-sm sm:size-11 sm:text-base',
                                        )}
                                    >
                                        {user.avatarUrl ? (
                                            <img src={user.avatarUrl} alt="" width={56} height={56} loading="lazy" className="size-full rounded-full object-cover" />
                                        ) : (
                                            user.userName.slice(0, 1)
                                        )}
                                    </span>
                                </span>
                                <span className="w-full truncate text-xs font-semibold sm:text-sm">{user.userName}</span>
                                <span className="text-[11px] text-muted-foreground tabular-nums sm:text-xs">
                                    {tr('report.timesCount', { count: formatNumber(user.total) })}
                                </span>
                            </div>
                        )}
                        {/* แท่น: ตัวเลขอันดับตัวโตแบบเส้นขอบ (สไตล์เดียวกับลายน้ำพื้นหลัง) */}
                        <div
                            className={cn(
                                'dash-rise relative grid w-full place-items-center overflow-hidden rounded-t-2xl bg-gradient-to-b shadow-[inset_0_1px_0_oklch(1_0_0/30%)] transition-[filter,transform] duration-500 ease-spring group-hover/podium:-translate-y-1 group-hover/podium:brightness-110',
                                height,
                                tone,
                            )}
                            style={{ animationDelay: `${delay}ms` }}
                        >
                            <span className="text-4xl font-black text-white/90 [-webkit-text-stroke:1px_oklch(1_0_0/40%)]">{place}</span>
                        </div>
                    </>
                );
                return (
                    <li key={place} aria-label={tr('report.rank', { rank: place })}>
                        {user ? (
                            <button
                                type="button"
                                onClick={() =>
                                    onInspect({
                                        kind: 'user',
                                        userId: user.userId,
                                        userName: user.userName,
                                        avatarUrl: user.avatarUrl,
                                        isBot: user.isBot,
                                    })
                                }
                                aria-label={`${tr('inspect.clickToInspect')}: ${user.userName}`}
                                className="group/podium flex w-full cursor-pointer flex-col items-center rounded-2xl text-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {inner}
                            </button>
                        ) : (
                            <div className="group/podium flex flex-col items-center text-center">{inner}</div>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

function Report({ data, onInspect }: { data: ActivityStats; onInspect: (target: InspectTarget) => void }) {
    const guildId = useGuildId();
    const { summary } = data;
    const net = summary.serverJoin - summary.serverLeave;
    const empty = tr('overview.noDataInThisPeriodYet2');
    const minutesByChannel = new Map(data.voiceChannelMinutes.map((row) => [row.channelId, row.minutes]));
    const kpis: Kpi[] = [
        {
            label: tr('report.activeUsers'),
            value: formatNumber(summary.activeUsers),
            unit: tr('common.people'),
            icon: Users,
            hint: tr('report.activeUsersHint'),
            foot: `${tr('overview.allEvents')} ${formatNumber(summary.totalEvents)}`,
            onClick: () => onInspect({ kind: 'metric', metric: 'activeUsers', label: tr('report.activeUsers'), defaultTab: 'people' }),
            inspectLabel: `${tr('inspect.clickToInspect')}: ${tr('report.activeUsers')}`,
        },
        {
            label: tr('report.messages'),
            value: formatNumber(summary.messages),
            icon: MessageSquare,
            hint: tr('report.messagesHint'),
            foot: tr('report.perPerson', { count: formatNumber(summary.activeUsers ? Math.round(summary.messages / summary.activeUsers) : 0) }),
            onClick: () => onInspect({ kind: 'metric', metric: 'messages', label: tr('report.messages') }),
            inspectLabel: `${tr('inspect.clickToInspect')}: ${tr('report.messages')}`,
        },
        {
            label: tr('report.voiceTime'),
            value: formatMinutes(summary.voiceMinutes),
            icon: Headphones,
            hint: tr('report.voiceHint'),
            foot: tr('report.voiceJoinsCount', { count: formatNumber(summary.voiceJoin) }),
            onClick: () => onInspect({ kind: 'metric', metric: 'voice', label: tr('report.voiceTime'), defaultTab: 'sessions' }),
            inspectLabel: `${tr('inspect.clickToInspect')}: ${tr('report.voiceTime')}`,
        },
        {
            label: tr('report.memberChange'),
            value: `${net > 0 ? '+' : ''}${formatNumber(net)}`,
            unit: tr('common.people'),
            icon: UserPlus,
            tone: net > 0 ? 'up' : net < 0 ? 'down' : undefined,
            hint: tr('report.memberChangeHint'),
            foot: tr('report.joinLeave', { join: formatNumber(summary.serverJoin), leave: formatNumber(summary.serverLeave) }),
            onClick: () => onInspect({ kind: 'metric', metric: 'memberChange', label: tr('report.memberChange'), defaultTab: 'events' }),
            inspectLabel: `${tr('inspect.clickToInspect')}: ${tr('report.memberChange')}`,
        },
    ];
    return (
        <>
            <section aria-label={tr('report.summary')}>
                <KpiStrip items={kpis} />
            </section>

            {/* ไฮไลต์เป็นชิปสั้นๆ — เต็มความกว้างบนมือถือ / แถวเดียวบนหน้าจอกว้าง (คลิกเจาะลึกได้) */}
            <ul aria-label={tr('report.highlights')} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {highlights(data).map((item) => (
                    <li key={item.text} className="w-full sm:w-auto">
                        <button
                            type="button"
                            onClick={() => onInspect(item.target)}
                            className="group/hl flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-full bg-card py-1.5 pr-3.5 pl-1.5 text-left text-xs shadow-soft ring-1 ring-border transition-[transform,box-shadow] duration-300 ease-spring active:scale-[0.99] hover:-translate-y-0.5 hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-auto sm:justify-start sm:text-sm"
                        >
                            <span className="flex min-w-0 items-center gap-2">
                                <span
                                    className={cn(
                                        'grid size-7 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground transition-transform duration-300 ease-spring group-hover/hl:scale-105',
                                        item.tone === 'up' && 'bg-success/15 text-success',
                                        item.tone === 'down' && 'bg-destructive/15 text-destructive',
                                    )}
                                >
                                    <item.icon className="size-4" />
                                </span>
                                <span className="truncate font-medium">{item.text}</span>
                            </span>
                            <ArrowUpRight className="size-3.5 shrink-0 text-primary opacity-65 transition-transform group-hover/hl:translate-x-0.5 group-hover/hl:-translate-y-0.5 group-hover/hl:opacity-100" />
                        </button>
                    </li>
                ))}
            </ul>

            <div className="grid gap-6 lg:grid-cols-3">
                <ReportCard className="lg:col-span-2" title={tr('report.trend')}>
                    <ViewportContent fallback={<ChartsSkeleton />}>
                        <Suspense fallback={<ChartsSkeleton />}>
                            <Charts
                                data={data}
                                part="trend"
                                onSelectBucket={({ index, bucket, view }) =>
                                    onInspect({
                                        kind: 'bucket',
                                        bucketIndex: index,
                                        bucket,
                                        interval: data.range.interval,
                                        view,
                                        label: shortBucketLabel(bucket, data.range.interval),
                                    })
                                }
                            />
                        </Suspense>
                    </ViewportContent>
                </ReportCard>
                <ReportCard title={tr('report.podium')} hint={tr('inspect.clickToInspect')}>
                    <Podium users={data.topUsers} onInspect={onInspect} />
                    {data.topUsers.length > 3 && (
                        <div className="mt-4 border-t pt-3">
                            <RankList
                                empty={empty}
                                rows={data.topUsers.slice(3, 5).map((u, i) => ({
                                    key: u.userId,
                                    name: u.userName,
                                    value: u.total,
                                    display: formatNumber(u.total),
                                    onClick: () =>
                                        onInspect({
                                            kind: 'user',
                                            userId: u.userId,
                                            userName: u.userName,
                                            avatarUrl: u.avatarUrl,
                                            isBot: u.isBot,
                                        }),
                                    inspectLabel: `${tr('inspect.clickToInspect')}: ${u.userName}`,
                                    lead: (
                                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold text-muted-foreground tabular-nums">
                                            {i + 4}
                                        </span>
                                    ),
                                }))}
                            />
                        </div>
                    )}
                </ReportCard>
            </div>

            <h2 className="flex items-center gap-2 pt-2 text-lg font-semibold">
                <Activity className="size-5 text-ink" /> {tr('report.deepDive')}
            </h2>
            <div className="grid gap-6 lg:grid-cols-3">
                <ReportCard title={tr('report.topVoiceUsers')} hint={tr('inspect.clickToInspect')}>
                    <RankList
                        empty={empty}
                        rows={data.topVoiceUsers.slice(0, 6).map((u) => ({
                            key: u.userId,
                            name: u.userName,
                            value: u.minutes,
                            display: formatMinutes(u.minutes),
                            sub: tr('report.sessions', { count: formatNumber(u.sessions) }),
                            onClick: () =>
                                onInspect({
                                    kind: 'user',
                                    userId: u.userId,
                                    userName: u.userName,
                                    defaultTab: 'sessions',
                                }),
                            inspectLabel: `${tr('inspect.clickToInspect')}: ${u.userName}`,
                        }))}
                    />
                </ReportCard>
                <ReportCard title={tr('report.topVoiceChannels')} hint={tr('inspect.clickToInspect')}>
                    <RankList
                        empty={empty}
                        rows={data.topVoiceChannels.slice(0, 6).map((c) => ({
                            key: c.channelId,
                            name: c.channelName,
                            value: c.joins,
                            display: tr('report.timesCount', { count: formatNumber(c.joins) }),
                            sub: `${tr('report.membersCount', { count: formatNumber(c.members) })} · ${formatMinutes(minutesByChannel.get(c.channelId) ?? 0)}`,
                            onClick: () =>
                                onInspect({
                                    kind: 'channel',
                                    channelId: c.channelId,
                                    channelName: c.channelName,
                                    defaultTab: 'sessions',
                                }),
                            inspectLabel: `${tr('inspect.clickToInspect')}: ${c.channelName}`,
                        }))}
                    />
                </ReportCard>
                <ReportCard title={tr('report.eventShare')} hint={tr('inspect.clickToInspect')}>
                    <ViewportContent fallback={<ChartsSkeleton />}>
                        <Suspense fallback={<ChartsSkeleton />}>
                            <Charts
                                data={data}
                                part="share"
                                onSelectEvent={(row) =>
                                    onInspect({
                                        kind: 'event',
                                        eventKey: row.eventKey,
                                        label: row.label,
                                        group: row.group,
                                    })
                                }
                            />
                        </Suspense>
                    </ViewportContent>
                </ReportCard>
            </div>

            <ReportCard title={tr('report.allActiveUsers')} hint={tr('inspect.clickToInspect')}>
                {/* Mobile-first: แสดงเป็นการ์ดแตะง่ายบนมือถือ แล้วแสดง DataTable บน md+ */}
                <div className="space-y-2 md:hidden">
                    {data.topUsers.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
                    ) : (
                        data.topUsers.map((u, i) => (
                            <div
                                key={u.userId}
                                className="rounded-2xl border border-border/80 bg-card p-3 transition-colors"
                            >
                                <button
                                    type="button"
                                    onClick={() =>
                                        onInspect({
                                            kind: 'user',
                                            userId: u.userId,
                                            userName: u.userName,
                                            avatarUrl: u.avatarUrl,
                                            isBot: u.isBot,
                                        })
                                    }
                                    className="w-full text-left active:opacity-80"
                                >
                                    <div className="flex items-center gap-2.5">
                                        <RankBadge rank={i + 1} />
                                        <div className="min-w-0 flex-1">
                                            <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                                                {u.userName}
                                                {u.isBot && <Badge variant="secondary">BOT</Badge>}
                                            </p>
                                            <p className="truncate font-mono text-[10px] text-muted-foreground">{u.userId}</p>
                                        </div>
                                        <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-primary tabular-nums">
                                            {formatNumber(u.total)}
                                            <ArrowUpRight className="size-3.5" />
                                        </span>
                                    </div>
                                    <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-border/60 pt-2 text-[11px]">
                                        <div>
                                            <span className="text-muted-foreground">{tr('common.messages')}</span>
                                            <p className="font-semibold tabular-nums">{formatNumber(u.messages)}</p>
                                        </div>
                                        <div>
                                            <span className="text-muted-foreground">{tr('overview.voiceJoins')}</span>
                                            <p className="font-semibold tabular-nums">{formatNumber(u.voiceJoins)}</p>
                                        </div>
                                        <div>
                                            <span className="text-muted-foreground">{tr('common.command')}</span>
                                            <p className="font-semibold tabular-nums">{formatNumber(u.commands)}</p>
                                        </div>
                                    </div>
                                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                                        {tr('common.recent')}: {formatDateTime(u.lastSeen)}
                                    </p>
                                </button>
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                                    {!u.isBot && (
                                        <Button asChild size="xs" variant="outline" className="h-7 flex-1 text-[11px]">
                                            <Link to="/servers/$guildId/levels" params={{ guildId }} search={{ q: u.userId }}>
                                                <Award className="size-3" /> {tr('inspect.viewLevelsXp')}
                                            </Link>
                                        </Button>
                                    )}
                                    <Button asChild size="xs" variant="outline" className="h-7 flex-1 text-[11px]">
                                        <Link to="/servers/$guildId/audit-logs" params={{ guildId }} search={{ source: 'discord', userId: u.userId }}>
                                            <FileSearch className="size-3" /> {tr('inspect.viewDiscordActivity')}
                                        </Link>
                                    </Button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
                <div className="hidden md:block">
                    <DataTable
                        label={tr('report.allActiveUsers')}
                        columns={buildTopUserColumns(guildId)}
                        data={data.topUsers.map((u, i) => ({ ...u, rank: i + 1 }))}
                        empty={empty}
                        onRowClick={(u) =>
                            onInspect({
                                kind: 'user',
                                userId: u.userId,
                                userName: u.userName,
                                avatarUrl: u.avatarUrl,
                                isBot: u.isBot,
                            })
                        }
                    />
                </div>
            </ReportCard>
        </>
    );
}

function OverviewPage() {
    const guildId = useGuildId();
    const queryClient = useQueryClient();
    const [preset, setPreset] = useState('168');
    const [includeBots, setIncludeBots] = useState(false);
    const [custom, setCustom] = useState({ from: toLocalInput(new Date(Date.now() - 7 * 86400000)), to: toLocalInput(new Date()) });
    // ช่วงเวลาที่ใช้ดึงข้อมูลจริง (คำนวณใหม่เมื่อเลือกช่วง / กดรีเฟรช / กดดูข้อมูล)
    // The API defaults to the last seven days. Keep its cache key stable on remount.
    const [range, setRange] = useState<Pick<StatsParams, 'from' | 'to' | 'hours'>>({});
    const [inspectStack, setInspectStack] = useState<InspectTarget[]>([]);

    const openInspect = useCallback((target: InspectTarget) => setInspectStack([target]), []);
    const pushInspect = useCallback((target: InspectTarget) => setInspectStack((prev) => [...prev, target]), []);
    const replaceTopInspect = useCallback(
        (target: InspectTarget) => setInspectStack((prev) => (prev.length ? [...prev.slice(0, -1), target] : [target])),
        [],
    );
    const popInspectTo = useCallback((index: number) => setInspectStack((prev) => prev.slice(0, index + 1)), []);
    const closeInspect = useCallback(() => setInspectStack([]), []);

    const params = useMemo<StatsParams>(
        // ความละเอียด (รายชั่วโมง/รายวัน) ให้ API เลือกเองตามช่วงเวลา
        () => ({ ...range, includeBots }),
        [range, includeBots],
    );
    const { data, isLoading, isFetching, error } = useQuery({ ...activityStatsQuery(guildId, params), placeholderData: keepPreviousData });

    const refresh = () => {
        const nextRange = rangeFromPreset(preset, custom);
        setRange(nextRange);
        // Bypass both freshness layers on an explicit refresh, including identical custom dates.
        void queryClient
            .fetchQuery({
                ...activityStatsQuery(guildId, { ...nextRange, includeBots }, true),
                staleTime: 0,
            })
            .catch(() => undefined);
    };
    return (
        <>
            <PageHeader help="overview" title={tr('common.serverOverview')} />
            <GettingStarted />
            <Card>
                <CardContent className="space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                        <PillTabs
                            label={tr('relations.timeRange')}
                            value={preset}
                            options={PRESETS()}
                            onChange={(value) => {
                                setPreset(value);
                                // "กำหนดเอง" รอให้ผู้ใช้กด "ดูข้อมูล" เอง
                                if (value !== 'custom') setRange(rangeFromPreset(value, custom));
                            }}
                        />
                        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start">
                            <Label
                                className={cn(
                                    'flex h-9 cursor-pointer items-center gap-2.5 rounded-full border px-3.5 text-xs font-medium transition-colors sm:text-sm',
                                    includeBots ? 'border-primary/35 bg-primary/5 text-foreground' : 'border-border bg-card text-muted-foreground',
                                )}
                            >
                                {tr('common.includeBots')}
                                <Switch checked={includeBots} onCheckedChange={setIncludeBots} />
                            </Label>
                            <Button variant="outline" size="sm" className="h-9" onClick={refresh}>
                                {/* reduced motion: slow the spin instead of stopping it, so activity stays visible */}
                                <RefreshCw className={isFetching ? 'animate-spin motion-reduce:[animation-duration:6s]' : undefined} /> {tr('common.refresh')}
                            </Button>
                            {/* Always mounted so screen readers pick up the text change */}
                            <span role="status" className="sr-only">
                                {isFetching ? tr('common.loadingData') : ''}
                            </span>
                        </div>
                    </div>
                    {preset === 'custom' && (
                        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                            <Label className="flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                                <span>{tr('overview.from')}</span>
                                <DateTimeInput
                                    mode="datetime"
                                    className="w-full sm:w-56"
                                    value={custom.from}
                                    onValueChange={(v) => setCustom((c) => ({ ...c, from: v }))}
                                />
                            </Label>
                            <Label className="flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                                <span>{tr('overview.to')}</span>
                                <DateTimeInput
                                    mode="datetime"
                                    className="w-full sm:w-56"
                                    value={custom.to}
                                    onValueChange={(v) => setCustom((c) => ({ ...c, to: v }))}
                                />
                            </Label>
                            <Button className="w-full sm:w-auto" onClick={() => setRange(rangeFromPreset('custom', custom))}>
                                {tr('overview.viewData')}
                            </Button>
                        </div>
                    )}
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <CalendarDays className="size-4 shrink-0" />
                        {data
                            ? `${formatDateTime(data.range.from)} — ${formatDateTime(data.range.to)} · ${data.range.interval === 'hour' ? tr('common.hourly') : tr('common.daily')}${
                                  data.summary.totalEvents === 0 ? tr('overview.noDataInThisPeriodYet') : ''
                              }`
                            : tr('common.loadingData2')}
                    </p>
                </CardContent>
            </Card>

            {isLoading ? (
                <OverviewStatsSkeleton />
            ) : error ? (
                <ErrorState error={error} onRetry={refresh} />
            ) : (
                data && (
                    <>
                        <Report data={data} onInspect={openInspect} />
                        <OverviewInspectModal
                            guildId={guildId}
                            stats={data}
                            stack={inspectStack}
                            onPush={pushInspect}
                            onReplaceTop={replaceTopInspect}
                            onPopTo={popInspectTo}
                            onClose={closeInspect}
                        />
                    </>
                )
            )}
        </>
    );
}
