import { useMemo, useState } from 'react';
import { pm25LevelInfo, roundPm25, type Pm25MonitorSummary } from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts';
import { pm25ChartBlobQuery, pm25DetailQuery } from '@/api/pm25';
import { MapPin, RefreshCw, Wind } from '@/components/icons';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useObjectUrl } from '@/hooks/use-object-url';
import { dateLocale, useT } from '@/lib/i18n';
import { Pm25LevelBadge } from './pm25-level-badge';

const CHART_CONFIG: ChartConfig = {
    pm25: { label: 'PM2.5 (µg/m³)', color: '#f97316' },
};

function formatTickTime(iso: string): string {
    return new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
}

export function Pm25ChartCard({
    guildId,
    monitors,
    selectedMonitorId,
    onSelectMonitor,
}: {
    guildId: string;
    monitors: Pm25MonitorSummary[];
    selectedMonitorId: number | null;
    onSelectMonitor: (monitorId: number) => void;
}) {
    const t = useT();
    const [tab, setTab] = useState<'forecast' | 'history' | 'preview'>('forecast');
    const [previewKey, setPreviewKey] = useState(1);

    const activeId = selectedMonitorId && monitors.some((m) => m.id === selectedMonitorId) ? selectedMonitorId : (monitors[0]?.id ?? null);

    const { data, isLoading, isFetching, error, refetch } = useQuery({
        ...pm25DetailQuery(guildId, activeId ?? 0),
        enabled: activeId !== null,
    });

    const currentMonitor = data?.monitor ?? monitors.find((m) => m.id === activeId);
    const chartCacheKey = `${previewKey}:${currentMonitor?.lastCheckedAt ?? ''}:${currentMonitor?.updatedAt ?? ''}`;
    const previewQuery = useQuery({
        ...pm25ChartBlobQuery(guildId, activeId ?? 0, chartCacheKey),
        enabled: activeId !== null && tab === 'preview',
    });
    const previewUrl = useObjectUrl(previewQuery.data);

    const forecastData = useMemo(
        () =>
            (data?.forecast24h ?? []).map((pt) => ({
                time: formatTickTime(pt.time),
                pm25: pt.pm25,
                pm10: pt.pm10,
            })),
        [data?.forecast24h],
    );

    const historyData = useMemo(
        () =>
            (data?.series24h ?? []).map((pt) => ({
                time: formatTickTime(pt.checkedAt),
                pm25: pt.pm25,
                pm10: pt.pm10,
            })),
        [data?.series24h],
    );

    if (monitors.length === 0) return null;

    const accentColor = pm25LevelInfo(currentMonitor?.lastPm25).color;

    const handleRefresh = () => {
        setPreviewKey((k) => k + 1);
        void refetch();
    };

    return (
        <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Wind className="size-4 text-orange-500" />
                        {t('pm25.chartTitle')}
                    </CardTitle>
                    <CardDescription>{t('pm25.chartDesc')}</CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <Select value={activeId !== null ? String(activeId) : ''} onValueChange={(v) => onSelectMonitor(Number(v))}>
                        <SelectTrigger aria-label={t('pm25.displayName')} className="w-56">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {monitors.map((item) => (
                                <SelectItem key={item.id} value={String(item.id)}>
                                    {item.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button type="button" variant="outline" size="icon" aria-label={t('common.refresh')} disabled={isFetching} onClick={handleRefresh}>
                        <RefreshCw className={isFetching ? 'size-4 animate-spin' : 'size-4'} />
                    </Button>
                </div>
            </CardHeader>

            <CardContent className="space-y-4">
                {currentMonitor && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Pm25LevelBadge value={currentMonitor.lastPm25} />
                        <Badge variant="outline">
                            {t('pm25.threshold')}: <strong className="ml-1 text-foreground">≥ {roundPm25(currentMonitor.threshold)} µg/m³</strong>
                        </Badge>
                        {currentMonitor.avg24h !== null && (
                            <Badge variant="outline">
                                {t('pm25.colStats24h')}:{' '}
                                <strong className="ml-1 text-foreground">
                                    {currentMonitor.avg24h} / {currentMonitor.max24h} µg/m³
                                </strong>
                            </Badge>
                        )}
                    </div>
                )}

                <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
                    <TabsList>
                        <TabsTrigger value="forecast">{t('pm25.tabForecast')}</TabsTrigger>
                        <TabsTrigger value="history">{t('pm25.tabHistory')}</TabsTrigger>
                        <TabsTrigger value="preview">{t('pm25.tabDiscordPreview')}</TabsTrigger>
                    </TabsList>

                    <TabsContent value="forecast" className="pt-3">
                        {isLoading ? (
                            <Skeleton className="h-64 w-full rounded-xl" />
                        ) : error ? (
                            <ErrorState error={error} onRetry={() => void refetch()} />
                        ) : forecastData.length === 0 ? (
                            <EmptyState>{t('pm25.noForecastData')}</EmptyState>
                        ) : (
                            <ChartContainer config={CHART_CONFIG} className="aspect-auto h-64 w-full">
                                <AreaChart data={forecastData} margin={{ left: -8, right: 16, top: 10 }}>
                                    <defs>
                                        <linearGradient id="pm25ForecastFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor={accentColor} stopOpacity={0.35} />
                                            <stop offset="95%" stopColor={accentColor} stopOpacity={0.02} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid vertical={false} stroke="var(--border)" />
                                    <XAxis dataKey="time" tickLine={false} axisLine={false} minTickGap={24} />
                                    <YAxis tickLine={false} axisLine={false} width={44} />
                                    <ChartTooltip content={<ChartTooltipContent />} />
                                    {currentMonitor && (
                                        <ReferenceLine
                                            y={currentMonitor.threshold}
                                            stroke="#f97316"
                                            strokeDasharray="6 4"
                                            label={{ value: `${currentMonitor.threshold}`, position: 'right', fill: '#f97316', fontSize: 11 }}
                                        />
                                    )}
                                    <ReferenceLine y={75} stroke="#ef4444" strokeDasharray="3 3" strokeOpacity={0.5} />
                                    <Area
                                        type="monotone"
                                        dataKey="pm25"
                                        stroke={accentColor}
                                        strokeWidth={2.5}
                                        fill="url(#pm25ForecastFill)"
                                        isAnimationActive={false}
                                    />
                                </AreaChart>
                            </ChartContainer>
                        )}
                    </TabsContent>

                    <TabsContent value="history" className="pt-3">
                        {isLoading ? (
                            <Skeleton className="h-64 w-full rounded-xl" />
                        ) : error ? (
                            <ErrorState error={error} onRetry={() => void refetch()} />
                        ) : historyData.length === 0 ? (
                            <EmptyState>{t('pm25.noHistoryData')}</EmptyState>
                        ) : (
                            <ChartContainer config={CHART_CONFIG} className="aspect-auto h-64 w-full">
                                <AreaChart data={historyData} margin={{ left: -8, right: 16, top: 10 }}>
                                    <defs>
                                        <linearGradient id="pm25HistoryFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.35} />
                                            <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid vertical={false} stroke="var(--border)" />
                                    <XAxis dataKey="time" tickLine={false} axisLine={false} minTickGap={24} />
                                    <YAxis tickLine={false} axisLine={false} width={44} />
                                    <ChartTooltip content={<ChartTooltipContent />} />
                                    {currentMonitor && <ReferenceLine y={currentMonitor.threshold} stroke="#f97316" strokeDasharray="6 4" />}
                                    <Area
                                        type="monotone"
                                        dataKey="pm25"
                                        stroke="#0ea5e9"
                                        strokeWidth={2.5}
                                        fill="url(#pm25HistoryFill)"
                                        isAnimationActive={false}
                                    />
                                </AreaChart>
                            </ChartContainer>
                        )}
                    </TabsContent>

                    <TabsContent value="preview" className="pt-3">
                        {activeId !== null &&
                            (previewQuery.isLoading ? (
                                <Skeleton className="h-64 w-full rounded-xl" />
                            ) : previewQuery.error ? (
                                <ErrorState error={previewQuery.error} onRetry={() => void previewQuery.refetch()} />
                            ) : previewUrl ? (
                                <div className="overflow-hidden rounded-xl border bg-[#181A20]">
                                    <img src={previewUrl} alt={currentMonitor?.name ?? 'PM2.5 chart'} className="h-auto w-full object-contain" />
                                </div>
                            ) : null)}
                    </TabsContent>
                </Tabs>

                {data && data.nearbyStations.length > 0 && (
                    <div className="space-y-2 border-t pt-4">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <MapPin className="size-3.5 text-orange-500" />
                            {t('pm25.nearbyStations')}
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {data.nearbyStations.map((st) => (
                                <div key={st.stationId} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2">
                                    <div className="min-w-0">
                                        <div className="truncate text-xs font-medium text-foreground">{st.nameTh}</div>
                                        <div className="truncate text-[11px] text-muted-foreground">
                                            {st.distanceKm !== undefined ? t('pm25.distanceKm', { 0: st.distanceKm }) : st.areaTh}
                                        </div>
                                    </div>
                                    <Pm25LevelBadge value={st.pm25} compact />
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
