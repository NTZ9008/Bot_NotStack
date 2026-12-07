import { pm25LevelInfo, roundPm25, type Pm25LevelKey } from '@notstack/shared';
import { Badge } from '@/components/ui/badge';
import { useLang } from '@/lib/i18n';

const LEVEL_STYLES: Record<Pm25LevelKey, string> = {
    EXCELLENT: 'border-sky-500/30 bg-sky-500/12 text-sky-600 dark:text-sky-400',
    GOOD: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
    MODERATE: 'border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400',
    UNHEALTHY_SENSITIVE: 'border-orange-500/30 bg-orange-500/12 text-orange-600 dark:text-orange-400',
    UNHEALTHY: 'border-red-500/30 bg-red-500/12 text-red-600 dark:text-red-400',
};

export function Pm25LevelBadge({ value, compact = false }: { value: number | null | undefined; compact?: boolean }) {
    const [lang] = useLang();
    if (value === null || value === undefined || !Number.isFinite(value)) {
        return (
            <Badge variant="secondary" className="text-muted-foreground">
                —
            </Badge>
        );
    }
    const info = pm25LevelInfo(value);
    const label = lang === 'en' ? info.labelEn : info.labelTh;
    return (
        <Badge variant="outline" className={`gap-1.5 font-medium tabular-nums ${LEVEL_STYLES[info.key]}`}>
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: info.color }} />
            <span>{roundPm25(value)} µg/m³</span>
            {!compact && <span className="opacity-85">· {label}</span>}
        </Badge>
    );
}
