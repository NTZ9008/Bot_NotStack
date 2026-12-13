import { useEffect, useState } from 'react';
import {
    ANTI_SPAM_ACTIONS,
    AUTO_REPLY_MATCH_TYPES,
    CHAT_MODERATION_LIMITS,
    chatModerationSettingsSchema,
    defaultChatModerationSettings,
    type AntiSpamAction,
    type AutoReplyMatchType,
    type AutoReplyRule,
    type ChatModerationSettings,
    type GuildRole,
} from '@notstack/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { chatModerationQuery, saveChatModeration } from '@/api/bot';
import { guildRolesQuery } from '@/api/guilds';
import { Field } from '@/components/field';
import { Plus, Save, Shield, Trash2, X } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useGuildId } from '@/hooks/use-guild';
import { errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';

function splitWords(value: string): string[] {
    return [
        ...new Set(
            value
                .split(/[\n,]+/)
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean),
        ),
    ];
}

function joinWords(words: readonly string[]): string {
    return words.join(', ');
}

function RoleMultiPicker({
    roles,
    selected,
    onChange,
    placeholder,
    disabled,
}: {
    roles: GuildRole[];
    selected: string[];
    onChange: (next: string[]) => void;
    placeholder: string;
    disabled: boolean;
}) {
    const roleMap = new Map(roles.map((r) => [r.id, r.name]));
    const available = roles.filter((r) => !selected.includes(r.id));

    return (
        <div className="space-y-2">
            {available.length > 0 && selected.length < CHAT_MODERATION_LIMITS.maxExemptRoles && (
                <Select
                    value=""
                    onValueChange={(id) => {
                        if (id && !selected.includes(id)) onChange([...selected, id]);
                    }}
                    disabled={disabled}
                >
                    <SelectTrigger className="w-full">
                        <SelectValue placeholder={placeholder} />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                        {available.map((role) => (
                            <SelectItem key={role.id} value={role.id}>
                                @{role.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
            {selected.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {selected.map((id) => (
                        <Badge key={id} variant="secondary" className="gap-1 pr-1">
                            <span>@{roleMap.get(id) ?? id}</span>
                            <button
                                type="button"
                                className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                                onClick={() => onChange(selected.filter((r) => r !== id))}
                                disabled={disabled}
                                aria-label={roleMap.get(id) ?? id}
                            >
                                <X className="size-3" />
                            </button>
                        </Badge>
                    ))}
                </div>
            )}
        </div>
    );
}

export function ChatModerationCard() {
    const t = useT();
    const guildId = useGuildId();
    const queryClient = useQueryClient();

    const { data, isLoading } = useQuery(chatModerationQuery(guildId));
    const { data: roles = [] } = useQuery(guildRolesQuery(guildId));

    const [draft, setDraft] = useState<ChatModerationSettings>(() => defaultChatModerationSettings());
    const [extraHardText, setExtraHardText] = useState('');
    const [extraSuspiciousText, setExtraSuspiciousText] = useState('');
    const [allowedWordsText, setAllowedWordsText] = useState('');
    const [dirty, setDirty] = useState(false);

    useEffect(() => {
        if (!data) return;
        setDraft(data);
        setExtraHardText(joinWords(data.badWords.extraHardWords));
        setExtraSuspiciousText(joinWords(data.badWords.extraSuspiciousWords));
        setAllowedWordsText(joinWords(data.badWords.allowedWords));
        setDirty(false);
    }, [data]);

    const mutation = useMutation({
        mutationFn: (payload: ChatModerationSettings) => saveChatModeration(guildId, payload),
        onSuccess: (saved) => {
            queryClient.setQueryData(chatModerationQuery(guildId).queryKey, saved);
            setDirty(false);
            toast.success(t('config.moderationSaved'));
        },
        onError: (err) => toast.error(t('common.saveFailed'), { description: errorMessage(err) }),
    });

    const handleSave = () => {
        const candidate: ChatModerationSettings = {
            ...draft,
            badWords: {
                ...draft.badWords,
                extraHardWords: splitWords(extraHardText),
                extraSuspiciousWords: splitWords(extraSuspiciousText),
                allowedWords: splitWords(allowedWordsText),
            },
        };
        const parsed = chatModerationSettingsSchema.safeParse(candidate);
        if (!parsed.success) {
            toast.error(t('common.saveFailed'), { description: parsed.error.issues[0]?.message });
            return;
        }
        mutation.mutate(parsed.data);
    };

    const addAutoReply = () => {
        if (draft.autoReplies.length >= CHAT_MODERATION_LIMITS.maxAutoReplies) return;
        const rule: AutoReplyRule = {
            id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            trigger: '',
            matchType: 'contains',
            response: '',
            enabled: true,
        };
        setDraft((prev) => ({ ...prev, autoReplies: [...prev.autoReplies, rule] }));
        setDirty(true);
    };

    const updateAutoReply = (id: string, patch: Partial<AutoReplyRule>) => {
        setDraft((prev) => ({
            ...prev,
            autoReplies: prev.autoReplies.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }));
        setDirty(true);
    };

    const removeAutoReply = (id: string) => {
        setDraft((prev) => ({
            ...prev,
            autoReplies: prev.autoReplies.filter((r) => r.id !== id),
        }));
        setDirty(true);
    };

    if (isLoading) return null;

    return (
        <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <CardTitle className="flex items-center gap-2">
                        <Shield className="size-4 text-primary" />
                        {t('config.moderationTitle')}
                    </CardTitle>
                    <CardDescription>{t('config.moderationDesc')}</CardDescription>
                </div>
                <Button type="button" size="sm" onClick={handleSave} disabled={!dirty || mutation.isPending}>
                    {mutation.isPending ? <Spinner className="mr-1.5 size-4" /> : <Save className="mr-1.5 size-4" />}
                    {t('common.save')}
                </Button>
            </CardHeader>
            <CardContent>
                <Tabs defaultValue="antispam" className="space-y-4">
                    <TabsList className="grid w-full grid-cols-3">
                        <TabsTrigger value="antispam">{t('config.tabAntiSpam')}</TabsTrigger>
                        <TabsTrigger value="badwords">{t('config.tabBadWords')}</TabsTrigger>
                        <TabsTrigger value="autoreply">
                            {t('config.tabAutoReply')} ({draft.autoReplies.length})
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="antispam" className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label={t('config.spamLimit')} htmlFor="mod-spam-limit" hint={t('config.spamLimitHint')}>
                                <Input
                                    id="mod-spam-limit"
                                    type="number"
                                    min={CHAT_MODERATION_LIMITS.minSpamLimit}
                                    max={CHAT_MODERATION_LIMITS.maxSpamLimit}
                                    value={draft.antiSpam.limit}
                                    onChange={(e) => {
                                        setDraft((prev) => ({ ...prev, antiSpam: { ...prev.antiSpam, limit: Number(e.target.value) || 6 } }));
                                        setDirty(true);
                                    }}
                                    disabled={mutation.isPending}
                                />
                            </Field>

                            <Field label={t('config.spamWindow')} htmlFor="mod-spam-window" hint={t('config.spamWindowHint')}>
                                <Input
                                    id="mod-spam-window"
                                    type="number"
                                    min={CHAT_MODERATION_LIMITS.minSpamWindowSeconds}
                                    max={CHAT_MODERATION_LIMITS.maxSpamWindowSeconds}
                                    value={draft.antiSpam.windowSeconds}
                                    onChange={(e) => {
                                        setDraft((prev) => ({ ...prev, antiSpam: { ...prev.antiSpam, windowSeconds: Number(e.target.value) || 5 } }));
                                        setDirty(true);
                                    }}
                                    disabled={mutation.isPending}
                                />
                            </Field>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label={t('config.spamAction')}>
                                <Select
                                    value={draft.antiSpam.action}
                                    onValueChange={(v) => {
                                        setDraft((prev) => ({ ...prev, antiSpam: { ...prev.antiSpam, action: v as AntiSpamAction } }));
                                        setDirty(true);
                                    }}
                                    disabled={mutation.isPending}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {ANTI_SPAM_ACTIONS.map((action) => (
                                            <SelectItem key={action} value={action}>
                                                {action === 'timeout' ? t('config.spamActionTimeout') : t('config.spamActionDelete')}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>

                            {draft.antiSpam.action === 'timeout' && (
                                <Field label={t('config.spamTimeoutMinutes')} htmlFor="mod-timeout-min">
                                    <Input
                                        id="mod-timeout-min"
                                        type="number"
                                        min={CHAT_MODERATION_LIMITS.minTimeoutMinutes}
                                        max={CHAT_MODERATION_LIMITS.maxTimeoutMinutes}
                                        value={draft.antiSpam.timeoutMinutes}
                                        onChange={(e) => {
                                            setDraft((prev) => ({
                                                ...prev,
                                                antiSpam: { ...prev.antiSpam, timeoutMinutes: Number(e.target.value) || 5 },
                                            }));
                                            setDirty(true);
                                        }}
                                        disabled={mutation.isPending}
                                    />
                                </Field>
                            )}
                        </div>

                        <Field label={t('config.exemptRoles')} hint={t('config.exemptRolesAntiSpamHint')}>
                            <RoleMultiPicker
                                roles={roles}
                                selected={draft.antiSpam.exemptRoleIds}
                                onChange={(exemptRoleIds) => {
                                    setDraft((prev) => ({ ...prev, antiSpam: { ...prev.antiSpam, exemptRoleIds } }));
                                    setDirty(true);
                                }}
                                placeholder={t('config.selectExemptRole')}
                                disabled={mutation.isPending}
                            />
                        </Field>
                    </TabsContent>

                    <TabsContent value="badwords" className="space-y-4">
                        <Field label={t('config.extraHardWords')} htmlFor="mod-hard-words" hint={t('config.extraHardWordsHint')}>
                            <Textarea
                                id="mod-hard-words"
                                rows={2}
                                value={extraHardText}
                                onChange={(e) => {
                                    setExtraHardText(e.target.value);
                                    setDirty(true);
                                }}
                                placeholder={t('config.wordListPlaceholder')}
                                disabled={mutation.isPending}
                            />
                        </Field>

                        <Field label={t('config.extraSuspiciousWords')} htmlFor="mod-suspicious-words" hint={t('config.extraSuspiciousWordsHint')}>
                            <Textarea
                                id="mod-suspicious-words"
                                rows={2}
                                value={extraSuspiciousText}
                                onChange={(e) => {
                                    setExtraSuspiciousText(e.target.value);
                                    setDirty(true);
                                }}
                                placeholder={t('config.wordListPlaceholder')}
                                disabled={mutation.isPending}
                            />
                        </Field>

                        <Field label={t('config.allowedWords')} htmlFor="mod-allowed-words" hint={t('config.allowedWordsHint')}>
                            <Textarea
                                id="mod-allowed-words"
                                rows={2}
                                value={allowedWordsText}
                                onChange={(e) => {
                                    setAllowedWordsText(e.target.value);
                                    setDirty(true);
                                }}
                                placeholder={t('config.wordListPlaceholder')}
                                disabled={mutation.isPending}
                            />
                        </Field>

                        <Field label={t('config.exemptRoles')} hint={t('config.exemptRolesBadWordsHint')}>
                            <RoleMultiPicker
                                roles={roles}
                                selected={draft.badWords.exemptRoleIds}
                                onChange={(exemptRoleIds) => {
                                    setDraft((prev) => ({ ...prev, badWords: { ...prev.badWords, exemptRoleIds } }));
                                    setDirty(true);
                                }}
                                placeholder={t('config.selectExemptRole')}
                                disabled={mutation.isPending}
                            />
                        </Field>
                    </TabsContent>

                    <TabsContent value="autoreply" className="space-y-4">
                        <div className="flex items-center justify-between rounded-xl border border-border/75 bg-background/40 p-3.5">
                            <div className="space-y-0.5">
                                <div className="text-sm font-medium">{t('config.useDefaultAutoReplies')}</div>
                                <div className="text-xs text-muted-foreground">{t('config.useDefaultAutoRepliesHint')}</div>
                            </div>
                            <Switch
                                checked={draft.useDefaultAutoReplies}
                                onCheckedChange={(checked) => {
                                    setDraft((prev) => ({ ...prev, useDefaultAutoReplies: checked }));
                                    setDirty(true);
                                }}
                                disabled={mutation.isPending}
                            />
                        </div>

                        <div className="space-y-2.5">
                            {draft.autoReplies.map((rule) => (
                                <div key={rule.id} className="space-y-2.5 rounded-xl border border-border/75 bg-background/40 p-3">
                                    <div className="grid gap-2.5 sm:grid-cols-[1fr_130px_auto]">
                                        <Input
                                            value={rule.trigger}
                                            maxLength={CHAT_MODERATION_LIMITS.maxTriggerLength}
                                            placeholder={t('config.autoReplyTriggerPlaceholder')}
                                            onChange={(e) => updateAutoReply(rule.id, { trigger: e.target.value })}
                                            disabled={mutation.isPending}
                                        />
                                        <Select
                                            value={rule.matchType}
                                            onValueChange={(v) => updateAutoReply(rule.id, { matchType: v as AutoReplyMatchType })}
                                            disabled={mutation.isPending}
                                        >
                                            <SelectTrigger className="w-full">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {AUTO_REPLY_MATCH_TYPES.map((mt) => (
                                                    <SelectItem key={mt} value={mt}>
                                                        {mt === 'exact' ? t('config.matchExact') : t('config.matchContains')}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        <div className="flex items-center justify-end gap-2">
                                            <Switch
                                                checked={rule.enabled}
                                                onCheckedChange={(enabled) => updateAutoReply(rule.id, { enabled })}
                                                disabled={mutation.isPending}
                                            />
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => removeAutoReply(rule.id)}
                                                disabled={mutation.isPending}
                                                aria-label={t('common.delete')}
                                            >
                                                <Trash2 className="size-4 text-destructive" />
                                            </Button>
                                        </div>
                                    </div>
                                    <Input
                                        value={rule.response}
                                        maxLength={CHAT_MODERATION_LIMITS.maxResponseLength}
                                        placeholder={t('config.autoReplyResponsePlaceholder')}
                                        onChange={(e) => updateAutoReply(rule.id, { response: e.target.value })}
                                        disabled={mutation.isPending}
                                    />
                                </div>
                            ))}

                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={addAutoReply}
                                disabled={mutation.isPending || draft.autoReplies.length >= CHAT_MODERATION_LIMITS.maxAutoReplies}
                            >
                                <Plus className="mr-1.5 size-4" />
                                {t('config.addAutoReply')}
                            </Button>
                        </div>
                    </TabsContent>
                </Tabs>
            </CardContent>
        </Card>
    );
}
