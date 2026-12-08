import type { RelationBoard, RelationHistoryPage, RelationLinkDetail, RelationPresenceResponse } from '@notstack/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { guildKey } from '@/api/guilds';
import { api } from '@/lib/api';

export interface RelationFilters {
    days: number;
    includeBots: boolean;
}

// ==========================================
// 🕵️ กระดานความสัมพันธ์ — ข้อมูลกระดาน / รายละเอียดเส้น / ประวัติของคนหนึ่งคน
// ==========================================
export const relationBoardQuery = (guildId: string, filters: RelationFilters) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'relations', 'board', filters],
        queryFn: ({ signal }) =>
            api<RelationBoard>(`/guilds/${guildId}/relations`, {
                query: { days: filters.days, includeBots: filters.includeBots ? 'true' : undefined },
                signal,
            }),
        staleTime: 60 * 1000,
    });

// แยกจากข้อมูลกระดานและดึงซ้ำเรื่อยๆ — สถานะเปลี่ยนบ่อย แต่ตำแหน่งการ์ดต้องไม่ขยับตาม
export const relationPresenceQuery = (guildId: string, userIds: readonly string[]) => {
    const ids = userIds.join(',');
    return queryOptions({
        queryKey: [...guildKey(guildId), 'relations', 'presence', ids],
        queryFn: ({ signal }) => api<RelationPresenceResponse>(`/guilds/${guildId}/relations/presence`, { query: { ids }, signal }),
        staleTime: 20 * 1000,
        refetchInterval: 30 * 1000,
    });
};

export const relationLinkQuery = (guildId: string, a: string, b: string, days: number) =>
    queryOptions({
        queryKey: [...guildKey(guildId), 'relations', 'link', a, b, days],
        queryFn: ({ signal }) => api<RelationLinkDetail>(`/guilds/${guildId}/relations/links/${a}/${b}`, { query: { days }, signal }),
        staleTime: 60 * 1000,
    });

export const relationHistoryQuery = (guildId: string, userId: string) =>
    infiniteQueryOptions({
        queryKey: [...guildKey(guildId), 'relations', 'history', userId],
        queryFn: ({ pageParam, signal }) =>
            api<RelationHistoryPage>(`/guilds/${guildId}/relations/people/${userId}/history`, { query: { cursor: pageParam }, signal }),
        initialPageParam: undefined as number | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 30 * 1000,
    });
