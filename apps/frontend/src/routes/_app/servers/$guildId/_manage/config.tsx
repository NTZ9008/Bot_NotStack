import { tr, byLang, trText } from '../../../../../lib/i18n';
import { Spinner } from '@/components/ui/spinner';
import { CONFIG_GROUPS, type ConfigRow } from '@notstack/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { RotateCcw } from '@/components/icons';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { chatModerationQuery, configQuery, updateConfig } from '@/api/bot';
import { guildChannelsQuery, guildRolesQuery } from '@/api/guilds';
import { ChannelSelect } from '@/components/channel-select';
import { PageHeader } from '@/components/page-header';
import { SearchInput } from '@/components/search-input';
import { ConfigBodySkeleton } from '@/components/skeleton/guild-pages';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ChatModerationCard } from '@/features/config/chat-moderation-card';
import { useGuildId } from '@/hooks/use-guild';
import { errorMessage } from '@/lib/api';

export const Route = createFileRoute('/_app/servers/$guildId/_manage/config')({
    loader: ({ context, params }) =>
        Promise.all([
            context.queryClient.ensureQueryData(configQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(chatModerationQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildChannelsQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildRolesQuery(params.guildId)).catch(() => undefined),
        ]),
    component: ConfigPage,
});

const GROUP_DESCRIPTIONS = byLang((): Record<string, string> => ({
    ห้อง: tr('config.channelsTheBotUsesForEach'),
    ความสามารถในแชท: tr('config.turnOnOffWhatTheBot'),
}));

// แก้ค่าแล้วบันทึกทันที (ไม่มีปุ่ม Save) — จัดรูปแบบแถวให้สม่ำเสมอทั้งช่องเลือกห้องและสวิตช์
function ConfigField({ row }: { row: ConfigRow }) {
    const guildId = useGuildId();
    const queryClient = useQueryClient();
    const { data: channels = [] } = useQuery(guildChannelsQuery(guildId));
    const mutation = useMutation({
        mutationFn: (value: string) => updateConfig(guildId, { key: row.key, value }),
        onSuccess: () => {
            toast.success(tr('common.saved'), { description: row.label });
            void queryClient.invalidateQueries({ queryKey: configQuery(guildId).queryKey });
        },
        onError: (err) => toast.error(tr('common.saveFailed'), { description: errorMessage(err) }),
    });
    const value = mutation.isPending ? (mutation.variables ?? row.value) : row.value;

    if (row.type === 'boolean') {
        const isOn = value === 'true';
        return (
            <div className="flex items-start justify-between gap-4 rounded-xl border border-border/75 bg-background/40 p-3.5 transition-colors hover:border-border">
                <div className="min-w-0 space-y-0.5">
                    <Label htmlFor={row.key} className="cursor-pointer font-medium">
                        {row.label}
                    </Label>
                    <p id={`${row.key}-hint`} className="text-xs leading-relaxed text-muted-foreground">
                        {row.description}
                    </p>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 pt-0.5">
                    {mutation.isPending && <Spinner className="size-4 text-muted-foreground" />}
                    <Badge variant={isOn ? 'success' : 'secondary'}>{isOn ? tr('common.on') : tr('common.off')}</Badge>
                    <Switch
                        aria-describedby={`${row.key}-hint`}
                        id={row.key}
                        checked={isOn}
                        disabled={mutation.isPending}
                        onCheckedChange={(checked) => mutation.mutate(String(checked))}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className="grid gap-2.5 rounded-xl border border-border/75 bg-background/40 p-3.5 transition-colors hover:border-border sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] sm:items-center sm:gap-4">
            <div className="min-w-0 space-y-0.5">
                <Label htmlFor={row.key} className="font-medium">
                    {row.label}
                </Label>
                <p className="text-xs leading-relaxed text-muted-foreground">{row.description}</p>
            </div>
            <div className="flex items-center gap-2">
                <ChannelSelect
                    id={row.key}
                    channels={channels.filter((channel) => channel.sendable)}
                    value={value}
                    noneLabel={tr('common.dontSend')}
                    disabled={mutation.isPending}
                    onChange={(channelId) => mutation.mutate(channelId)}
                />
                {mutation.isPending && <Spinner className="size-4 shrink-0 text-muted-foreground" />}
            </div>
        </div>
    );
}

function ConfigPage() {
    const guildId = useGuildId();
    const { data, isLoading, error, refetch } = useQuery(configQuery(guildId));
    const [search, setSearch] = useState('');

    const filteredGroups = useMemo(() => {
        const q = search.trim().toLowerCase();
        return CONFIG_GROUPS.map((group) => ({
            group,
            rows: (data ?? []).filter((row) => {
                if (row.group !== group) return false;
                if (!q) return true;
                return `${row.label} ${row.description} ${row.key}`.toLowerCase().includes(q);
            }),
        })).filter((entry) => entry.rows.length > 0);
    }, [data, search]);

    return (
        <>
            <PageHeader
                help="config"
                title={tr('common.botSettings')}
                description={tr('config.channelsTheBotUsesAndIts')}
                actions={
                    data && data.length > 4 ? (
                        <SearchInput
                            value={search}
                            onChange={setSearch}
                            placeholder={tr('config.searchPlaceholder')}
                            className="w-full sm:w-64"
                        />
                    ) : undefined
                }
            />
            {isLoading ? (
                <ConfigBodySkeleton />
            ) : error ? (
                <ErrorState error={error} onRetry={() => void refetch()} />
            ) : filteredGroups.length === 0 ? (
                <EmptyState
                    title={tr('config.noMatchingSettings')}
                    action={
                        <Button type="button" variant="outline" size="sm" onClick={() => setSearch('')}>
                            <RotateCcw /> {tr('common.resetFilters')}
                        </Button>
                    }
                />
            ) : (
                <>
                    {filteredGroups.map(({ group, rows }) => (
                        <Card key={group}>
                            <CardHeader>
                                <CardTitle>{trText(group)}</CardTitle>
                                <CardDescription>{GROUP_DESCRIPTIONS()[group]}</CardDescription>
                            </CardHeader>
                            <CardContent className="grid gap-3">
                                {rows.map((row) => (
                                    <ConfigField key={row.key} row={row} />
                                ))}
                            </CardContent>
                        </Card>
                    ))}
                    <ChatModerationCard />
                </>
            )}
        </>
    );
}
