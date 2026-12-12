import { useEffect, useState, type FormEvent } from 'react';
import { Spinner } from '@/components/ui/spinner';
import {
    UPTIME_INTERVAL_MINUTES,
    UPTIME_LIMITS,
    UPTIME_METHODS,
    uptimeTargetInputSchema,
    type CreateUptimeTargetInput,
    type GuildChannel,
    type GuildRole,
    type UpdateUptimeTargetInput,
    type UptimeHttpMethod,
    type UptimeIntervalMinutes,
    type UptimeTargetSummary,
} from '@notstack/shared';
import { ChannelSelect } from '@/components/channel-select';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/lib/i18n';

const NO_ROLE = '__none__';

function formatHeadersText(headers: Record<string, string> | undefined): string {
    if (!headers) return '';
    return Object.entries(headers)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');
}

function parseHeadersText(text: string): { headers: Record<string, string>; error: string | null } {
    const out: Record<string, string> = {};
    const lines = text.split(/\r?\n/);
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const colon = line.indexOf(':');
        if (colon <= 0) {
            return { headers: out, error: `รูปแบบ Header ไม่ถูกต้อง: "${line}" (ต้องเป็น Key: Value)` };
        }
        const key = line.slice(0, colon).trim();
        const val = line.slice(colon + 1).trim();
        if (!key) {
            return { headers: out, error: `รูปแบบ Header ไม่ถูกต้อง: "${line}"` };
        }
        out[key] = val;
    }
    return { headers: out, error: null };
}

export interface UptimeTargetDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    target: UptimeTargetSummary | null;
    channels: GuildChannel[];
    roles: GuildRole[];
    busy: boolean;
    onSubmit: (payload: CreateUptimeTargetInput | UpdateUptimeTargetInput) => Promise<void>;
}

export function UptimeTargetDialog({ open, onOpenChange, target, channels, roles, busy, onSubmit }: UptimeTargetDialogProps) {
    const t = useT();
    const sendableChannels = channels.filter((ch) => ch.sendable);

    const [name, setName] = useState('');
    const [url, setUrl] = useState('https://');
    const [method, setMethod] = useState<UptimeHttpMethod>('GET');
    const [expectedStatusCode, setExpectedStatusCode] = useState('');
    const [keyword, setKeyword] = useState('');
    const [failureThreshold, setFailureThreshold] = useState(2);
    const [sslExpiryWarnDays, setSslExpiryWarnDays] = useState('14');
    const [headersText, setHeadersText] = useState('');
    const [intervalMinutes, setIntervalMinutes] = useState<UptimeIntervalMinutes>(5);
    const [channelId, setChannelId] = useState('');
    const [mentionRoleId, setMentionRoleId] = useState('');
    const [enabled, setEnabled] = useState(true);
    const [formError, setFormError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        if (target) {
            setName(target.name);
            setUrl(target.url);
            setMethod(target.method ?? 'GET');
            setExpectedStatusCode(target.expectedStatusCode !== null ? String(target.expectedStatusCode) : '');
            setKeyword(target.keyword ?? '');
            setFailureThreshold(target.failureThreshold ?? 1);
            setSslExpiryWarnDays(target.sslExpiryWarnDays !== null ? String(target.sslExpiryWarnDays) : '');
            setHeadersText(formatHeadersText(target.headers));
            setIntervalMinutes(target.intervalMinutes);
            setChannelId(target.channelId);
            setMentionRoleId(target.mentionRoleId ?? '');
            setEnabled(target.enabled);
        } else {
            setName('');
            setUrl('https://');
            setMethod('GET');
            setExpectedStatusCode('');
            setKeyword('');
            setFailureThreshold(2);
            setSslExpiryWarnDays('14');
            setHeadersText('');
            setIntervalMinutes(5);
            setChannelId(channels.find((ch) => ch.sendable)?.id ?? '');
            setMentionRoleId('');
            setEnabled(true);
        }
        setFormError(null);
    }, [open, target, channels]);

    const roleMissing = Boolean(mentionRoleId && !roles.some((r) => r.id === mentionRoleId));

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        const { headers, error: headerErr } = parseHeadersText(headersText);
        if (headerErr) {
            setFormError(headerErr);
            return;
        }
        const statusNum = expectedStatusCode.trim() ? Number(expectedStatusCode.trim()) : null;
        const sslDaysNum = sslExpiryWarnDays.trim() ? Number(sslExpiryWarnDays.trim()) : null;
        const parsed = uptimeTargetInputSchema.safeParse({
            name,
            url,
            method,
            headers,
            expectedStatusCode: statusNum,
            keyword: keyword.trim() || null,
            failureThreshold,
            sslExpiryWarnDays: sslDaysNum,
            intervalMinutes,
            channelId,
            mentionRoleId: mentionRoleId || null,
            enabled,
        });
        if (!parsed.success) {
            setFormError(parsed.error.issues[0]?.message ?? t('uptime.invalidInput'));
            return;
        }
        setFormError(null);
        await onSubmit(parsed.data);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{target ? t('uptime.editTarget') : t('uptime.addTarget')}</DialogTitle>
                    <DialogDescription>{t('uptime.targetDialogDescription')}</DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <Field label={t('uptime.targetName')} htmlFor="uptime-name">
                        <Input
                            id="uptime-name"
                            value={name}
                            maxLength={UPTIME_LIMITS.maxNameLength}
                            placeholder={t('uptime.targetNamePlaceholder')}
                            onChange={(e) => setName(e.target.value)}
                            disabled={busy}
                        />
                    </Field>

                    <div className="grid gap-3 sm:grid-cols-[110px_1fr]">
                        <Field label={t('uptime.httpMethod')}>
                            <Select value={method} onValueChange={(v) => setMethod(v as UptimeHttpMethod)} disabled={busy}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {UPTIME_METHODS.map((m) => (
                                        <SelectItem key={m} value={m}>
                                            {m}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>

                        <Field label={t('uptime.targetUrl')} htmlFor="uptime-url" hint={t('uptime.targetUrlHint')}>
                            <Input
                                id="uptime-url"
                                type="url"
                                value={url}
                                maxLength={UPTIME_LIMITS.maxUrlLength}
                                placeholder="https://api.example.com/health"
                                onChange={(e) => setUrl(e.target.value)}
                                disabled={busy}
                            />
                        </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('uptime.checkInterval')}>
                            <Select
                                value={String(intervalMinutes)}
                                onValueChange={(v) => setIntervalMinutes(Number(v) as UptimeIntervalMinutes)}
                                disabled={busy}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {UPTIME_INTERVAL_MINUTES.map((mins) => (
                                        <SelectItem key={mins} value={String(mins)}>
                                            {t('uptime.everyMinutes', { 0: mins })}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>

                        <Field label={t('uptime.failureThreshold')} hint={t('uptime.failureThresholdHint')}>
                            <Select value={String(failureThreshold)} onValueChange={(v) => setFailureThreshold(Number(v))} disabled={busy}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {[1, 2, 3, 4, 5].map((count) => (
                                        <SelectItem key={count} value={String(count)}>
                                            {t('uptime.failureThresholdOption', { 0: count })}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('uptime.expectedStatusCode')} htmlFor="uptime-status-code" hint={t('uptime.expectedStatusCodeHint')}>
                            <Input
                                id="uptime-status-code"
                                type="number"
                                min={100}
                                max={599}
                                value={expectedStatusCode}
                                placeholder="200"
                                onChange={(e) => setExpectedStatusCode(e.target.value)}
                                disabled={busy}
                            />
                        </Field>

                        <Field label={t('uptime.sslExpiryWarnDays')} htmlFor="uptime-ssl-days" hint={t('uptime.sslExpiryWarnDaysHint')}>
                            <Input
                                id="uptime-ssl-days"
                                type="number"
                                min={1}
                                max={UPTIME_LIMITS.maxSslWarnDays}
                                value={sslExpiryWarnDays}
                                placeholder="14"
                                onChange={(e) => setSslExpiryWarnDays(e.target.value)}
                                disabled={busy}
                            />
                        </Field>
                    </div>

                    <Field label={t('uptime.keywordMatch')} htmlFor="uptime-keyword" hint={t('uptime.keywordMatchHint')}>
                        <Input
                            id="uptime-keyword"
                            value={keyword}
                            maxLength={UPTIME_LIMITS.maxKeywordLength}
                            placeholder={t('uptime.keywordMatchPlaceholder')}
                            onChange={(e) => setKeyword(e.target.value)}
                            disabled={busy || method === 'HEAD'}
                        />
                    </Field>

                    <Field label={t('uptime.customHeaders')} htmlFor="uptime-headers" hint={t('uptime.customHeadersHint')}>
                        <Textarea
                            id="uptime-headers"
                            rows={2}
                            value={headersText}
                            placeholder={'X-Health-Token: secret\nAccept: application/json'}
                            onChange={(e) => setHeadersText(e.target.value)}
                            disabled={busy}
                        />
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t('uptime.alertChannel')}>
                            <ChannelSelect channels={sendableChannels} value={channelId} onChange={setChannelId} disabled={busy} />
                        </Field>

                        <Field label={t('uptime.mentionRole')} hint={t('uptime.mentionRoleHint')}>
                            <Select value={mentionRoleId || NO_ROLE} onValueChange={(v) => setMentionRoleId(v === NO_ROLE ? '' : v)} disabled={busy}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="max-h-72">
                                    <SelectItem value={NO_ROLE}>{t('uptime.noMentionRole')}</SelectItem>
                                    {roles.map((role) => (
                                        <SelectItem key={role.id} value={role.id}>
                                            @{role.name}
                                        </SelectItem>
                                    ))}
                                    {roleMissing && <SelectItem value={mentionRoleId}>{t('common.notFoundInDiscord', { 0: mentionRoleId })}</SelectItem>}
                                </SelectContent>
                            </Select>
                        </Field>
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-border/80 bg-muted/30 px-3.5 py-2.5">
                        <div>
                            <div className="text-xs font-medium text-foreground">{t('uptime.enableMonitoring')}</div>
                            <div className="text-[11px] text-muted-foreground">{t('uptime.enableMonitoringHint')}</div>
                        </div>
                        <Switch checked={enabled} onCheckedChange={setEnabled} disabled={busy} />
                    </div>

                    {formError && <p className="text-xs font-medium text-destructive">{formError}</p>}

                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={busy}>
                            {busy && <Spinner className="mr-1.5 size-4" />}
                            {target ? t('common.save') : t('uptime.addTarget')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
