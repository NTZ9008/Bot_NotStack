import { tr } from '../../../../../lib/i18n';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { activityMetaQuery, activityQuery, auditActionsQuery, auditLogsQuery } from '@/api/admin';
import { PageHeader } from '@/components/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DashboardAudit, DiscordActivity } from '@/features/audit/audit-panels';
import { useGuildId } from '@/hooks/use-guild';
import { usePreloadTasks } from '@/hooks/use-preload-tasks';

export interface AuditLogsSearch {
    source?: 'dashboard' | 'discord';
    q?: string;
    action?: string;
    eventKey?: string;
    userId?: string;
    channelId?: string;
    includeBots?: boolean;
}

const cleanSnowflake = (value: unknown): string | undefined =>
    typeof value === 'string' && /^\d{5,25}$/.test(value.trim()) ? value.trim() : undefined;

export const Route = createFileRoute('/_app/servers/$guildId/_manage/audit-logs')({
    // ?q= / ?eventKey= / ?userId= / ?channelId= ตัวกรองเริ่มต้นของแท็บเหตุการณ์ใน Discord (ลิงก์จาก ⌘K และ Inspect Modal)
    validateSearch: (search: Record<string, unknown>): AuditLogsSearch => {
        const q = (typeof search.q === 'string' || typeof search.q === 'number') && String(search.q).trim() ? String(search.q).trim().slice(0, 100) : undefined;
        const action = typeof search.action === 'string' && search.action.trim() ? search.action.trim().slice(0, 100) : undefined;
        const eventKey = typeof search.eventKey === 'string' && search.eventKey.trim() ? search.eventKey.trim().slice(0, 100) : undefined;
        const userId = cleanSnowflake(search.userId);
        const channelId = cleanSnowflake(search.channelId);
        const includeBots = search.includeBots === true || search.includeBots === 'true' ? true : undefined;
        return {
            source: search.source === 'discord' ? 'discord' : 'dashboard',
            ...(q ? { q } : {}),
            ...(action ? { action } : {}),
            ...(eventKey ? { eventKey } : {}),
            ...(userId ? { userId } : {}),
            ...(channelId ? { channelId } : {}),
            ...(includeBots ? { includeBots } : {}),
        };
    },
    loaderDeps: ({ search }) => ({ source: search.source }),
    loader: ({ context: { queryClient }, params, deps }) =>
        deps.source === 'discord'
            ? Promise.all([
                  queryClient.ensureInfiniteQueryData(activityQuery(params.guildId, { hours: 168, includeBots: false })).catch(() => undefined),
                  queryClient.ensureQueryData(activityMetaQuery(params.guildId)).catch(() => undefined),
              ])
            : Promise.all([
                  queryClient.ensureInfiniteQueryData(auditLogsQuery({}, params.guildId)).catch(() => undefined),
                  queryClient.ensureQueryData(auditActionsQuery(params.guildId)).catch(() => undefined),
              ]),
    component: AuditLogsPage,
});

function AuditLogsPage() {
    const guildId = useGuildId();
    const { source = 'dashboard', q, action, eventKey, userId, channelId, includeBots } = Route.useSearch();
    const navigate = useNavigate();
    const router = useRouter();
    const tasks = useMemo(
        () =>
            (['dashboard', 'discord'] as const).map((target) => ({
                key: `${guildId}:audit:${target}`,
                run: async () => {
                    if (source !== target) await router.preloadRoute({ to: '/servers/$guildId/audit-logs', params: { guildId }, search: { source: target } });
                },
            })),
        [guildId, source, router],
    );
    const prioritize = usePreloadTasks(tasks);
    return (
        <>
            <PageHeader help="audit" title={tr('common.serverHistory')} description={tr('auditLogs.thisServersHistorySettingsChangedIn')} />
            <Card>
                <CardContent>
                    <Tabs
                        value={source}
                        onValueChange={(value) =>
                            void navigate({ to: '/servers/$guildId/audit-logs', params: { guildId }, search: { source: value as 'dashboard' | 'discord' } })
                        }
                    >
                        <TabsList className="mb-4">
                            <TabsTrigger
                                value="dashboard"
                                onMouseEnter={() => prioritize(`${guildId}:audit:dashboard`)}
                                onFocus={() => prioritize(`${guildId}:audit:dashboard`)}
                                onTouchStart={() => prioritize(`${guildId}:audit:dashboard`)}
                            >
                                {tr('auditLogs.dashboardSettings')}
                            </TabsTrigger>
                            <TabsTrigger
                                value="discord"
                                onMouseEnter={() => prioritize(`${guildId}:audit:discord`)}
                                onFocus={() => prioritize(`${guildId}:audit:discord`)}
                                onTouchStart={() => prioritize(`${guildId}:audit:discord`)}
                            >
                                {tr('auditLogs.discordServerEvents')}
                            </TabsTrigger>
                        </TabsList>
                        <TabsContent value="dashboard">
                            <DashboardAudit
                                key={`${q ?? ''}:${action ?? ''}`}
                                guildId={guildId}
                                initialQuery={source === 'dashboard' ? q : undefined}
                                initialAction={source === 'dashboard' ? action : undefined}
                            />
                        </TabsContent>
                        <TabsContent value="discord">
                            <DiscordActivity
                                key={`${q ?? ''}:${eventKey ?? ''}:${userId ?? ''}:${channelId ?? ''}:${includeBots ? '1' : '0'}`}
                                guildId={guildId}
                                initialQuery={q}
                                initialEventKey={eventKey}
                                initialUserId={userId}
                                initialChannelId={channelId}
                                initialIncludeBots={includeBots}
                            />
                        </TabsContent>
                    </Tabs>
                </CardContent>
            </Card>
        </>
    );
}
