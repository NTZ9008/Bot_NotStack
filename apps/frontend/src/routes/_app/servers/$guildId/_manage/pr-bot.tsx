import { tr, type MessageKey } from '../../../../../lib/i18n';
import { Spinner } from '@/components/ui/spinner';
import {
    DEFAULT_PR_BOT_EVENTS,
    PR_BOT_EVENT_KEYS,
    type PrBotEventKey,
    type PrBotEventSettings,
    type PrBotSettings,
    type UpdatePrBotInput,
} from '@notstack/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Copy, Eye, EyeOff, Plus, RefreshCw, X } from '@/components/icons';
import { useState } from 'react';
import { toast } from 'sonner';
import { prBotQuery, rotatePrBotSecret, updatePrBot } from '@/api/bot';
import { guildChannelsQuery } from '@/api/guilds';
import { ChannelSelect } from '@/components/channel-select';
import { useConfirm } from '@/components/confirm-dialog';
import { Field } from '@/components/field';
import { FeatureSwitch, SaveBar } from '@/components/page-controls';
import { PageHeader } from '@/components/page-header';
import { PluginRouteGuard } from '@/components/plugin-gate';
import { PrBotBodySkeleton } from '@/components/skeleton/guild-pages';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { API_BASE, errorMessage } from '@/lib/api';
import { PrBotStatsCard } from '@/features/pr-bot/stats-card';
import { useGuild, useGuildId } from '@/hooks/use-guild';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes';

export const Route = createFileRoute('/_app/servers/$guildId/_manage/pr-bot')({
    loader: ({ context, params }) => {
        if (!context.guild.installedPlugins?.includes('github-pr')) return;
        return Promise.all([
            context.queryClient.ensureQueryData(prBotQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildChannelsQuery(params.guildId)).catch(() => undefined),
        ]);
    },
    component: PrBotPage,
});

type Row = { key: string; value: string };
const toRows = (map: Record<string, string>): Row[] => {
    const rows = Object.entries(map).map(([key, value]) => ({ key, value }));
    return rows.length ? rows : [{ key: '', value: '' }];
};
const toMap = (rows: Row[]) => Object.fromEntries(rows.filter((r) => r.key.trim() && r.value.trim()).map((r) => [r.key.trim(), r.value.trim()]));

function useSavePrBot(successMessage: string) {
    const guildId = useGuildId();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdatePrBotInput) => updatePrBot(guildId, input),
        onSuccess: (data) => {
            queryClient.setQueryData(prBotQuery(guildId).queryKey, data);
            toast.success(successMessage);
        },
        onError: (err) => toast.error(tr('common.saveFailed'), { description: errorMessage(err) }),
    });
}

// แถว key → value ที่เพิ่ม/ลบได้ (แทนการพิมพ์ JSON ดิบ) — บันทึกพร้อมกันทั้งหน้าผ่าน SaveBar
function MapEditor({
    title,
    description,
    rows,
    setRows,
    keyPlaceholder,
    valuePlaceholder,
    addLabel,
}: {
    title: string;
    description: string;
    rows: Row[];
    setRows: (update: (rows: Row[]) => Row[]) => void;
    keyPlaceholder: string;
    valuePlaceholder: string;
    addLabel: string;
}) {
    const update = (index: number, patch: Partial<Row>) => setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

    return (
        <Card>
            <CardHeader>
                <CardTitle>{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                {rows.map((row, index) => (
                    <div key={index} className="flex gap-2">
                        <Input
                            aria-label={keyPlaceholder}
                            placeholder={keyPlaceholder}
                            value={row.key}
                            onChange={(e) => update(index, { key: e.target.value })}
                        />
                        <Input
                            aria-label={valuePlaceholder}
                            placeholder={valuePlaceholder}
                            value={row.value}
                            onChange={(e) => update(index, { value: e.target.value })}
                        />
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={tr('prBot.removeRow')}
                            onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                        >
                            <X />
                        </Button>
                    </div>
                ))}
                <Button variant="outline" onClick={() => setRows((prev) => [...prev, { key: '', value: '' }])}>
                    <Plus /> {addLabel}
                </Button>
            </CardContent>
        </Card>
    );
}

interface EventSwitchItem {
    key: PrBotEventKey;
    labelKey: MessageKey;
    descKey: MessageKey;
}

const EVENT_GROUPS: readonly { titleKey: MessageKey; items: readonly EventSwitchItem[] }[] = [
    {
        titleKey: 'prBot.eventsGroupAlerts',
        items: [
            { key: 'opened', labelKey: 'prBot.eventOpenedLabel', descKey: 'prBot.eventOpenedDesc' },
            { key: 'draft', labelKey: 'prBot.eventDraftLabel', descKey: 'prBot.eventDraftDesc' },
            { key: 'readyForReview', labelKey: 'prBot.eventReadyForReviewLabel', descKey: 'prBot.eventReadyForReviewDesc' },
            { key: 'reopened', labelKey: 'prBot.eventReopenedLabel', descKey: 'prBot.eventReopenedDesc' },
        ],
    },
    {
        titleKey: 'prBot.eventsGroupUpdates',
        items: [
            { key: 'reviews', labelKey: 'prBot.eventReviewsLabel', descKey: 'prBot.eventReviewsDesc' },
            { key: 'checks', labelKey: 'prBot.eventChecksLabel', descKey: 'prBot.eventChecksDesc' },
            { key: 'comments', labelKey: 'prBot.eventCommentsLabel', descKey: 'prBot.eventCommentsDesc' },
            { key: 'merged', labelKey: 'prBot.eventMergedLabel', descKey: 'prBot.eventMergedDesc' },
            { key: 'closed', labelKey: 'prBot.eventClosedLabel', descKey: 'prBot.eventClosedDesc' },
        ],
    },
];

function PrBotEventsCard({
    events,
    onToggle,
    onSetAll,
}: {
    events: PrBotEventSettings;
    onToggle: (key: PrBotEventKey, checked: boolean) => void;
    onSetAll: (checked: boolean) => void;
}) {
    const enabledCount = PR_BOT_EVENT_KEYS.filter((key) => events[key]).length;
    const allEnabled = enabledCount === PR_BOT_EVENT_KEYS.length;
    const allDisabled = enabledCount === 0;

    return (
        <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                    <CardTitle>{tr('prBot.eventsTitle')}</CardTitle>
                    <CardDescription>{tr('prBot.eventsDescription')}</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={enabledCount > 0 ? 'secondary' : 'outline'}>
                        {tr('prBot.eventsEnabledCount', { 0: enabledCount, 1: PR_BOT_EVENT_KEYS.length })}
                    </Badge>
                    <Button type="button" variant="outline" size="sm" disabled={allEnabled} onClick={() => onSetAll(true)}>
                        {tr('prBot.enableAllEvents')}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={allDisabled} onClick={() => onSetAll(false)}>
                        {tr('prBot.disableAllEvents')}
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="space-y-5">
                {EVENT_GROUPS.map((group) => (
                    <section key={group.titleKey} className="space-y-2.5">
                        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr(group.titleKey)}</h3>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                            {group.items.map((item) => {
                                const checked = events[item.key];
                                const id = `pr-event-${item.key}`;
                                const hintId = `${id}-hint`;
                                return (
                                    <div
                                        key={item.key}
                                        className="flex items-start justify-between gap-4 rounded-xl border border-border/75 bg-background/40 p-3.5 transition-colors hover:border-border"
                                    >
                                        <div className="min-w-0 space-y-0.5">
                                            <Label htmlFor={id} className="cursor-pointer font-medium">
                                                {tr(item.labelKey)}
                                            </Label>
                                            <p id={hintId} className="text-xs leading-relaxed text-muted-foreground">
                                                {tr(item.descKey)}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2.5 pt-0.5">
                                            <Badge variant={checked ? 'success' : 'secondary'}>{checked ? tr('common.on') : tr('common.off')}</Badge>
                                            <Switch
                                                id={id}
                                                aria-describedby={hintId}
                                                checked={checked}
                                                onCheckedChange={(value) => onToggle(item.key, value)}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                ))}
            </CardContent>
        </Card>
    );
}

const normalizeEvents = (events?: Partial<PrBotEventSettings>): PrBotEventSettings => ({
    ...DEFAULT_PR_BOT_EVENTS,
    ...events,
});

const toDraft = (settings: PrBotSettings) => ({
    events: normalizeEvents(settings.events),
    defaultChannel: settings.defaultChannelId,
    orgRows: toRows(settings.orgChannels),
    mentionRows: toRows(settings.repoMentions),
});
const toInput = (draft: ReturnType<typeof toDraft>): UpdatePrBotInput => ({
    events: draft.events,
    defaultChannelId: draft.defaultChannel.trim(),
    orgChannels: toMap(draft.orgRows),
    repoMentions: toMap(draft.mentionRows),
});

function PrBotForm({ settings }: { settings: PrBotSettings }) {
    const guildId = useGuildId();
    const { data: channels = [] } = useQuery(guildChannelsQuery(guildId));
    const [draft, setDraft] = useState(() => toDraft(settings));
    const save = useSavePrBot(tr('common.saved'));
    const dirty = JSON.stringify(toInput(draft)) !== JSON.stringify(toInput(toDraft(settings)));
    useUnsavedChangesGuard(dirty, { title: tr('common.discardChanges'), destructive: true });
    const setOrgRows = (update: (rows: Row[]) => Row[]) => setDraft((d) => ({ ...d, orgRows: update(d.orgRows) }));
    const setMentionRows = (update: (rows: Row[]) => Row[]) => setDraft((d) => ({ ...d, mentionRows: update(d.mentionRows) }));
    const toggleEvent = (key: PrBotEventKey, checked: boolean) => setDraft((d) => ({ ...d, events: { ...d.events, [key]: checked } }));
    const setAllEvents = (checked: boolean) =>
        setDraft((d) => ({
            ...d,
            events: Object.fromEntries(PR_BOT_EVENT_KEYS.map((key) => [key, checked])) as PrBotEventSettings,
        }));

    return (
        <>
            <PrBotEventsCard events={draft.events} onToggle={toggleEvent} onSetAll={setAllEvents} />

            <Card>
                <CardHeader>
                    <CardTitle>{tr('common.defaultChannel')}</CardTitle>
                    <CardDescription>{tr('prBot.usedForOrganizationsReposNotListed')}</CardDescription>
                </CardHeader>
                <CardContent>
                    <Field hint={tr('prBot.pickDontSendTurnOffAlerts')}>
                        <ChannelSelect
                            aria-label={tr('common.defaultChannel')}
                            channels={channels.filter((channel) => channel.sendable)}
                            value={draft.defaultChannel}
                            onChange={(defaultChannel) => setDraft((d) => ({ ...d, defaultChannel }))}
                            noneLabel={tr('common.dontSend')}
                        />
                    </Field>
                </CardContent>
            </Card>

            <MapEditor
                title={tr('prBot.channelsByOrganization')}
                description={tr('prBot.whichChannelEachOrganizationsPrsGo')}
                rows={draft.orgRows}
                setRows={setOrgRows}
                keyPlaceholder={tr('prBot.eGMudst2026Pegasus')}
                valuePlaceholder="Channel ID"
                addLabel={tr('prBot.addOrganization')}
            />

            <MapEditor
                title={tr('prBot.mentionsByRepo')}
                description={tr('prBot.whichRoleToMentionWhenA')}
                rows={draft.mentionRows}
                setRows={setMentionRows}
                keyPlaceholder={tr('prBot.eGMudst2026PegasusPegasus')}
                valuePlaceholder={tr('prBot.roleNameOrRoleId')}
                addLabel={tr('prBot.addRepo')}
            />

            <SaveBar
                dirty={dirty}
                saving={save.isPending}
                onSave={() => save.mutate(toInput(draft), { onSuccess: (data) => setDraft(toDraft(data)) })}
                onReset={() => setDraft(toDraft(settings))}
            />
        </>
    );
}

async function copy(text: string, label: string) {
    try {
        await navigator.clipboard.writeText(text);
        toast.success(tr('common.copied', { 0: label }));
    } catch {
        toast.error(tr('prBot.copyFailedSelectTheTextAnd'));
    }
}

// URL + secret ที่ต้องใส่ใน GitHub (Settings → Webhooks) — แต่ละเซิร์ฟเวอร์มีของตัวเอง
function WebhookCard({ settings }: { settings: PrBotSettings }) {
    const guild = useGuild();
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    const [reveal, setReveal] = useState(false);
    const url = `${API_BASE || window.location.origin}${settings.webhookPath}`;
    const rotate = useMutation({
        mutationFn: () => rotatePrBotSecret(guild.id),
        onSuccess: ({ webhookSecret }) => {
            queryClient.setQueryData(prBotQuery(guild.id).queryKey, { ...settings, webhookSecret });
            setReveal(true);
            toast.success(tr('prBot.newSecretCreated'), { description: tr('prBot.rememberToUpdateTheSecretField') });
        },
        onError: (err) => toast.error(tr('prBot.failedToCreateANewSecret'), { description: errorMessage(err) }),
    });

    return (
        <Card>
            <CardHeader>
                <CardTitle>GitHub Webhook</CardTitle>
                <CardDescription>
                    {tr('prBot.inGithubSettingsWebhooksAddWebhook')} <code>application/json</code>
                    {tr('prBot.chooseLetMeSelectIndividualEvents')} <b>Pull requests</b>, <b>Pull request reviews</b>, <b>Pull request review comments</b>,{' '}
                    <b>Issue comments</b>, <b>Check runs</b> {tr('common.and')} <b>Statuses</b> {tr('prBot.theDiscordMessageUpdatesItselfWhen')}
                </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
                <Field label="Payload URL">
                    <div className="flex gap-2">
                        <Input readOnly className="font-mono text-xs" value={url} onFocus={(e) => e.target.select()} />
                        <Button variant="outline" onClick={() => void copy(url, ' URL')}>
                            <Copy /> {tr('common.copy')}
                        </Button>
                    </div>
                </Field>
                <Field label="Secret" hint={tr('prBot.anyoneWithThisSecretCanSend')}>
                    <div className="flex flex-wrap gap-2">
                        <Input
                            readOnly
                            className="min-w-0 flex-1 font-mono text-xs"
                            type={reveal ? 'text' : 'password'}
                            value={settings.webhookSecret}
                            onFocus={(e) => e.target.select()}
                        />
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label={reveal ? tr('prBot.hideSecret') : tr('prBot.showSecret')}
                            onClick={() => setReveal((value) => !value)}
                        >
                            {reveal ? <EyeOff /> : <Eye />}
                        </Button>
                        <Button variant="outline" onClick={() => void copy(settings.webhookSecret, ' secret')}>
                            <Copy /> {tr('common.copy')}
                        </Button>
                        <Button
                            variant="outline"
                            disabled={rotate.isPending}
                            onClick={async () => {
                                const ok = await confirm({
                                    title: tr('prBot.createANewSecret'),
                                    description: tr('prBot.theOldSecretStopsWorkingImmediately'),
                                    confirmText: tr('common.createNew'),
                                    destructive: true,
                                });
                                if (ok) rotate.mutate();
                            }}
                        >
                            {rotate.isPending ? <Spinner /> : <RefreshCw />} {tr('common.createNew')}
                        </Button>
                    </div>
                </Field>
                {guild.isHome && (
                    <p className="text-xs text-muted-foreground">
                        {tr('prBot.homeServerTheOldWebhook')} <code>/webhook/github</code> {tr('prBot.usingGithubWebhookSecretInThe')}
                    </p>
                )}
            </CardContent>
        </Card>
    );
}

function PrBotPage() {
    return (
        <PluginRouteGuard
            pluginId="github-pr"
            help="prBot"
            title={tr('common.githubPrAlerts')}
            description={tr('prBot.setThePullRequestAlertChannel')}
        >
            {() => <PrBotPageContent />}
        </PluginRouteGuard>
    );
}

function PrBotPageContent() {
    const guildId = useGuildId();
    const queryClient = useQueryClient();
    const { data, isLoading, error } = useQuery(prBotQuery(guildId));
    const toggleMaster = useMutation({
        mutationFn: (enabled: boolean) => updatePrBot(guildId, { enabled }),
        onSuccess: (updated) => {
            queryClient.setQueryData(prBotQuery(guildId).queryKey, updated);
            toast.success(updated.enabled ? tr('prBot.alertsEnabledToast') : tr('prBot.alertsDisabledToast'));
        },
        onError: (err) => toast.error(tr('common.failedToChangeStatus'), { description: errorMessage(err) }),
    });

    return (
        <>
            <PageHeader
                help="prBot"
                title={tr('common.githubPrAlerts')}
                description={tr('prBot.setThePullRequestAlertChannel')}
                actions={
                    data && (
                        <FeatureSwitch
                            checked={data.enabled}
                            disabled={toggleMaster.isPending}
                            onCheckedChange={(enabled) => toggleMaster.mutate(enabled)}
                            title={tr('prBot.masterSwitchTitle')}
                        />
                    )
                }
            />
            {isLoading ? (
                <PrBotBodySkeleton />
            ) : error ? (
                <ErrorState error={error} />
            ) : (
                data && (
                    <>
                        {!data.enabled && (
                            <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                                {tr('prBot.systemPausedBanner')}
                            </p>
                        )}
                        <PrBotStatsCard guildId={guildId} />
                        <WebhookCard settings={data} />
                        <PrBotForm key={guildId} settings={data} />
                    </>
                )
            )}
        </>
    );
}
