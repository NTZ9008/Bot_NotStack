import type { Pm25StationInfo, Pm25ThailandSnapshot } from '@notstack/shared';
import { Flame, Globe, Leaf, Plus } from '@/components/icons';
import { EmptyState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatTimeAgo } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { Pm25LevelBadge } from './pm25-level-badge';
import type { Pm25MonitorPreset } from './pm25-monitor-dialog';

function StationList({
    title,
    icon,
    stations,
    onTrack,
}: {
    title: string;
    icon: React.ReactNode;
    stations: Pm25StationInfo[];
    onTrack: (preset: Pm25MonitorPreset) => void;
}) {
    const t = useT();
    return (
        <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                {icon}
                {title}
            </div>
            <div className="space-y-2">
                {stations.map((st, idx) => (
                    <div
                        key={st.stationId}
                        className="flex items-center justify-between gap-2 rounded-lg border bg-card/60 px-3 py-2 transition hover:border-primary/40"
                    >
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground tabular-nums">
                                {idx + 1}
                            </span>
                            <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-foreground">{st.nameTh}</div>
                                <div className="truncate text-[11px] text-muted-foreground">{st.areaTh || st.nameEn}</div>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                            <Pm25LevelBadge value={st.pm25} compact />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() =>
                                    onTrack({
                                        name: st.nameTh,
                                        stationId: st.stationId,
                                        lat: st.lat,
                                        lon: st.lon,
                                    })
                                }
                            >
                                <Plus className="size-3" />
                                {t('pm25.trackThisStation')}
                            </Button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function ThailandRankingCard({ snapshot, onTrackStation }: { snapshot: Pm25ThailandSnapshot; onTrackStation: (preset: Pm25MonitorPreset) => void }) {
    const t = useT();

    return (
        <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Globe className="size-4 text-sky-500" />
                        {t('pm25.thailandTitle')}
                    </CardTitle>
                    <CardDescription>{t('pm25.thailandDesc')}</CardDescription>
                </div>
                {snapshot.updatedAt && (
                    <Badge variant="outline" className="w-fit text-xs text-muted-foreground">
                        Air4Thai · {formatTimeAgo(snapshot.updatedAt)}
                    </Badge>
                )}
            </CardHeader>

            <CardContent>
                {snapshot.stationCount === 0 ? (
                    <EmptyState>{t('pm25.noThailandData')}</EmptyState>
                ) : (
                    <div className="grid gap-6 lg:grid-cols-2">
                        <StationList
                            title={t('pm25.topPolluted')}
                            icon={<Flame className="size-4 text-red-500" />}
                            stations={snapshot.topPolluted}
                            onTrack={onTrackStation}
                        />
                        <StationList
                            title={t('pm25.topCleanest')}
                            icon={<Leaf className="size-4 text-emerald-500" />}
                            stations={snapshot.topCleanest}
                            onTrack={onTrackStation}
                        />
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
