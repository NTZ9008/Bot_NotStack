import type {
    CreatePm25MonitorInput,
    Pm25LocationMatch,
    Pm25MonitorDetailResponse,
    Pm25MonitorSummary,
    Pm25OverviewResponse,
    Pm25StationsResponse,
    SuccessResponse,
    UpdatePm25MonitorInput,
} from '@notstack/shared';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { guildKey } from './guilds';

// ==========================================
// 🌫️ PM2.5 MONITOR — API Client & React Query hooks
// ==========================================

export const pm25OverviewQuery = (guildId: string) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'pm25'],
        queryFn: () => api<Pm25OverviewResponse>(`/guilds/${guildId}/pm25`),
        staleTime: 30 * 1000,
        refetchInterval: 60 * 1000,
    });

export const pm25DetailQuery = (guildId: string, monitorId: number) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'pm25', 'detail', monitorId],
        queryFn: () => api<Pm25MonitorDetailResponse>(`/guilds/${guildId}/pm25/${monitorId}`),
        staleTime: 30 * 1000,
        refetchInterval: 60 * 1000,
    });

export const pm25StationsQuery = (guildId: string) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'pm25', 'stations'],
        queryFn: () => api<Pm25StationsResponse>(`/guilds/${guildId}/pm25/stations`),
        staleTime: 5 * 60 * 1000,
    });

export function searchPm25Locations(guildId: string, q: string): Promise<Pm25LocationMatch[]> {
    const query = encodeURIComponent(q.trim());
    return api<Pm25LocationMatch[]>(`/guilds/${guildId}/pm25/search?q=${query}`);
}

export function pm25ChartUrl(guildId: string, monitorId: number, cacheBust?: string | number): string {
    const suffix = cacheBust ? `?t=${encodeURIComponent(String(cacheBust))}` : '';
    return `/api/guilds/${encodeURIComponent(guildId)}/pm25/${encodeURIComponent(String(monitorId))}/chart${suffix}`;
}

export function usePm25Mutations(guildId: string) {
    const queryClient = useQueryClient();

    const invalidate = () => {
        void queryClient.invalidateQueries({ queryKey: [...guildKey(guildId), 'pm25'] });
    };

    const create = useMutation({
        mutationFn: (body: CreatePm25MonitorInput) => api<Pm25MonitorSummary>(`/guilds/${guildId}/pm25`, { method: 'POST', body }),
        onSuccess: invalidate,
    });

    const update = useMutation({
        mutationFn: ({ id, body }: { id: number; body: UpdatePm25MonitorInput }) =>
            api<Pm25MonitorSummary>(`/guilds/${guildId}/pm25/${id}/update`, { method: 'POST', body }),
        onSuccess: invalidate,
    });

    const remove = useMutation({
        mutationFn: (id: number) => api<SuccessResponse>(`/guilds/${guildId}/pm25/${id}/delete`, { method: 'POST' }),
        onSuccess: invalidate,
    });

    const checkNow = useMutation({
        mutationFn: (id: number) => api<Pm25MonitorSummary>(`/guilds/${guildId}/pm25/${id}/check`, { method: 'POST' }),
        onSuccess: invalidate,
    });

    const testAlert = useMutation({
        mutationFn: (id: number) =>
            api<{ discordSent: boolean; webhookSent: boolean; pm25: number | null }>(`/guilds/${guildId}/pm25/${id}/test-alert`, { method: 'POST' }),
    });

    return { create, update, remove, checkNow, testAlert };
}
