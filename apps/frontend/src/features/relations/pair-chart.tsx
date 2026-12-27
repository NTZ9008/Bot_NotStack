import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import type { PairBar } from './pair-series';

// โหลดแยก (lazy) เพราะ recharts ใหญ่ เปิดกระดานจะได้ไม่ช้าลง
export default function PairChart({
    bars,
    metric,
    name,
    color,
    format,
}: {
    bars: (PairBar & { label: string })[];
    metric: 'voiceMinutes' | 'chatExchanges';
    name: string;
    color: string;
    format(value: number): string;
}) {
    return (
        <ChartContainer
            config={{ [metric]: { label: name, color } }}
            className="aspect-auto size-full [&_.recharts-surface:focus-visible]:rounded-sm [&_.recharts-surface:focus-visible]:ring-3 [&_.recharts-surface:focus-visible]:ring-ring"
        >
            <BarChart data={bars} margin={{ top: 0, right: 0, bottom: 0, left: 0 }} aria-label={name}>
                <XAxis dataKey="from" height={1} tick={false} tickLine={false} stroke="var(--muted-foreground)" />
                {/* ไม่มีข้อมูลเลยต้องยังมีสเกล ไม่งั้นแท่งคำนวณจากการหารด้วยศูนย์ */}
                <YAxis hide domain={[0, (max: number) => Math.max(1, max)]} />
                <ChartTooltip
                    content={
                        <ChartTooltipContent
                            labelFormatter={(_, payload) => payload[0]?.payload.label}
                            formatter={(value) => `${name} ${format(Number(value))}`}
                        />
                    }
                />
                <Bar dataKey={metric} fill={`var(--color-${metric})`} radius={[4, 4, 0, 0]} maxBarSize={30} minPointSize={(value) => (value ? 3 : 0)} />
            </BarChart>
        </ChartContainer>
    );
}
