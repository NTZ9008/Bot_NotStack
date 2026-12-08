import { useCallback, useMemo, useState } from 'react';
import type { CreatePm25MonitorInput, GuildChannel, GuildRole, Pm25MonitorSummary, UpdatePm25MonitorInput } from '@notstack/shared';
import { roundPm25 } from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { guildChannelsQuery, guildRolesQuery } from '@/api/guilds';
import { pm25OverviewQuery, usePm25Mutations } from '@/api/pm25';
import { channelLabel } from '@/components/channel-select';
import { useConfirm } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table';
import { AlertTriangle, BarChart3, BellRing, CheckCircle2, Globe, MapPin, Pencil, Play, Plus, RefreshCw, Trash2, Webhook, Wind } from '@/components/icons';
import { PageHeader } from '@/components/page-header';
import { PluginRouteGuard } from '@/components/plugin-gate';
import { SearchInput } from '@/components/search-input';
import { PrBotBodySkeleton } from '@/components/skeleton/guild-pages';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Pm25ChartCard } from '@/features/pm25/pm25-chart-card';
import { Pm25LevelBadge } from '@/features/pm25/pm25-level-badge';
import { Pm25MonitorDialog, type Pm25MonitorPreset } from '@/features/pm25/pm25-monitor-dialog';
import { ThailandRankingCard } from '@/features/pm25/thailand-ranking-card';
import { useGuildId } from '@/hooks/use-guild';
import { errorMessage } from '@/lib/api';
import { formatTimeAgo } from '@/lib/format';
import { tr, useT } from '@/lib/i18n';

const EMPTY_CHANNELS: GuildChannel[] = [];
const EMPTY_ROLES: GuildRole[] = [];

export const Route = createFileRoute('/_app/servers/$guildId/_manage/pm25')({
    loader: ({ context, params }) => {
        if (!context.guild.installedPlugins?.includes('pm25-monitor')) return;
        return Promise.all([
            context.queryClient.ensureQueryData(pm25OverviewQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildChannelsQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildRolesQuery(params.guildId)).catch(() => undefined),
        ]);
    },
    component: Pm25Page,
});

function Pm25Page() {
    return (
        <PluginRouteGuard pluginId="pm25-monitor" help="pm25" title={tr('pm25.pageTitle')} description={tr('pm25.pageDescription')}>
            {() => <Pm25PageContent />}
        </PluginRouteGuard>
    );
}

function Pm25PageContent() {
    const t = useT();
    const guildId = useGuildId();
    const confirm = useConfirm();

    const { data, isLoading, isFetching, error, refetch } = useQuery(pm25OverviewQuery(guildId));
    const { data: channels = EMPTY_CHANNELS } = useQuery(guildChannelsQuery(guildId));
    const { data: roles = EMPTY_ROLES } = useQuery(guildRolesQuery(guildId));
    const { create, update, remove, checkNow, testAlert } = usePm25Mutations(guildId);

    const [search, setSearch] = useState('');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editingMonitor, setEditingMonitor] = useState<Pm25MonitorSummary | null>(null);
    const [dialogPreset, setDialogPreset] = useState<Pm25MonitorPreset | null>(null);
    const [selectedMonitorId, setSelectedMonitorId] = useState<number | null>(null);
    const [checkingId, setCheckingId] = useState<number | null>(null);
    const [testingId, setTestingId] = useState<number | null>(null);

    const monitors = useMemo(() => data?.monitors ?? [], [data?.monitors]);
    const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);

    const openCreate = (preset?: Pm25MonitorPreset) => {
        setEditingMonitor(null);
        setDialogPreset(preset ?? null);
        setDialogOpen(true);
    };

    const openEdit = useCallback((monitor: Pm25MonitorSummary) => {
        setEditingMonitor(monitor);
        setDialogPreset(null);
        setDialogOpen(true);
    }, []);

    const handleSubmitDialog = async (payload: CreatePm25MonitorInput | UpdatePm25MonitorInput) => {
        try {
            if (editingMonitor) {
                await update.mutateAsync({ id: editingMonitor.id, body: payload });
                toast.success(t('pm25.updatedToast'));
            } else {
                const created = await create.mutateAsync(payload as CreatePm25MonitorInput);
                setSelectedMonitorId(created.id);
                toast.success(t('pm25.createdToast'));
            }
            setDialogOpen(false);
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };

    const handleDelete = useCallback(
        async (monitor: Pm25MonitorSummary) => {
            const ok = await confirm({
                title: t('pm25.confirmDeleteTitle', { 0: monitor.name }),
                description: t('pm25.confirmDeleteDesc'),
                confirmText: t('common.delete'),
                destructive: true,
            });
            if (!ok) return;
            try {
                await remove.mutateAsync(monitor.id);
                toast.success(t('pm25.deletedToast'));
                setSelectedMonitorId((prev) => (prev === monitor.id ? null : prev));
            } catch (err) {
                toast.error(errorMessage(err));
            }
        },
        [confirm, remove, t],
    );

    const handleCheckNow = useCallback(
        async (monitor: Pm25MonitorSummary) => {
            setCheckingId(monitor.id);
            try {
                await checkNow.mutateAsync(monitor.id);
                setSelectedMonitorId(monitor.id);
                toast.success(t('pm25.checkedToast', { 0: monitor.name }));
            } catch (err) {
                toast.error(errorMessage(err));
            } finally {
                setCheckingId(null);
            }
        },
        [checkNow, t],
    );

    const handleTestAlert = useCallback(
        async (monitor: Pm25MonitorSummary) => {
            setTestingId(monitor.id);
            try {
                const res = await testAlert.mutateAsync(monitor.id);
                if (res.discordSent && monitor.webhookUrl && !res.webhookSent) {
                    toast.warning(t('pm25.webhookPartialFailToast'));
                } else if (res.discordSent || res.webhookSent) {
                    toast.success(t('pm25.testAlertSentToast', { 0: monitor.name }));
                } else {
                    toast.error(t('pm25.testAlertFailedToast'));
                }
            } catch (err) {
                toast.error(errorMessage(err));
            } finally {
                setTestingId(null);
            }
        },
        [t, testAlert],
    );

    const handleToggleEnabled = useCallback(
        async (monitor: Pm25MonitorSummary, nextEnabled: boolean) => {
            try {
                await update.mutateAsync({ id: monitor.id, body: { enabled: nextEnabled } });
            } catch (err) {
                toast.error(errorMessage(err));
            }
        },
        [update],
    );

    const columns = useMemo<ColumnDef<Pm25MonitorSummary>[]>(
        () => [
        {
            accessorKey: 'name',
            header: t('pm25.colLocation'),
            cell: ({ row }) => (
                <div className="min-w-44">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                        <MapPin className="size-3.5 shrink-0 text-orange-500" />
                        <span>{row.original.name}</span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{row.original.lastStationName ?? `${row.original.lat}, ${row.original.lon}`}</div>
                </div>
            ),
        },
        {
            accessorKey: 'lastPm25',
            header: t('pm25.colCurrent'),
            cell: ({ row }) => (
                <div className="space-y-0.5">
                    <Pm25LevelBadge value={row.original.lastPm25} />
                    {row.original.lastCheckedAt && <div className="text-[11px] text-muted-foreground">{formatTimeAgo(row.original.lastCheckedAt)}</div>}
                </div>
            ),
        },
        {
            accessorKey: 'lastAlertState',
            header: t('pm25.colState'),
            cell: ({ row }) =>
                row.original.lastAlertState === 'ALERT' ? (
                    <Badge className="gap-1 border border-orange-500/30 bg-orange-500/12 text-orange-600 hover:bg-orange-500/15 dark:text-orange-400">
                        <AlertTriangle className="size-3" />
                        {t('pm25.stateAlert')}
                    </Badge>
                ) : (
                    <Badge className="gap-1 border border-success/30 bg-success/12 text-success hover:bg-success/15">
                        <CheckCircle2 className="size-3" />
                        {t('pm25.stateNormal')}
                    </Badge>
                ),
        },
        {
            id: 'stats24h',
            header: t('pm25.colStats24h'),
            cell: ({ row }) => (
                <div className="text-xs tabular-nums">
                    <div className="font-medium text-foreground">
                        {row.original.avg24h !== null ? `${row.original.avg24h} / ${row.original.max24h} µg/m³` : '—'}
                    </div>
                    <div className="text-[11px] text-muted-foreground">{t('pm25.readingsCount', { 0: row.original.checks24hCount })}</div>
                </div>
            ),
        },
        {
            accessorKey: 'threshold',
            header: t('pm25.colThreshold'),
            cell: ({ row }) => (
                <div className="text-xs tabular-nums">
                    <div className="font-medium text-foreground">≥ {roundPm25(row.original.threshold)} µg/m³</div>
                    <div className="text-[11px] text-muted-foreground">{t('pm25.everyMinutes', { 0: row.original.intervalMinutes })}</div>
                </div>
            ),
        },
        {
            id: 'channel',
            header: t('pm25.colChannel'),
            cell: ({ row }) => {
                const roleName = row.original.mentionRoleId ? (roleMap.get(row.original.mentionRoleId) ?? row.original.mentionRoleId) : null;
                return (
                    <div className="space-y-1 text-xs">
                        <div className="text-foreground">{channelLabel(channels, row.original.channelId) ?? row.original.channelId}</div>
                        <div className="flex flex-wrap gap-1">
                            {roleName && (
                                <Badge variant="outline" className="text-[10px]">
                                    @{roleName}
                                </Badge>
                            )}
                            {row.original.webhookUrl && (
                                <Badge variant="secondary" className="gap-1 text-[10px]">
                                    <Webhook className="size-2.5" />
                                    {t('pm25.webhookConnected')}
                                </Badge>
                            )}
                        </div>
                    </div>
                );
            },
        },
        {
            accessorKey: 'enabled',
            header: t('pm25.colEnabled'),
            cell: ({ row }) => (
                <Switch
                    checked={row.original.enabled}
                    onCheckedChange={(checked) => void handleToggleEnabled(row.original, checked)}
                    aria-label={row.original.name}
                />
            ),
        },
        {
            id: 'actions',
            header: () => <span className="sr-only">{t('common.actions')}</span>,
            enableSorting: false,
            cell: ({ row }) => {
                const item = row.original;
                return (
                    <div className="flex items-center justify-end gap-1">
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('pm25.checkNow')}
                            aria-label={t('pm25.checkNow')}
                            disabled={checkingId === item.id}
                            onClick={() => void handleCheckNow(item)}
                        >
                            {checkingId === item.id ? <Spinner className="size-4" /> : <Play className="size-4" />}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('pm25.testAlert')}
                            aria-label={t('pm25.testAlert')}
                            disabled={testingId === item.id}
                            onClick={() => void handleTestAlert(item)}
                        >
                            {testingId === item.id ? <Spinner className="size-4" /> : <BellRing className="size-4" />}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('pm25.viewChart')}
                            aria-label={t('pm25.viewChart')}
                            onClick={() => setSelectedMonitorId(item.id)}
                        >
                            <BarChart3 className="size-4" />
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('pm25.editMonitor')}
                            aria-label={t('pm25.editMonitor')}
                            onClick={() => openEdit(item)}
                        >
                            <Pencil className="size-4" />
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('common.delete')}
                            aria-label={t('common.delete')}
                            className="text-destructive hover:text-destructive"
                            onClick={() => void handleDelete(item)}
                        >
                            <Trash2 className="size-4" />
                        </Button>
                    </div>
                );
            },
        },
    ],
        [channels, checkingId, handleCheckNow, handleDelete, handleTestAlert, handleToggleEnabled, openEdit, roleMap, t, testingId],
    );

    const filteredMonitors = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return monitors;
        return monitors.filter((m) => m.name.toLowerCase().includes(q) || (m.lastStationName ?? '').toLowerCase().includes(q));
    }, [monitors, search]);

    const summary = data?.summary;
    const thailand = data?.thailand;

    return (
        <div className="space-y-6">
            <PageHeader
                help="pm25"
                title={t('pm25.pageTitle')}
                description={t('pm25.pageDescription')}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
                            <RefreshCw className={isFetching ? 'mr-1.5 size-4 animate-spin' : 'mr-1.5 size-4'} />
                            {t('common.refresh')}
                        </Button>
                        <Button type="button" size="sm" onClick={() => openCreate()}>
                            <Plus className="mr-1.5 size-4" />
                            {t('pm25.addMonitor')}
                        </Button>
                    </div>
                }
            />

            {isLoading ? (
                <PrBotBodySkeleton />
            ) : error ? (
                <ErrorState error={error} onRetry={() => void refetch()} />
            ) : (
                <>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Card>
                            <CardContent className="flex items-center justify-between p-4">
                                <div>
                                    <p className="text-xs text-muted-foreground">{t('pm25.kpiTotalMonitors')}</p>
                                    <p className="mt-1 text-2xl font-bold tabular-nums">{summary?.totalMonitors ?? 0}</p>
                                    <p className="text-[11px] text-muted-foreground">
                                        {summary?.enabledMonitors ?? 0} {t('pm25.kpiActive')}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-orange-500/12 p-2.5 text-orange-500">
                                    <Wind className="size-5" />
                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex items-center justify-between p-4">
                                <div>
                                    <p className="text-xs text-muted-foreground">{t('pm25.kpiAlerting')}</p>
                                    <p className="mt-1 text-2xl font-bold tabular-nums text-orange-500">{summary?.alertCount ?? 0}</p>
                                    <p className="text-[11px] text-muted-foreground">
                                        {summary?.normalCount ?? 0} {t('pm25.stateNormal')}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-destructive/12 p-2.5 text-destructive">
                                    <AlertTriangle className="size-5" />
                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex items-center justify-between p-4">
                                <div>
                                    <p className="text-xs text-muted-foreground">{t('pm25.kpiHighest')}</p>
                                    <p className="mt-1 text-2xl font-bold tabular-nums">
                                        {summary?.highestPm25 !== null && summary?.highestPm25 !== undefined ? `${summary.highestPm25}` : '—'}
                                        {summary?.highestPm25 !== null && summary?.highestPm25 !== undefined && (
                                            <span className="ml-1 text-xs font-normal text-muted-foreground">µg/m³</span>
                                        )}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                        {t('pm25.avgPrefix', {
                                            0: summary?.avgPm25 !== null && summary?.avgPm25 !== undefined ? `${summary.avgPm25} µg/m³` : '—',
                                        })}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-amber-500/12 p-2.5 text-amber-500">
                                    <BarChart3 className="size-5" />
                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex items-center justify-between p-4">
                                <div>
                                    <p className="text-xs text-muted-foreground">{t('pm25.kpiThailandAvg')}</p>
                                    <p className="mt-1 text-2xl font-bold tabular-nums">
                                        {thailand?.avgPm25 !== null && thailand?.avgPm25 !== undefined ? `${thailand.avgPm25}` : '—'}
                                        {thailand?.avgPm25 !== null && thailand?.avgPm25 !== undefined && (
                                            <span className="ml-1 text-xs font-normal text-muted-foreground">µg/m³</span>
                                        )}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                        {t('pm25.kpiOverStandard', {
                                            0: thailand?.overStandardCount ?? 0,
                                            1: thailand?.stationCount ?? 0,
                                        })}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-sky-500/12 p-2.5 text-sky-500">
                                    <Globe className="size-5" />
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    <Card>
                        <CardContent className="space-y-4 p-4 sm:p-5">
                            {monitors.length > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <SearchInput value={search} onChange={setSearch} placeholder={t('pm25.tableSearch')} className="w-full sm:w-72" />
                                </div>
                            )}

                            {monitors.length === 0 ? (
                                <EmptyState
                                    action={
                                        <Button type="button" size="sm" onClick={() => openCreate()}>
                                            <Plus className="mr-1.5 size-4" />
                                            {t('pm25.addMonitor')}
                                        </Button>
                                    }
                                >
                                    <div className="space-y-1">
                                        <p className="font-medium text-foreground">{t('pm25.emptyTitle')}</p>
                                        <p className="text-xs text-muted-foreground">{t('pm25.emptyDesc')}</p>
                                    </div>
                                </EmptyState>
                            ) : (
                                <DataTable columns={columns} data={filteredMonitors} />
                            )}
                        </CardContent>
                    </Card>

                    <Pm25ChartCard guildId={guildId} monitors={monitors} selectedMonitorId={selectedMonitorId} onSelectMonitor={setSelectedMonitorId} />

                    {thailand && <ThailandRankingCard snapshot={thailand} onTrackStation={(preset) => openCreate(preset)} />}
                </>
            )}

            <Pm25MonitorDialog
                guildId={guildId}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                monitor={editingMonitor}
                preset={dialogPreset}
                channels={channels}
                roles={roles}
                busy={create.isPending || update.isPending}
                onSubmit={handleSubmitDialog}
            />
        </div>
    );
}
