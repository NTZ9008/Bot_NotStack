import { useEffect, useState, type FormEvent } from 'react';
import {
    PM25_INTERVAL_MINUTES,
    PM25_LIMITS,
    PM25_SOURCES,
    PM25_THRESHOLD_PRESETS,
    pm25MonitorInputSchema,
    type CreatePm25MonitorInput,
    type GuildChannel,
    type GuildRole,
    type Pm25IntervalMinutes,
    type Pm25LocationMatch,
    type Pm25MonitorSummary,
    type Pm25Source,
    type UpdatePm25MonitorInput,
} from '@notstack/shared';
import { searchPm25Locations } from '@/api/pm25';
import { ChannelSelect } from '@/components/channel-select';
import { Field } from '@/components/field';
import { MapPin, Search, Webhook } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useT } from '@/lib/i18n';
import { Pm25LevelBadge } from './pm25-level-badge';

const NO_ROLE = '__none__';

export interface Pm25MonitorPreset {
    name: string;
    stationId: string | null;
    lat: number;
    lon: number;
}

export interface Pm25MonitorDialogProps {
    guildId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    monitor: Pm25MonitorSummary | null;
    preset?: Pm25MonitorPreset | null;
    channels: GuildChannel[];
    roles: GuildRole[];
    busy: boolean;
    onSubmit: (payload: CreatePm25MonitorInput | UpdatePm25MonitorInput) => Promise<void>;
}

export function Pm25MonitorDialog({ guildId, open, onOpenChange, monitor, preset, channels, roles, busy, onSubmit }: Pm25MonitorDialogProps) {
    const t = useT();
    const sendableChannels = channels.filter((ch) => ch.sendable);

    const [searchQuery, setSearchQuery] = useState('');
    const debouncedQuery = useDebouncedValue(searchQuery, 300);
    const [searchResults, setSearchResults] = useState<Pm25LocationMatch[]>([]);
    const [searchError, setSearchError] = useState(false);
    const [searching, setSearching] = useState(false);

    const [name, setName] = useState('');
    const [stationId, setStationId] = useState<string | null>(null);
    const [lat, setLat] = useState('13.7563');
    const [lon, setLon] = useState('100.5018');
    const [source, setSource] = useState<Pm25Source>('auto');
    const [threshold, setThreshold] = useState('37.5');
    const [intervalMinutes, setIntervalMinutes] = useState<Pm25IntervalMinutes>(30);
    const [channelId, setChannelId] = useState('');
    const [mentionRoleId, setMentionRoleId] = useState('');
    const [webhookUrl, setWebhookUrl] = useState('');
    const [enabled, setEnabled] = useState(true);
    const [formError, setFormError] = useState<string | null>(null);

    const defaultChannelId = sendableChannels[0]?.id ?? '';

    useEffect(() => {
        if (!open) return;
        setSearchQuery('');
        setSearchResults([]);
        setSearchError(false);
        if (monitor) {
            setName(monitor.name);
            setStationId(monitor.stationId);
            setLat(String(monitor.lat));
            setLon(String(monitor.lon));
            setSource(monitor.source);
            setThreshold(String(monitor.threshold));
            setIntervalMinutes(monitor.intervalMinutes);
            setChannelId(monitor.channelId);
            setMentionRoleId(monitor.mentionRoleId ?? '');
            setWebhookUrl(monitor.webhookUrl ?? '');
            setEnabled(monitor.enabled);
        } else {
            setName(preset?.name ?? '');
            setStationId(preset?.stationId ?? null);
            setLat(preset ? String(preset.lat) : '13.7563');
            setLon(preset ? String(preset.lon) : '100.5018');
            setSource('auto');
            setThreshold('37.5');
            setIntervalMinutes(30);
            setChannelId(defaultChannelId);
            setMentionRoleId('');
            setWebhookUrl('');
            setEnabled(true);
        }
        setFormError(null);
        // Intentionally omit defaultChannelId so background channel refetches never wipe in-progress edits
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, monitor, preset]);

    useEffect(() => {
        if (!open || monitor || channelId || !defaultChannelId) return;
        setChannelId(defaultChannelId);
    }, [open, monitor, channelId, defaultChannelId]);

    useEffect(() => {
        if (!open) return;
        const q = debouncedQuery.trim();
        if (q.length < 2) {
            setSearchResults([]);
            setSearchError(false);
            setSearching(false);
            return;
        }
        const controller = new AbortController();
        setSearching(true);
        setSearchError(false);
        searchPm25Locations(guildId, q, controller.signal)
            .then((rows) => {
                if (!controller.signal.aborted) setSearchResults(rows);
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setSearchResults([]);
                    setSearchError(true);
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setSearching(false);
            });
        return () => {
            controller.abort();
        };
    }, [guildId, open, debouncedQuery]);

    const applyMatch = (match: Pm25LocationMatch) => {
        setName(match.name);
        setStationId(match.stationId);
        setLat(String(match.lat));
        setLon(String(match.lon));
        setSearchQuery('');
        setSearchResults([]);
    };

    const roleMissing = Boolean(mentionRoleId && !roles.some((r) => r.id === mentionRoleId));

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        const parsed = pm25MonitorInputSchema.safeParse({
            name,
            stationId,
            lat: lat.trim(),
            lon: lon.trim(),
            source,
            threshold: threshold.trim(),
            intervalMinutes,
            channelId,
            mentionRoleId: mentionRoleId || null,
            webhookUrl: webhookUrl.trim() || null,
            enabled,
        });
        if (!parsed.success) {
            setFormError(parsed.error.issues[0]?.message ?? t('pm25.invalidInput'));
            return;
        }
        setFormError(null);
        await onSubmit(parsed.data);
    };

    const sourceLabel = (s: Pm25Source) => {
        if (s === 'air4thai') return t('pm25.sourceAir4thai');
        if (s === 'openmeteo') return t('pm25.sourceOpenmeteo');
        return t('pm25.sourceAuto');
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{monitor ? t('pm25.editMonitor') : t('pm25.addMonitor')}</DialogTitle>
                    <DialogDescription>{t('pm25.dialogDesc')}</DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <Field label={t('pm25.searchLocation')} htmlFor="pm25-search">
                        <div className="relative">
                            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                            <Input
                                id="pm25-search"
                                className="pl-9"
                                value={searchQuery}
                                placeholder={t('pm25.searchPlaceholder')}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                disabled={busy}
                            />
                        </div>
                        {searching && (
                            <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                                <Spinner className="size-3.5" />
                                {t('pm25.searching')}
                            </div>
                        )}
                        {!searching && searchError && <p className="mt-2 text-xs text-destructive">{t('pm25.searchError')}</p>}
                        {!searching && !searchError && debouncedQuery.trim().length >= 2 && searchResults.length === 0 && (
                            <p className="mt-2 text-xs text-muted-foreground">{t('pm25.noSearchResults')}</p>
                        )}
                        {searchResults.length > 0 && (
                            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg border bg-muted/30 p-1.5">
                                {searchResults.map((match, idx) => (
                                    <button
                                        key={`${match.kind}-${match.stationId ?? idx}-${match.lat}-${match.lon}`}
                                        type="button"
                                        onClick={() => applyMatch(match)}
                                        className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-accent"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 font-medium text-foreground">
                                                <MapPin className="size-3.5 shrink-0 text-orange-500" />
                                                <span className="truncate">{match.name}</span>
                                            </div>
                                            {match.subtitle && <div className="truncate text-[11px] text-muted-foreground">{match.subtitle}</div>}
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {match.pm25 !== null && <Pm25LevelBadge value={match.pm25} compact />}
                                            <Badge variant="secondary" className="text-[10px]">
                                                {match.kind === 'station' ? t('pm25.stationBadge') : t('pm25.placeBadge')}
                                            </Badge>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('pm25.displayName')} htmlFor="pm25-name">
                            <Input
                                id="pm25-name"
                                value={name}
                                maxLength={PM25_LIMITS.maxNameLength}
                                placeholder={t('pm25.displayNamePlaceholder')}
                                onChange={(e) => setName(e.target.value)}
                                disabled={busy}
                            />
                        </Field>

                        <Field label={t('pm25.dataSource')} htmlFor="pm25-source">
                            <Select value={source} onValueChange={(v) => setSource(v as Pm25Source)} disabled={busy}>
                                <SelectTrigger id="pm25-source">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {PM25_SOURCES.map((s) => (
                                        <SelectItem key={s} value={s}>
                                            {sourceLabel(s)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('pm25.latitude')} htmlFor="pm25-lat">
                            <Input
                                id="pm25-lat"
                                type="number"
                                step="0.0001"
                                value={lat}
                                onChange={(e) => {
                                    setLat(e.target.value);
                                    setStationId(null);
                                }}
                                disabled={busy}
                            />
                        </Field>
                        <Field label={t('pm25.longitude')} htmlFor="pm25-lon">
                            <Input
                                id="pm25-lon"
                                type="number"
                                step="0.0001"
                                value={lon}
                                onChange={(e) => {
                                    setLon(e.target.value);
                                    setStationId(null);
                                }}
                                disabled={busy}
                            />
                        </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('pm25.threshold')} htmlFor="pm25-threshold" hint={t('pm25.thresholdHint')}>
                            <Input
                                id="pm25-threshold"
                                type="number"
                                step="0.5"
                                min={PM25_LIMITS.minThreshold}
                                max={PM25_LIMITS.maxThreshold}
                                value={threshold}
                                onChange={(e) => setThreshold(e.target.value)}
                                disabled={busy}
                            />
                            <div className="mt-1.5 flex flex-wrap gap-1">
                                {PM25_THRESHOLD_PRESETS.map((val) => (
                                    <Button
                                        key={val}
                                        type="button"
                                        variant={Number(threshold) === val ? 'default' : 'outline'}
                                        size="sm"
                                        className="h-6 px-2 text-[11px]"
                                        onClick={() => setThreshold(String(val))}
                                        disabled={busy}
                                    >
                                        {val}
                                    </Button>
                                ))}
                            </div>
                        </Field>

                        <Field label={t('pm25.interval')} htmlFor="pm25-interval">
                            <Select value={String(intervalMinutes)} onValueChange={(v) => setIntervalMinutes(Number(v) as Pm25IntervalMinutes)} disabled={busy}>
                                <SelectTrigger id="pm25-interval">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {PM25_INTERVAL_MINUTES.map((m) => (
                                        <SelectItem key={m} value={String(m)}>
                                            {t('pm25.everyMinutes', { 0: m })}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('pm25.alertChannel')} htmlFor="pm25-channel">
                            <ChannelSelect id="pm25-channel" channels={sendableChannels} value={channelId} onChange={setChannelId} disabled={busy} />
                        </Field>

                        <Field label={t('pm25.mentionRole')} htmlFor="pm25-role" hint={t('pm25.mentionRoleHint')}>
                            <Select value={mentionRoleId || NO_ROLE} onValueChange={(v) => setMentionRoleId(v === NO_ROLE ? '' : v)} disabled={busy}>
                                <SelectTrigger id="pm25-role">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NO_ROLE}>{t('pm25.noMentionRole')}</SelectItem>
                                    {roleMissing && <SelectItem value={mentionRoleId}>@{mentionRoleId}</SelectItem>}
                                    {roles.map((r) => (
                                        <SelectItem key={r.id} value={r.id}>
                                            @{r.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    </div>

                    <Field label={t('pm25.webhookUrl')} htmlFor="pm25-webhook" hint={t('pm25.webhookUrlHint')}>
                        <div className="relative">
                            <Webhook className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                            <Input
                                id="pm25-webhook"
                                type="url"
                                className="pl-9"
                                value={webhookUrl}
                                maxLength={PM25_LIMITS.maxWebhookUrlLength}
                                placeholder="https://n8n.example.com/webhook/pm25-alert"
                                onChange={(e) => setWebhookUrl(e.target.value)}
                                disabled={busy}
                            />
                        </div>
                    </Field>

                    <div className="flex items-center justify-between rounded-lg border px-3.5 py-2.5">
                        <div>
                            <div className="text-sm font-medium">{t('pm25.enableMonitor')}</div>
                            <div className="text-xs text-muted-foreground">{t('pm25.enableMonitorHint')}</div>
                        </div>
                        <Switch checked={enabled} onCheckedChange={setEnabled} disabled={busy} aria-label={t('pm25.enableMonitor')} />
                    </div>

                    {formError && <p className="text-sm text-destructive">{formError}</p>}

                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={busy}>
                            {busy && <Spinner className="mr-1.5 size-4" />}
                            {t('common.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
