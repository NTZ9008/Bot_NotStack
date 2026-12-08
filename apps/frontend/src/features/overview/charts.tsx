import { tr, byLang } from '../../lib/i18n';
import type { ActivityStats } from '@notstack/shared';
import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from 'recharts';
import { ArrowUpRight } from '@/components/icons';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { formatNumber, shortBucketLabel } from '@/lib/format';
import { PillTabs } from '@/components/report';
import { cn } from '@/lib/utils';
import type { TrendView } from './inspect-types';

// สีของกราฟโดนัท — วนใช้ซ้ำเมื่อชนิดเหตุการณ์มีมากกว่าจำนวนสี
const PALETTE = [
    'var(--chart-1)',
    'var(--chart-5)',
    'var(--chart-2)',
    'var(--chart-3)',
    'var(--chart-4)',
    '#ec4899',
    '#a78bfa',
    '#14b8a6',
    '#fb923c',
    '#64748b',
];

// มุมมองของกราฟแนวโน้ม (สลับด้วยปุ่มแคปซูลมุมขวาบน)
const VIEWS = byLang(() => ({
    all: { label: tr('report.trendAll'), config: { total: { label: tr('overview.events'), color: 'var(--chart-1)' } } satisfies ChartConfig },
    members: {
        label: tr('report.trendMembers'),
        config: {
            serverJoin: { label: tr('common.joinedServer'), color: 'var(--chart-2)' },
            serverLeave: { label: tr('common.leftServer'), color: 'var(--chart-4)' },
        } satisfies ChartConfig,
    },
    voice: {
        label: tr('report.trendVoice'),
        config: {
            voiceJoin: { label: tr('overview.voiceJoins'), color: 'var(--chart-1)' },
            voiceLeave: { label: tr('overview.voiceLeaves'), color: 'var(--chart-3)' },
        } satisfies ChartConfig,
    },
}));

export interface TrendBucketSelection {
    index: number;
    bucket: string;
    view: TrendView;
}

function Trend({ data, onSelectBucket }: { data: ActivityStats; onSelectBucket?: (selection: TrendBucketSelection) => void }) {
    const [view, setView] = useState<TrendView>('all');
    const views = VIEWS();
    const config = views[view].config;
    const series = data.labels.map((bucket, i) => ({
        bucket,
        index: i,
        label: shortBucketLabel(bucket, data.range.interval),
        total: data.datasets.total[i],
        serverJoin: data.datasets.serverJoin[i],
        serverLeave: data.datasets.serverLeave[i],
        voiceJoin: data.datasets.voiceJoin[i],
        voiceLeave: data.datasets.voiceLeave[i],
    }));

    const pickBucket = (index: number) => {
        if (!onSelectBucket || index < 0 || index >= data.labels.length) return;
        const bucket = data.labels[index];
        if (bucket) onSelectBucket({ index, bucket, view });
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                <PillTabs<TrendView>
                    label={tr('report.trend')}
                    value={view}
                    onChange={setView}
                    options={(Object.keys(views) as TrendView[]).map((key) => ({ value: key, label: views[key].label }))}
                />
                {onSelectBucket && <span className="text-[11px] text-muted-foreground sm:text-xs">{tr('inspect.clickPointHint')}</span>}
            </div>
            <ChartContainer config={config} className={cn('aspect-auto h-60 w-full sm:h-80', onSelectBucket && 'cursor-pointer')}>
                <AreaChart
                    data={series}
                    margin={{ left: 0, right: 8, top: 8 }}
                    onClick={(state) => {
                        if (!onSelectBucket || !state) return;
                        const rawIdx = state.activeTooltipIndex;
                        const parsed = typeof rawIdx === 'number' ? rawIdx : typeof rawIdx === 'string' ? Number(rawIdx) : -1;
                        if (Number.isInteger(parsed) && parsed >= 0) {
                            pickBucket(parsed);
                            return;
                        }
                        if (state.activeLabel !== undefined) {
                            const found = series.findIndex((item) => item.label === String(state.activeLabel));
                            if (found >= 0) pickBucket(found);
                        }
                    }}
                >
                    <defs>
                        {Object.keys(config).map((key) => (
                            <linearGradient key={key} id={`trend-${key}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={`var(--color-${key})`} stopOpacity={0.35} />
                                <stop offset="100%" stopColor={`var(--color-${key})`} stopOpacity={0} />
                            </linearGradient>
                        ))}
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
                    <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                    {Object.keys(config).length > 1 && <ChartLegend content={<ChartLegendContent />} />}
                    {Object.keys(config).map((key) => (
                        <Area
                            key={`${view}-${key}`}
                            dataKey={key}
                            type="monotone"
                            stroke={`var(--color-${key})`}
                            fill={`url(#trend-${key})`}
                            strokeWidth={2.5}
                            activeDot={
                                onSelectBucket
                                    ? {
                                          r: 6,
                                          className: 'cursor-pointer',
                                          onClick: (_event, dotPayload) => {
                                              const idx = (dotPayload as { index?: number })?.index;
                                              if (typeof idx === 'number') pickBucket(idx);
                                          },
                                      }
                                    : undefined
                            }
                            animationDuration={700}
                        />
                    ))}
                </AreaChart>
            </ChartContainer>
        </div>
    );
}

function Share({ data, onSelectEvent }: { data: ActivityStats; onSelectEvent?: (row: ActivityStats['breakdown'][number]) => void }) {
    const breakdown = data.breakdown.slice(0, 8);
    const total = data.breakdown.reduce((sum, row) => sum + row.total, 0) || 1;
    const config = Object.fromEntries(
        breakdown.map((row, i) => [row.eventKey, { label: row.label, color: PALETTE[i % PALETTE.length] }]),
    ) satisfies ChartConfig;
    if (breakdown.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">{tr('overview.noDataInThisPeriodYet2')}</p>;
    return (
        <div className="space-y-2.5">
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[11rem_1fr]">
                <ChartContainer config={config} className="mx-auto aspect-square h-40 sm:h-44">
                    <PieChart>
                        <ChartTooltip content={<ChartTooltipContent nameKey="eventKey" hideLabel />} />
                        <Pie
                            data={breakdown}
                            dataKey="total"
                            nameKey="eventKey"
                            innerRadius={44}
                            outerRadius={74}
                            strokeWidth={2}
                            animationDuration={700}
                            onClick={(_entry, index) => {
                                const row = breakdown[index];
                                if (row) onSelectEvent?.(row);
                            }}
                        >
                            {breakdown.map((row, i) => (
                                <Cell
                                    key={row.eventKey}
                                    fill={PALETTE[i % PALETTE.length]}
                                    className={onSelectEvent ? 'cursor-pointer transition-opacity hover:opacity-80' : undefined}
                                />
                            ))}
                        </Pie>
                    </PieChart>
                </ChartContainer>
                {/* คำอธิบายสีพร้อมเปอร์เซ็นต์ อ่านได้โดยไม่ต้องชี้ที่กราฟ — คลิกแต่ละรายการเพื่อเจาะลึกได้ */}
                <ul className="space-y-1 text-sm">
                    {breakdown.map((row, i) => (
                        <li key={row.eventKey}>
                            {onSelectEvent ? (
                                <button
                                    type="button"
                                    onClick={() => onSelectEvent(row)}
                                    className="group flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors active:bg-accent hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-0 sm:py-1"
                                >
                                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                                    <span className="min-w-0 flex-1 truncate text-xs sm:text-sm">{row.label}</span>
                                    <span className="text-xs text-muted-foreground tabular-nums sm:text-sm">{formatNumber(row.total)}</span>
                                    <span className="w-10 text-right text-xs font-semibold tabular-nums sm:text-sm">{Math.round((row.total / total) * 100)}%</span>
                                    <ArrowUpRight
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 text-primary opacity-55 transition-opacity group-hover:opacity-100 sm:opacity-0"
                                    />
                                </button>
                            ) : (
                                <div className="flex items-center gap-2 px-2 py-1">
                                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                                    <span className="text-muted-foreground tabular-nums">{formatNumber(row.total)}</span>
                                    <span className="w-11 text-right font-semibold tabular-nums">{Math.round((row.total / total) * 100)}%</span>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </div>
            {onSelectEvent && <p className="text-center text-[11px] text-muted-foreground sm:text-right">{tr('inspect.clickSliceHint')}</p>}
        </div>
    );
}

// โหลดแยก (lazy) เพราะ recharts ใหญ่ — หน้าเดียวใช้สองส่วน
export default function OverviewCharts({
    data,
    part,
    onSelectBucket,
    onSelectEvent,
}: {
    data: ActivityStats;
    part: 'trend' | 'share';
    onSelectBucket?: (selection: TrendBucketSelection) => void;
    onSelectEvent?: (row: ActivityStats['breakdown'][number]) => void;
}) {
    return part === 'trend' ? <Trend data={data} onSelectBucket={onSelectBucket} /> : <Share data={data} onSelectEvent={onSelectEvent} />;
}
