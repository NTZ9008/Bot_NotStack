import type {
    ActivityInspectKind,
    ActivityInspectMetric,
    ActivityInspectResponse,
    ActivityMeta,
    ActivityPage,
    ActivityStats,
    AdminUser,
    AuditLogPage,
    CreateUserInput,
    PublicUser,
    RevokeSessionsResponse,
    SuccessResponse,
    UpdateUserInput,
} from '@notstack/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { guildKey } from './guilds';

// ==========================================
// 👥 Users
// ==========================================
export const usersQuery = queryOptions({
    queryKey: ['admin', 'users'],
    queryFn: ({ signal }) => api<AdminUser[]>('/admin/users', { signal }),
});

export const usersApi = {
    create: (input: CreateUserInput) => api<PublicUser>('/admin/users', { body: input }),
    update: (id: number, input: UpdateUserInput) => api<PublicUser>(`/admin/users/${id}/update`, { body: input }),
    revokeSessions: (id: number) => api<RevokeSessionsResponse>(`/admin/users/${id}/revoke-sessions`, { method: 'POST' }),
    remove: (id: number) => api<SuccessResponse>(`/admin/users/${id}/delete`, { method: 'POST' }),
};

// ==========================================
// 📜 Audit logs (แบ่งหน้าด้วย cursor) — ไม่ระบุ guildId = ทั้งระบบ (ADMIN), ระบุ = เฉพาะเซิร์ฟเวอร์นั้น
// ==========================================
export interface AuditFilters {
    action?: string;
    success?: string;
    q?: string;
}

const auditPath = (guildId?: string) => (guildId ? `/guilds/${guildId}/audit-logs` : '/admin/audit-logs');

export const auditLogsQuery = (filters: AuditFilters, guildId?: string) =>
    infiniteQueryOptions({
        queryKey: [...(guildId ? guildKey(guildId) : ['admin']), 'audit-logs', filters],
        queryFn: ({ pageParam, signal }) => api<AuditLogPage>(auditPath(guildId), { query: { ...filters, limit: 50, cursor: pageParam }, signal }),
        initialPageParam: undefined as number | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
    });

export const auditActionsQuery = (guildId?: string) =>
    queryOptions({
        queryKey: [...(guildId ? guildKey(guildId) : ['admin']), 'audit-logs', 'actions'],
        queryFn: ({ signal }) => api<string[]>(`${auditPath(guildId)}/actions`, { signal }),
    });

// ==========================================
// 🛰️ Activity (เหตุการณ์ในเซิร์ฟเวอร์ Discord — แยกตามเซิร์ฟเวอร์)
// ==========================================
export interface ActivityFilters {
    eventKey?: string;
    hours: number;
    from?: string;
    to?: string;
    userId?: string;
    channelId?: string;
    executorId?: string;
    q?: string;
    includeBots: boolean;
}

export const activityQuery = (guildId: string, filters: ActivityFilters) =>
    infiniteQueryOptions({
        queryKey: [...guildKey(guildId), 'activity', filters],
        queryFn: ({ pageParam, signal }) =>
            api<ActivityPage>(`/guilds/${guildId}/activity`, {
                signal,
                query: {
                    eventKey: filters.eventKey,
                    from: filters.from ?? new Date(Date.now() - filters.hours * 3600000).toISOString(),
                    to: filters.to,
                    userId: filters.userId,
                    channelId: filters.channelId,
                    executorId: filters.executorId,
                    q: filters.q,
                    includeBots: filters.includeBots ? 'true' : undefined,
                    limit: 50,
                    cursor: pageParam,
                },
            }),
        initialPageParam: undefined as number | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
    });

export interface ActivitySliceFilters {
    from: string;
    to: string;
    includeBots: boolean;
    eventKey?: string;
    userId?: string;
    channelId?: string;
    executorId?: string;
    q?: string;
}

export const activitySliceQuery = (guildId: string, filters: ActivitySliceFilters) =>
    infiniteQueryOptions({
        queryKey: [...guildKey(guildId), 'activity', 'slice', filters],
        queryFn: ({ pageParam, signal }) =>
            api<ActivityPage>(`/guilds/${guildId}/activity`, {
                signal,
                query: {
                    from: filters.from,
                    to: filters.to,
                    includeBots: filters.includeBots ? 'true' : undefined,
                    eventKey: filters.eventKey,
                    userId: filters.userId,
                    channelId: filters.channelId,
                    executorId: filters.executorId,
                    q: filters.q,
                    limit: 40,
                    cursor: pageParam,
                },
            }),
        initialPageParam: undefined as number | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
    });

export interface ActivityInspectParams {
    kind: ActivityInspectKind;
    from: string;
    to: string;
    interval?: 'hour' | 'day';
    includeBots: boolean;
    userId?: string;
    channelId?: string;
    executorId?: string;
    eventKey?: string;
    metric?: ActivityInspectMetric;
    limit?: number;
}

export const activityInspectQuery = (guildId: string, params: ActivityInspectParams) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'activity', 'inspect', params],
        staleTime: 15_000,
        queryFn: ({ signal }) =>
            api<ActivityInspectResponse>(`/guilds/${guildId}/activity/inspect`, {
                signal,
                query: {
                    kind: params.kind,
                    from: params.from,
                    to: params.to,
                    interval: params.interval,
                    includeBots: params.includeBots ? 'true' : undefined,
                    userId: params.userId,
                    channelId: params.channelId,
                    executorId: params.executorId,
                    eventKey: params.eventKey,
                    metric: params.metric,
                    limit: params.limit,
                    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
                },
            }),
    });

export const activityMetaQuery = (guildId: string) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'activity', 'meta'],
        queryFn: ({ signal }) => api<ActivityMeta>(`/guilds/${guildId}/activity/meta`, { signal }),
    });

export interface StatsParams {
    hours?: number;
    from?: string;
    to?: string;
    interval?: 'hour' | 'day';
    includeBots: boolean;
}

export const activityStatsQuery = (guildId: string, params: StatsParams, fresh = false) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'activity', 'stats', params],
        staleTime: 15_000,
        queryFn: ({ signal }) =>
            api<ActivityStats>(`/guilds/${guildId}/activity/stats`, {
                signal,
                query: {
                    ...params,
                    fresh: fresh ? 'true' : undefined,
                    includeBots: params.includeBots ? 'true' : undefined,
                    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
                },
            }),
    });
