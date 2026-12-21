import { tr, byLang, trText } from '../../lib/i18n';
import { AUDIT_GROUP_LABELS, auditLabel, type ActivityItem, type AuditLogItem } from '@notstack/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Copy, RotateCcw, Search } from '@/components/icons';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { activityMetaQuery, activityQuery, auditActionsQuery, auditLogsQuery, type ActivityFilters, type AuditFilters } from '@/api/admin';
import { DataTable } from '@/components/data-table';
import { SearchInput } from '@/components/search-input';
import { AuditTableSkeleton } from '@/components/skeleton/guild-pages';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { formatDateTime, formatNumber } from '@/lib/format';

// ==========================================
// 📜 ตารางประวัติ: การกระทำบน Dashboard (audit log) + เหตุการณ์ในเซิร์ฟเวอร์ Discord (activity log)
// ใช้ทั้งหน้า Audit & Activity ของแต่ละเซิร์ฟเวอร์ และหน้า System Audit ของ ADMIN
// ==========================================
const ALL = '__all__';

// สีของป้าย action ตามหมวด
const GROUP_TONE: Record<string, string> = {
    auth: 'bg-highlight/15 text-highlight',
    user: 'bg-success/15 text-success',
    config: 'bg-warning/15 text-warning',
    news: 'bg-destructive/15 text-destructive',
    room_access: 'bg-info/15 text-info',
    voice_guard: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
    log_settings: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    pr_bot: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
    plugin: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
    uptime: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    reminder: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
    reaction_roles: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    tickets: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
    welcome: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
    weather: 'bg-orange-500/15 text-orange-800 dark:text-orange-300',
    jira: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
    pm25: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
};

// สีของป้ายชนิดเหตุการณ์ อิงจากหมวดของ Log Manager
const ACTIVITY_TONE: Record<string, string> = {
    สมาชิก: 'bg-success/15 text-success',
    ข้อความ: 'bg-highlight/15 text-highlight',
    'ช่อง & เธรด': 'bg-warning/15 text-warning',
    'บทบาท & เซิร์ฟเวอร์': 'bg-warning/15 text-warning',
    ห้องเสียง: 'bg-info/15 text-info',
    'ความปลอดภัย & AutoMod': 'bg-destructive/15 text-destructive',
};

function ActionBadge({ tone, label, code }: { tone?: string; label: string; code: string }) {
    return (
        <div>
            <span className={cn('inline-flex rounded-md px-2 py-0.5 text-xs font-medium', tone ?? 'bg-muted text-muted-foreground')}>{label}</span>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{code}</p>
        </div>
    );
}

function DetailDialog({ title, rows, json, onClose }: { title: string | null; rows: [string, ReactNode][]; json?: unknown; onClose: () => void }) {
    const formattedJson = json !== undefined && json !== null ? JSON.stringify(json, null, 2) : null;
    const copyJson = () => {
        if (!formattedJson) return;
        void navigator.clipboard.writeText(formattedJson).then(
            () => toast.success(tr('common.copied', { 0: 'JSON' })),
            () => toast.error(tr('common.copyFailed')),
        );
    };
    return (
        <Dialog open={title !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader className="pr-8">
                    <DialogTitle>{title}</DialogTitle>
                </DialogHeader>
                <dl className="divide-y text-sm">
                    {rows.map(([label, value]) => (
                        <div key={label} className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr] sm:gap-3">
                            <dt className="text-muted-foreground">{label}</dt>
                            <dd className="min-w-0 break-words font-medium">{value}</dd>
                        </div>
                    ))}
                </dl>
                {formattedJson && (
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Metadata (JSON)</span>
                            <Button type="button" variant="outline" size="xs" onClick={copyJson}>
                                <Copy /> {tr('common.copyJson')}
                            </Button>
                        </div>
                        <pre className="max-h-72 overflow-auto rounded-xl border bg-muted/60 p-3 font-mono text-xs leading-relaxed">{formattedJson}</pre>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}

// ==========================================
// การกระทำบน Dashboard
// ==========================================
// การกระทำบน Dashboard — guildId = เฉพาะการแก้ค่าของเซิร์ฟเวอร์นั้น, ไม่ระบุ = ทั้งระบบ (ADMIN)
export function DashboardAudit({
    guildId,
    initialQuery,
    initialAction,
}: {
    guildId?: string;
    initialQuery?: string;
    initialAction?: string;
}) {
    const [q, setQ] = useState(initialQuery ?? '');
    const [filters, setFilters] = useState<AuditFilters>({
        ...(initialQuery?.trim() ? { q: initialQuery.trim() } : {}),
        ...(initialAction?.trim() ? { action: initialAction.trim() } : {}),
    });
    const [detail, setDetail] = useState<AuditLogItem | null>(null);
    const { data: actions = [] } = useQuery(auditActionsQuery(guildId));
    const logs = useInfiniteQuery(auditLogsQuery(filters, guildId));
    const groups = [...new Set(actions.map((action) => action.split('.')[0]!))];
    const items = logs.data?.pages.flatMap((page) => page.items) ?? [];
    const hasFilters = Boolean(filters.action || filters.success || filters.q || q.trim());

    const resetFilters = () => {
        setQ('');
        setFilters({});
    };

    const columns: ColumnDef<AuditLogItem>[] = [
        {
            accessorKey: 'createdAt',
            header: tr('common.time'),
            cell: ({ row }) => <span className="text-xs whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span>,
        },
        {
            accessorKey: 'actorName',
            header: tr('common.actor'),
            cell: ({ row }) => row.original.actorName ?? <span className="text-muted-foreground">{tr('audit.unknown')}</span>,
        },
        {
            accessorKey: 'action',
            header: 'Action',
            cell: ({ row }) => (
                <ActionBadge tone={GROUP_TONE[row.original.action.split('.')[0]!]} label={trText(auditLabel(row.original.action))} code={row.original.action} />
            ),
        },
        {
            id: 'target',
            header: tr('audit.target'),
            cell: ({ row: { original: item } }) => (
                <span className="text-xs">{item.targetId ? `${item.targetType ? `${item.targetType}: ` : ''}${item.targetId}` : '—'}</span>
            ),
        },
        { accessorKey: 'ip', header: 'IP', cell: ({ row }) => <span className="font-mono text-xs">{row.original.ip ?? '—'}</span> },
        {
            accessorKey: 'success',
            header: tr('audit.result'),
            cell: ({ row }) =>
                row.original.success ? <Badge variant="success">{tr('audit.success')}</Badge> : <Badge variant="destructive">{tr('common.failed')}</Badge>,
        },
        {
            id: 'view',
            header: () => <span className="sr-only">{tr('common.details')}</span>,
            cell: ({ row }) => (
                <Button size="xs" variant="outline" onClick={() => setDetail(row.original)}>
                    {tr('audit.view')}
                </Button>
            ),
        },
    ];

    return (
        <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{tr('audit.loginsAndEveryChangeMadeThrough')}</p>
            <form
                className="flex flex-wrap items-center gap-2.5"
                onSubmit={(e) => {
                    e.preventDefault();
                    setFilters((f) => ({ ...f, q: q.trim() || undefined }));
                }}
            >
                <Select
                    value={filters.action ?? ALL}
                    onValueChange={(value) => setFilters((f) => ({ ...f, action: value === ALL ? undefined : value }))}
                >
                    <SelectTrigger className="w-full sm:w-64" aria-label="Action">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-80">
                        <SelectItem value={ALL}>{tr('audit.allActions')}</SelectItem>
                        <SelectGroup>
                            <SelectLabel>{tr('audit.wholeCategory')}</SelectLabel>
                            {groups.map((group) => (
                                <SelectItem key={group} value={`${group}.`}>
                                    {trText(AUDIT_GROUP_LABELS[group]) ?? group} {tr('audit.all')}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                        <SelectGroup>
                            <SelectLabel>{tr('audit.byAction')}</SelectLabel>
                            {actions.map((action) => (
                                <SelectItem key={action} value={action}>
                                    {trText(auditLabel(action))} — {action}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                    </SelectContent>
                </Select>
                <Select
                    value={filters.success ?? ALL}
                    onValueChange={(value) => setFilters((f) => ({ ...f, success: value === ALL ? undefined : value }))}
                >
                    <SelectTrigger className="w-full sm:w-44" aria-label={tr('audit.result')}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{tr('audit.allResults')}</SelectItem>
                        <SelectItem value="true">{tr('audit.success')}</SelectItem>
                        <SelectItem value="false">{tr('audit.failedDenied')}</SelectItem>
                    </SelectContent>
                </Select>
                <SearchInput
                    className="w-full sm:w-64"
                    placeholder={tr('audit.searchActorTargetIp')}
                    value={q}
                    onChange={(value) => {
                        setQ(value);
                        if (!value.trim() && filters.q) setFilters((f) => ({ ...f, q: undefined }));
                    }}
                />
                <Button type="submit">
                    <Search /> {tr('common.search')}
                </Button>
                {hasFilters && (
                    <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                        <RotateCcw /> {tr('common.resetFilters')}
                    </Button>
                )}
            </form>

            {logs.isLoading ? (
                <AuditTableSkeleton />
            ) : logs.error ? (
                <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
            ) : (
                <DataTable label={tr('auditLogs.dashboardSettings')} columns={columns} data={items} empty={tr('audit.noEntriesFound')} more={logs} />
            )}

            <DetailDialog
                title={detail ? trText(auditLabel(detail.action)) : null}
                onClose={() => setDetail(null)}
                rows={
                    detail
                        ? [
                              [tr('common.time'), formatDateTime(detail.createdAt)],
                              [tr('common.actor'), `${detail.actorName ?? tr('audit.unknown')}${detail.actorId ? ` (#${detail.actorId})` : ''}`],
                              ['Action', <code key="a">{detail.action}</code>],
                              ['IP', detail.ip ?? '—'],
                              ['User-Agent', detail.userAgent ?? '—'],
                          ]
                        : []
                }
                json={detail?.metadata}
            />
        </div>
    );
}

// ==========================================
// เหตุการณ์ในเซิร์ฟเวอร์ Discord (ตาราง activity_events)
// ==========================================
const RANGES = byLang(() => [
    { hours: 24, label: tr('audit.last24Hours') },
    { hours: 168, label: tr('common.last7Days') },
    { hours: 720, label: tr('common.last30Days') },
    { hours: 2160, label: tr('common.last90Days') },
    { hours: 8760, label: tr('audit.lastYear') },
]);

// เหตุการณ์ในเซิร์ฟเวอร์ Discord (Activity Log ของเซิร์ฟเวอร์นั้น)
export function DiscordActivity({
    guildId,
    initialQuery,
    initialEventKey,
    initialUserId,
    initialChannelId,
    initialIncludeBots,
}: {
    guildId: string;
    initialQuery?: string;
    initialEventKey?: string;
    initialUserId?: string;
    initialChannelId?: string;
    initialIncludeBots?: boolean;
}) {
    const [filters, setFilters] = useState<ActivityFilters>({
        hours: 168,
        includeBots: Boolean(initialIncludeBots),
        ...(initialQuery ? { q: initialQuery } : {}),
        ...(initialEventKey ? { eventKey: initialEventKey } : {}),
        ...(initialUserId ? { userId: initialUserId } : {}),
        ...(initialChannelId ? { channelId: initialChannelId } : {}),
    });
    const [q, setQ] = useState(initialQuery ?? '');
    const [detail, setDetail] = useState<ActivityItem | null>(null);
    const meta = useQuery(activityMetaQuery(guildId));
    const logs = useInfiniteQuery(activityQuery(guildId, filters));
    const items = logs.data?.pages.flatMap((page) => page.items) ?? [];

    const eventGroups = new Map<string, { key: string; label: string }[]>();
    for (const type of meta.data?.eventTypes ?? []) eventGroups.set(type.group, [...(eventGroups.get(type.group) ?? []), type]);

    const columns: ColumnDef<ActivityItem>[] = [
        {
            accessorKey: 'createdAt',
            header: tr('common.time'),
            cell: ({ row }) => <span className="text-xs whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span>,
        },
        {
            accessorKey: 'label',
            header: tr('common.event'),
            cell: ({ row }) => <ActionBadge tone={ACTIVITY_TONE[row.original.group]} label={row.original.label} code={row.original.eventKey} />,
        },
        {
            id: 'user',
            header: tr('common.user'),
            cell: ({ row: { original: item } }) => (
                <div>
                    <p className="flex items-center gap-1.5">
                        {item.userName ?? <span className="text-muted-foreground">—</span>}
                        {item.isBot && <Badge variant="secondary">BOT</Badge>}
                    </p>
                    {item.userId && <p className="font-mono text-[11px] text-muted-foreground">{item.userId}</p>}
                </div>
            ),
        },
        {
            accessorKey: 'channelName',
            header: tr('common.channel'),
            cell: ({ row }) => <span className="text-xs">{row.original.channelName ? `#${row.original.channelName}` : '—'}</span>,
        },
        { accessorKey: 'executorName', header: tr('audit.executor'), cell: ({ row }) => <span className="text-xs">{row.original.executorName ?? '—'}</span> },
        {
            accessorKey: 'summary',
            header: tr('common.details'),
            cell: ({ row }) => <span className="line-clamp-2 text-xs">{row.original.summary ?? '—'}</span>,
        },
        {
            id: 'view',
            header: () => <span className="sr-only">{tr('common.details')}</span>,
            cell: ({ row }) => (
                <Button size="xs" variant="outline" onClick={() => setDetail(row.original)}>
                    {tr('audit.view')}
                </Button>
            ),
        },
    ];

    const metaText = meta.data
        ? [
              meta.data.enabled ? tr('audit.recording') : tr('audit.recordingIsOffTurnItOn'),
              meta.data.since ? tr('audit.collectingSince', { 0: formatDateTime(meta.data.since) }) : tr('audit.noDataYet'),
              tr('audit.entriesInTotal', { 0: formatNumber(meta.data.total) }),
              tr('audit.keptForDays', { 0: meta.data.retentionDays }),
          ].join(' · ')
        : tr('common.loadingData2');

    const { fields = [], ...restMetadata } = detail?.metadata ?? {};

    const hasFilters = Boolean(filters.eventKey || filters.userId || filters.channelId || filters.q || q.trim() || filters.hours !== 168 || filters.includeBots);
    const resetFilters = () => {
        setQ('');
        setFilters({ hours: 168, includeBots: false });
    };

    return (
        <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{metaText}</p>
            <form
                className="flex flex-wrap items-center gap-2.5"
                onSubmit={(e) => {
                    e.preventDefault();
                    setFilters((f) => ({ ...f, q: q.trim() || undefined }));
                }}
            >
                <Select value={filters.eventKey ?? ALL} onValueChange={(value) => setFilters((f) => ({ ...f, eventKey: value === ALL ? undefined : value }))}>
                    <SelectTrigger className="w-full sm:w-60" aria-label={tr('common.event')}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-80">
                        <SelectItem value={ALL}>{tr('audit.allEvents')}</SelectItem>
                        {[...eventGroups.entries()].map(([group, types]) => (
                            <SelectGroup key={group}>
                                <SelectLabel>{group}</SelectLabel>
                                {types.map((type) => (
                                    <SelectItem key={type.key} value={type.key}>
                                        {type.label}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        ))}
                    </SelectContent>
                </Select>
                <Select value={String(filters.hours)} onValueChange={(value) => setFilters((f) => ({ ...f, hours: Number(value) }))}>
                    <SelectTrigger className="w-full sm:w-44" aria-label={tr('relations.timeRange')}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {RANGES().map((range) => (
                            <SelectItem key={range.hours} value={String(range.hours)}>
                                {range.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <SearchInput
                    className="w-full sm:w-64"
                    placeholder={tr('audit.searchNameChannelDetailsUserId')}
                    value={q}
                    onChange={(value) => {
                        setQ(value);
                        if (!value.trim() && filters.q) setFilters((f) => ({ ...f, q: undefined }));
                    }}
                />
                <Label className="flex h-9 cursor-pointer items-center gap-2.5 rounded-full border border-border bg-card px-3.5 text-sm font-medium">
                    {tr('common.includeBots')}
                    <Switch checked={filters.includeBots} onCheckedChange={(includeBots) => setFilters((f) => ({ ...f, includeBots }))} />
                </Label>
                <Button type="submit">
                    <Search /> {tr('common.search')}
                </Button>
                {hasFilters && (
                    <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                        <RotateCcw /> {tr('common.resetFilters')}
                    </Button>
                )}
            </form>

            {(filters.userId || filters.channelId) && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    {filters.userId && (
                        <Badge variant="secondary" className="gap-1.5 font-mono">
                            User ID: {filters.userId}
                            <button
                                type="button"
                                aria-label={tr('common.resetFilters')}
                                onClick={() => setFilters((f) => ({ ...f, userId: undefined }))}
                                className="ml-0.5 rounded hover:text-foreground"
                            >
                                ×
                            </button>
                        </Badge>
                    )}
                    {filters.channelId && (
                        <Badge variant="secondary" className="gap-1.5 font-mono">
                            Channel ID: {filters.channelId}
                            <button
                                type="button"
                                aria-label={tr('common.resetFilters')}
                                onClick={() => setFilters((f) => ({ ...f, channelId: undefined }))}
                                className="ml-0.5 rounded hover:text-foreground"
                            >
                                ×
                            </button>
                        </Badge>
                    )}
                </div>
            )}

            {logs.isLoading ? (
                <AuditTableSkeleton />
            ) : logs.error ? (
                <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
            ) : (
                <DataTable label={tr('auditLogs.discordServerEvents')} columns={columns} data={items} empty={tr('audit.noEventsInThisPeriod')} more={logs} />
            )}

            <DetailDialog
                title={detail?.label ?? null}
                onClose={() => setDetail(null)}
                rows={
                    detail
                        ? [
                              [tr('common.time'), formatDateTime(detail.createdAt)],
                              [tr('common.event'), <code key="e">{detail.eventKey}</code>],
                              [tr('common.user'), `${detail.userName ?? '—'}${detail.userId ? ` (${detail.userId})` : ''}`],
                              [tr('common.channel'), detail.channelName ? `#${detail.channelName}` : '—'],
                              [tr('audit.executor'), detail.executorName ?? '—'],
                              [tr('common.details'), detail.summary ?? '—'],
                              ...fields.map((f): [string, ReactNode] => [f.name, f.value]),
                          ]
                        : []
                }
                json={Object.keys(restMetadata).length ? restMetadata : undefined}
            />
        </div>
    );
}
