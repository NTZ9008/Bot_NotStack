import type { ActivityInterval } from '@notstack/shared';
import { useState } from 'react';
import { tr } from '@/lib/i18n';
import { formatNumber, shortBucketLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

// กราฟแท่งแนวโน้มเฉพาะรายการที่เจาะลึก — บนมือถือเลื่อนแนวนอนได้เมื่อแท่งเยอะเพื่อให้กดด้วยนิ้วได้ง่าย
export function ScopedTrendChart({
    labels,
    series,
    interval,
    onSelectBucket,
}: {
    labels: string[];
    series: number[];
    interval: ActivityInterval;
    onSelectBucket?: (index: number, bucket: string) => void;
}) {
    const max = Math.max(1, ...series);
    const hasData = series.some((v) => v > 0);
    if (!labels.length || !hasData) {
        return <p className="py-8 text-center text-xs text-muted-foreground">{tr('inspect.noSummaryData')}</p>;
    }

    const labelStep = Math.max(1, Math.ceil(labels.length / 5));
    const needsScroll = labels.length > 14;

    return (
        <div className="space-y-2">
            <div className="overflow-x-auto pb-1">
                <div style={needsScroll ? { minWidth: `${labels.length * 22}px` } : undefined}>
                    <div className="flex h-32 items-end gap-1 rounded-xl border border-border/60 bg-muted/25 px-2 pt-4 pb-2 sm:h-36 sm:px-2.5">
                        {labels.map((bucket, i) => {
                            const count = series[i] ?? 0;
                            const short = shortBucketLabel(bucket, interval);
                            const pct = count > 0 ? Math.max(10, Math.round((count / max) * 100)) : 2;
                            const clickable = Boolean(onSelectBucket && count > 0);
                            return (
                                <button
                                    key={bucket}
                                    type="button"
                                    disabled={!clickable}
                                    onClick={() => clickable && onSelectBucket?.(i, bucket)}
                                    title={`${short}: ${formatNumber(count)}`}
                                    aria-label={`${short}: ${formatNumber(count)}`}
                                    className={cn(
                                        'group relative flex h-full min-w-[14px] flex-1 flex-col justify-end rounded-t-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                        clickable ? 'cursor-pointer active:scale-95' : 'cursor-default',
                                    )}
                                >
                                    <span
                                        className={cn(
                                            'block w-full rounded-t-md transition-[opacity,transform,background-color] duration-150',
                                            count === 0
                                                ? 'bg-muted-foreground/15'
                                                : count === max
                                                  ? 'bg-primary shadow-sm group-hover:brightness-110'
                                                  : 'bg-primary/65 group-hover:bg-primary',
                                        )}
                                        style={{ height: `${pct}%` }}
                                    />
                                </button>
                            );
                        })}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground tabular-nums sm:text-[11px]">
                        {labels.map((bucket, i) =>
                            i % labelStep === 0 || i === labels.length - 1 ? (
                                <span key={bucket} className="truncate">
                                    {shortBucketLabel(bucket, interval)}
                                </span>
                            ) : null,
                        )}
                    </div>
                </div>
            </div>
            {onSelectBucket && <p className="text-[11px] text-muted-foreground">{tr('inspect.clickBarToDrill')}</p>}
        </div>
    );
}

// Heatmap 24 ชั่วโมง (00:00–23:00) — มือถือจัด 4 แถว × 6 ชม. และแตะแต่ละชั่วโมงเพื่อดูยอดละเอียดได้ (ไม่ต้องพึ่ง hover)
export function HourlyHeatmap({ distribution }: { distribution: number[] }) {
    const hours = distribution.length === 24 ? distribution : new Array<number>(24).fill(0);
    const max = Math.max(0, ...hours);
    const total = hours.reduce((acc, v) => acc + v, 0);
    const peakHour = hours.reduce((best, v, i) => (v > (hours[best] ?? 0) ? i : best), 0);
    const [activeHour, setActiveHour] = useState<number | null>(null);

    const shownHour = activeHour ?? (max > 0 ? peakHour : null);
    const shownCount = shownHour !== null ? (hours[shownHour] ?? 0) : 0;
    const shownShare = total > 0 ? Math.round((shownCount / total) * 100) : 0;

    return (
        <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                <span className="font-medium text-muted-foreground">{tr('inspect.heatmapTitle')}</span>
                {shownHour !== null && (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                        {activeHour !== null
                            ? `${String(shownHour).padStart(2, '0')}:00–${String(shownHour).padStart(2, '0')}:59 · ${formatNumber(shownCount)} (${shownShare}%)`
                            : tr('inspect.heatmapPeak', { hour: String(peakHour).padStart(2, '0'), count: formatNumber(hours[peakHour] ?? 0) })}
                    </span>
                )}
            </div>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-12">
                {hours.map((count, hour) => {
                    const ratio = max > 0 ? count / max : 0;
                    const share = total > 0 ? Math.round((count / total) * 100) : 0;
                    const hh = String(hour).padStart(2, '0');
                    const isSelected = activeHour === hour;
                    const tone =
                        count === 0
                            ? 'bg-muted/60 text-muted-foreground/60'
                            : ratio >= 0.75
                              ? 'bg-primary text-primary-foreground font-bold'
                              : ratio >= 0.45
                                ? 'bg-primary/70 text-primary-foreground font-semibold'
                                : ratio >= 0.2
                                  ? 'bg-primary/35 text-foreground font-medium'
                                  : 'bg-primary/15 text-foreground';
                    return (
                        <button
                            key={hour}
                            type="button"
                            onClick={() => setActiveHour((cur) => (cur === hour ? null : hour))}
                            aria-pressed={isSelected}
                            title={`${hh}:00 – ${hh}:59 · ${formatNumber(count)} (${share}%)`}
                            className={cn(
                                'flex h-11 cursor-pointer flex-col items-center justify-center rounded-lg border border-border/50 text-[11px] tabular-nums transition-transform active:scale-95 sm:h-10 sm:text-[10px] sm:hover:scale-105',
                                tone,
                                isSelected && 'ring-2 ring-ring ring-offset-1 ring-offset-card',
                            )}
                        >
                            <span>{hh}</span>
                            {count > 0 && <span className="text-[9px] leading-none opacity-85">{count}</span>}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
