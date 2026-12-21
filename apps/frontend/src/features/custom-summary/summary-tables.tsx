import { tr, byLang } from '../../lib/i18n';
import type {
    CustomSummaryChannelGroup,
    CustomSummaryChannelRow,
    CustomSummaryContributorRow,
    CustomSummaryLogRow,
    CustomSummaryResponse,
    PluginId,
} from '@notstack/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { ChevronDown, ChevronUp, FileSpreadsheet, ListTree, Search, Trophy, Volume2 } from '@/components/icons';
import { useMemo, useState, type ReactNode } from 'react';
import { DataTable } from '@/components/data-table';
import { RankBadge } from '@/components/rank-badge';
import { EmptyState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatBangkokShortTime, formatThaiDuration } from './timezone';

const MOBILE_PAGE = 30;

// การ์ดบนมือถือแทนตาราง — แสดงทีละ 30 แล้วกด "ดูเพิ่ม" ได้ จะได้ไม่ตัดข้อมูลทิ้งเงียบๆ
function MobileCardList<T>({ rows, empty, render }: { rows: T[]; empty: string; render: (row: T, idx: number) => ReactNode }) {
    const [limit, setLimit] = useState(MOBILE_PAGE);
    if (rows.length === 0) return <EmptyState className="md:hidden">{empty}</EmptyState>;
    return (
        <div className="space-y-2 md:hidden">
            {rows.slice(0, limit).map((row, idx) => render(row, idx))}
            {rows.length > limit && (
                <div className="flex flex-col items-center gap-1.5 pt-1">
                    <span className="text-[11px] text-muted-foreground">
                        {tr('common.showingRange', { 0: 1, 1: limit.toLocaleString('en-US'), 2: rows.length.toLocaleString('en-US') })}
                    </span>
                    <Button type="button" size="sm" variant="outline" className="w-full" onClick={() => setLimit((n) => n + MOBILE_PAGE)}>
                        {tr('common.loadMore')}
                    </Button>
                </div>
            )}
        </div>
    );
}

const KIND_BADGE = byLang((): Record<CustomSummaryChannelGroup, { label: string; className: string }> => ({
    text: { label: tr('common.messages'), className: 'border-highlight/30 bg-highlight/15 text-highlight' },
    voice: { label: tr('common.voiceChannels'), className: 'border-info/30 bg-info/15 text-info' },
    devops: { label: 'DevOps', className: 'border-purple-500/30 bg-purple-500/15 text-purple-700 dark:text-purple-300' },
}));

const SOURCE_BADGE: Record<CustomSummaryLogRow['source'], { label: string; className: string }> = {
    activity: { label: 'Discord', className: 'border-success/30 bg-success/15 text-success' },
    pr: { label: 'GitHub PR', className: 'border-purple-500/30 bg-purple-500/15 text-purple-700 dark:text-purple-300' },
    grafana: { label: 'Grafana', className: 'border-info/30 bg-info/15 text-info' },
    jira: { label: 'Jira', className: 'border-warning/30 bg-warning/15 text-warning' },
};

/** ตารางสรุปแยกตามห้อง, อันดับผู้ใช้งานสูงสุด และตัวอย่างรายการ Log รายบรรทัด */
export function SummaryTables({ summary, installedPlugins }: { summary: CustomSummaryResponse; installedPlugins?: PluginId[] }) {
    const [channelSearch, setChannelSearch] = useState('');
    const [userSearch, setUserSearch] = useState('');
    const [showDetailedPreview, setShowDetailedPreview] = useState(false);

    const pluginSource = installedPlugins ?? summary.installedPlugins;
    const hasPlugin = (id: PluginId) => (pluginSource ? pluginSource.includes(id) : true);
    const prInstalled = hasPlugin('github-pr');
    const grafanaInstalled = hasPlugin('grafana-alert');
    const jiraInstalled = hasPlugin('jira-card');
    const anyPluginInstalled = prInstalled || grafanaInstalled || jiraInstalled;

    const contributorRows = useMemo(
        () => (prInstalled ? summary.topContributors : summary.topContributors.filter((c) => !c.userId.startsWith('github:'))),
        [summary.topContributors, prInstalled],
    );

    const channelExtraHeader = anyPluginInstalled
        ? [...(prInstalled ? ['PR'] : []), ...(grafanaInstalled ? ['Alert'] : []), ...(jiraInstalled ? ['Jira'] : []), tr('customSummary.other')].join(' / ')
        : tr('customSummary.otherEventsCol');

    const channelColumns = useMemo<ColumnDef<CustomSummaryChannelRow>[]>(
        () => [
            {
                accessorKey: 'channelName',
                header: tr('customSummary.channel'),
                cell: ({ row }) => (
                    <div className="min-w-0">
                        <div className="font-medium text-foreground">#{row.original.channelName}</div>
                        <div className="text-[11px] text-muted-foreground">{row.original.channelId}</div>
                    </div>
                ),
            },
            {
                accessorKey: 'kind',
                header: tr('common.type'),
                cell: ({ row }) => {
                    const displayKind = !anyPluginInstalled && row.original.kind === 'devops' ? 'text' : row.original.kind;
                    const meta = KIND_BADGE()[displayKind];
                    return (
                        <Badge variant="outline" className={meta.className}>
                            {meta.label}
                        </Badge>
                    );
                },
            },
            {
                accessorKey: 'messages',
                header: tr('customSummary.messages'),
                cell: ({ row }) => (
                    <span className={row.original.messages > 0 ? 'font-medium text-foreground tabular-nums' : 'text-muted-foreground'}>
                        {row.original.messages > 0 ? row.original.messages.toLocaleString('en-US') : '-'}
                    </span>
                ),
            },
            {
                accessorKey: 'voiceSeconds',
                header: tr('customSummary.totalTalkTime'),
                cell: ({ row }) =>
                    row.original.voiceSeconds > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-info">
                            <Volume2 className="size-3.5 shrink-0" />
                            {formatThaiDuration(row.original.voiceSeconds)}
                        </span>
                    ) : (
                        <span className="text-muted-foreground">-</span>
                    ),
            },
            {
                id: 'prAndAlerts',
                header: channelExtraHeader,
                accessorFn: (row) =>
                    (prInstalled ? row.prEvents : 0) + (grafanaInstalled ? row.grafanaAlerts : 0) + (jiraInstalled ? row.jiraCards : 0) + row.otherEvents,
                cell: ({ row }) => {
                    const r = row.original;
                    const prCount = prInstalled ? r.prEvents : 0;
                    const grafanaCount = grafanaInstalled ? r.grafanaAlerts : 0;
                    const jiraCount = jiraInstalled ? r.jiraCards : 0;
                    const total = prCount + grafanaCount + jiraCount + r.otherEvents;
                    if (total === 0) return <span className="text-muted-foreground">-</span>;
                    return (
                        <div className="flex flex-wrap gap-1.5 text-xs">
                            {prCount > 0 && <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-700 dark:text-purple-300">PR {prCount}</span>}
                            {grafanaCount > 0 && <span className="rounded bg-info/15 px-1.5 py-0.5 text-info">Alert {grafanaCount}</span>}
                            {jiraCount > 0 && <span className="rounded bg-warning/15 px-1.5 py-0.5 text-warning">Jira {jiraCount}</span>}
                            {r.otherEvents > 0 && (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                                    {tr('customSummary.other')} {r.otherEvents}
                                </span>
                            )}
                        </div>
                    );
                },
            },
        ],
        [anyPluginInstalled, channelExtraHeader, grafanaInstalled, jiraInstalled, prInstalled],
    );

    const contributorColumns = useMemo<ColumnDef<CustomSummaryContributorRow>[]>(
        () => [
            {
                id: 'rank',
                header: tr('common.rank'),
                enableSorting: false,
                cell: ({ row }) => <RankBadge rank={row.index + 1} />,
            },
            {
                accessorKey: 'userName',
                header: tr('customSummary.userUserId'),
                cell: ({ row }) => (
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-foreground">{row.original.userName}</span>
                            {row.original.isBot && (
                                <Badge variant="outline" className="border-border bg-muted px-1.5 text-[10px] text-muted-foreground">
                                    BOT
                                </Badge>
                            )}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">{row.original.userId}</div>
                    </div>
                ),
            },
            {
                accessorKey: 'voiceSeconds',
                header: tr('customSummary.totalVoiceTime'),
                cell: ({ row }) =>
                    row.original.voiceSeconds > 0 ? (
                        <div>
                            <div className="font-medium text-info">{formatThaiDuration(row.original.voiceSeconds)}</div>
                            <div className="text-[11px] text-muted-foreground">
                                {row.original.voiceSessions} {tr('customSummary.sessions')}
                            </div>
                        </div>
                    ) : (
                        <span className="text-muted-foreground">-</span>
                    ),
            },
            {
                accessorKey: 'messages',
                header: tr('common.messagesSent'),
                cell: ({ row }) => (
                    <span className={row.original.messages > 0 ? 'font-medium text-foreground tabular-nums' : 'text-muted-foreground'}>
                        {row.original.messages > 0 ? row.original.messages.toLocaleString('en-US') : '-'}
                    </span>
                ),
            },
            {
                accessorKey: 'commandsUsed',
                header: tr('common.command'),
                cell: ({ row }) => (
                    <span className={row.original.commandsUsed > 0 ? 'font-medium text-foreground tabular-nums' : 'text-muted-foreground'}>
                        {row.original.commandsUsed > 0 ? row.original.commandsUsed.toLocaleString('en-US') : '-'}
                    </span>
                ),
            },
            ...(prInstalled || jiraInstalled
                ? [
                      {
                          id: 'prJira',
                          header: prInstalled && jiraInstalled ? tr('customSummary.prJiraActivity') : prInstalled ? 'GitHub PR' : 'Jira Card',
                          accessorFn: (row) => (prInstalled ? row.prActivity : 0) + (jiraInstalled ? row.jiraTickets : 0),
                          cell: ({ row }) => {
                              const prActivity = prInstalled ? row.original.prActivity : 0;
                              const jiraTickets = jiraInstalled ? row.original.jiraTickets : 0;
                              if (prActivity + jiraTickets === 0) return <span className="text-muted-foreground">-</span>;
                              return (
                                  <div className="flex flex-wrap gap-1.5 text-xs">
                                      {prActivity > 0 && (
                                          <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-700 dark:text-purple-300">{prActivity} PR</span>
                                      )}
                                      {jiraTickets > 0 && <span className="rounded bg-warning/15 px-1.5 py-0.5 text-warning">{jiraTickets} Jira</span>}
                                  </div>
                              );
                          },
                      } satisfies ColumnDef<CustomSummaryContributorRow>,
                  ]
                : []),
        ],
        [jiraInstalled, prInstalled],
    );

    const logColumns = useMemo<ColumnDef<CustomSummaryLogRow>[]>(
        () => [
            {
                accessorKey: 'createdAt',
                header: tr('common.time'),
                cell: ({ row }) => (
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{formatBangkokShortTime(row.original.createdAt)}</span>
                ),
            },
            {
                accessorKey: 'eventLabel',
                header: tr('common.event'),
                cell: ({ row }) => {
                    const badge = SOURCE_BADGE[row.original.source];
                    return (
                        <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className={cn('text-[10px]', badge.className)}>
                                {badge.label}
                            </Badge>
                            <span className="text-xs font-medium text-foreground">{row.original.eventLabel}</span>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'userName',
                header: tr('common.actor'),
                cell: ({ row }) => <span className="text-xs text-foreground">{row.original.userName || row.original.userId || '-'}</span>,
            },
            {
                accessorKey: 'channelName',
                header: tr('common.channel'),
                cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.channelName ? `#${row.original.channelName}` : '-'}</span>,
            },
            {
                accessorKey: 'summary',
                header: tr('common.details'),
                cell: ({ row }) => <span className="line-clamp-2 text-xs text-muted-foreground">{row.original.summary}</span>,
            },
        ],
        [],
    );

    return (
        <div className="space-y-4">
            {/* ตารางที่ 1: สรุปตามห้อง */}
            <Card className="rounded-xl border-border bg-card">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-base text-foreground">
                            <FileSpreadsheet className="size-4 text-success" />

                            {tr('customSummary.table1SummaryByChannel')}
                        </CardTitle>
                        <CardDescription className="text-xs text-muted-foreground">
                            {anyPluginInstalled ? tr('customSummary.channelNameTypeMessageCountTotal') : tr('customSummary.channelTableDescCore')}
                        </CardDescription>
                    </div>
                    <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={channelSearch}
                            onChange={(e) => setChannelSearch(e.target.value)}
                            placeholder={tr('customSummary.filterChannelsInTheTable')}
                            className="h-8 border-border bg-background pl-8 text-xs text-foreground"
                        />
                    </div>
                </CardHeader>
                <CardContent>
                    {summary.channelBreakdown.length === 0 ? (
                        <EmptyState>{tr('customSummary.noPerChannelActivityForThe')}</EmptyState>
                    ) : (
                        <>
                            <MobileCardList
                                rows={summary.channelBreakdown.filter(
                                    (row) => !channelSearch.trim() || row.channelName.toLowerCase().includes(channelSearch.trim().toLowerCase()),
                                )}
                                empty={tr('customSummary.noChannelsMatchYourSearch')}
                                render={(row) => (
                                    <div key={row.channelId} className="rounded-xl border border-border/80 bg-background/50 p-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="truncate text-sm font-semibold">#{row.channelName}</p>
                                            <Badge variant="outline" className="shrink-0 text-[10px]">
                                                {row.totalActivity.toLocaleString('en-US')}
                                            </Badge>
                                        </div>
                                        <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border/60 pt-2 text-[11px] tabular-nums">
                                            <div>
                                                <span className="text-muted-foreground">{tr('common.messages')}</span>
                                                <p className="font-semibold">{row.messages.toLocaleString('en-US')}</p>
                                            </div>
                                            <div>
                                                <span className="text-muted-foreground">{tr('common.voiceChannels')}</span>
                                                <p className="font-semibold">{row.voiceMinutes.toLocaleString('en-US')}m</p>
                                            </div>
                                            <div>
                                                <span className="text-muted-foreground">{tr('common.joins')}</span>
                                                <p className="font-semibold">{row.voiceJoins.toLocaleString('en-US')}</p>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            />
                            <div className="hidden md:block">
                                <DataTable
                                    columns={channelColumns}
                                    data={summary.channelBreakdown}
                                    globalFilter={channelSearch}
                                    className="border-border bg-background/40"
                                    empty={tr('customSummary.noChannelsMatchYourSearch')}
                                />
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>

            {/* ตารางที่ 2: อันดับผู้ใช้งานสูงสุด */}
            <Card className="rounded-xl border-border bg-card">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-base text-foreground">
                            <Trophy className="size-4 text-warning" />

                            {tr('customSummary.table2TopUsers')}
                        </CardTitle>
                        <CardDescription className="text-xs text-muted-foreground">
                            {prInstalled || jiraInstalled ? tr('customSummary.rankedByVoiceTimeMessageCount') : tr('customSummary.contributorTableDescCore')}
                        </CardDescription>
                    </div>
                    <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                            placeholder={tr('customSummary.searchUsernameOrUserId')}
                            className="h-8 border-border bg-background pl-8 text-xs text-foreground"
                        />
                    </div>
                </CardHeader>
                <CardContent>
                    {contributorRows.length === 0 ? (
                        <EmptyState>{tr('customSummary.noUsersWithActivityInThe')}</EmptyState>
                    ) : (
                        <>
                            <MobileCardList
                                rows={contributorRows.filter(
                                    (row) =>
                                        !userSearch.trim() ||
                                        row.userName.toLowerCase().includes(userSearch.trim().toLowerCase()) ||
                                        row.userId.includes(userSearch.trim()),
                                )}
                                empty={tr('customSummary.noUsersMatchYourSearch')}
                                render={(row) => (
                                    <div key={row.userId} className="rounded-xl border border-border/80 bg-background/50 p-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                                                    <span className="text-xs text-muted-foreground">#{contributorRows.indexOf(row) + 1}</span>
                                                    {row.userName}
                                                    {row.isBot && <Badge variant="secondary">BOT</Badge>}
                                                </p>
                                                <p className="truncate font-mono text-[10px] text-muted-foreground">{row.userId}</p>
                                            </div>
                                            <span className="shrink-0 text-sm font-bold text-primary tabular-nums">
                                                {row.totalScore.toLocaleString('en-US')}
                                            </span>
                                        </div>
                                        <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border/60 pt-2 text-[11px] tabular-nums">
                                            <div>
                                                <span className="text-muted-foreground">{tr('common.messages')}</span>
                                                <p className="font-semibold">{row.messages.toLocaleString('en-US')}</p>
                                            </div>
                                            <div>
                                                <span className="text-muted-foreground">{tr('common.voiceChannels')}</span>
                                                <p className="font-semibold">{row.voiceMinutes.toLocaleString('en-US')}m</p>
                                            </div>
                                            <div>
                                                <span className="text-muted-foreground">{tr('common.command')}</span>
                                                <p className="font-semibold">{row.commandsUsed.toLocaleString('en-US')}</p>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            />
                            <div className="hidden md:block">
                                <DataTable
                                    columns={contributorColumns}
                                    data={contributorRows}
                                    globalFilter={userSearch}
                                    className="border-border bg-background/40"
                                    empty={tr('customSummary.noUsersMatchYourSearch')}
                                />
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>

            {/* ตารางที่ 3: รายการ Log รายบรรทัด (ย่อ/ขยายได้) */}
            <Card className="rounded-xl border-border bg-card">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-base text-foreground">
                            <ListTree className="size-4 text-highlight" />
                            {tr('customSummary.lineByLineLog')}
                            {summary.detailedLogs.length} {tr('customSummary.mostRecent')}
                        </CardTitle>
                        <CardDescription className="text-xs text-muted-foreground">
                            {tr('customSummary.usedAsTheAppendixWhenExporting')}
                            {summary.detailedLogsTruncated && tr('customSummary.showingUpToTheLatest200')}
                        </CardDescription>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setShowDetailedPreview((prev) => !prev)}
                        className="w-full border-border bg-background text-xs text-foreground hover:bg-muted sm:w-auto"
                    >
                        {showDetailedPreview ? (
                            <>
                                <ChevronUp className="mr-1.5 size-3.5" />

                                {tr('customSummary.hideLineByLineTable')}
                            </>
                        ) : (
                            <>
                                <ChevronDown className="mr-1.5 size-3.5" />

                                {tr('customSummary.previewLineByLineLog')}
                            </>
                        )}
                    </Button>
                </CardHeader>
                {showDetailedPreview && (
                    <CardContent>
                        {summary.detailedLogs.length === 0 ? (
                            <EmptyState>{tr('customSummary.noLogEntriesInThisScope')}</EmptyState>
                        ) : (
                            <>
                                <MobileCardList
                                    rows={summary.detailedLogs}
                                    empty={tr('customSummary.noLogEntriesInThisScope')}
                                    render={(log) => (
                                        <div key={log.id} className="rounded-xl border border-border/80 bg-background/50 p-3 text-xs">
                                            <div className="flex items-center justify-between gap-2">
                                                <Badge variant="outline" className="text-[10px]">
                                                    {log.eventLabel}
                                                </Badge>
                                                <span className="text-[10px] text-muted-foreground">{formatBangkokShortTime(log.createdAt)}</span>
                                            </div>
                                            <p className="mt-1.5 font-medium text-foreground">
                                                {log.userName ?? '-'}
                                                {log.channelName && <span className="font-normal text-muted-foreground"> · #{log.channelName}</span>}
                                            </p>
                                            <p className="mt-1 line-clamp-2 text-muted-foreground">{log.summary}</p>
                                        </div>
                                    )}
                                />
                                <div className="hidden md:block">
                                    <DataTable columns={logColumns} data={summary.detailedLogs} className="border-border bg-background/40" />
                                </div>
                            </>
                        )}
                    </CardContent>
                )}
            </Card>
        </div>
    );
}
