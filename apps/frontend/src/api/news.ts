import {
    NEWS_LIMITS,
    type NewsInput,
    type NewsListResponse,
    type NewsPostDto,
    type NewsStatus,
    type NewsTemplateDto,
    type NewsTemplatesResponse,
    type SaveNewsPostInput,
    type SaveNewsTemplateInput,
    type SendNewsResponse,
    type SuccessResponse,
    type UpdateNewsPostInput,
} from '@notstack/shared';
import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { guildKey } from './guilds';

const g = (guildId: string, path = '') => `/guilds/${guildId}${path}`;

export const newsKey = (guildId: string) => [...guildKey(guildId), 'news'] as const;

export interface NewsListQueryParams {
    status?: 'ALL' | NewsStatus;
    q?: string;
    page?: number;
    pageSize?: number;
}

// ทำ query key ให้เป็นรูปแบบมาตรฐานเดียวกันเสมอ เพื่อให้ loader กับแท็บ History แชร์ cache กันได้ทันทีไม่กระพริบ
function normalizeListQuery(query: NewsListQueryParams = {}) {
    return {
        status: query.status ?? ('ALL' as const),
        q: query.q?.trim() ?? '',
        page: query.page ?? 1,
        pageSize: query.pageSize ?? NEWS_LIMITS.pageSize,
    };
}

export const newsListQuery = (guildId: string, query: NewsListQueryParams = {}) => {
    const normalized = normalizeListQuery(query);
    return queryOptions({
        queryKey: [...newsKey(guildId), 'list', normalized] as const,
        queryFn: ({ signal }) =>
            api<NewsListResponse>(g(guildId, '/news'), {
                query: {
                    status: normalized.status,
                    q: normalized.q || undefined,
                    page: normalized.page,
                    pageSize: normalized.pageSize,
                },
                signal,
            }),
        placeholderData: keepPreviousData,
        staleTime: 15_000,
    });
};

export const newsTemplatesQuery = (guildId: string) =>
    queryOptions({
        queryKey: [...newsKey(guildId), 'templates'] as const,
        queryFn: ({ signal }) => api<NewsTemplatesResponse>(g(guildId, '/news/templates'), { signal }),
        placeholderData: keepPreviousData,
        staleTime: 60_000,
    });

export const newsApi = {
    send: (guildId: string, input: NewsInput) => api<SendNewsResponse>(g(guildId, '/news'), { body: input }),
    createDraftOrSchedule: (guildId: string, input: SaveNewsPostInput) => api<NewsPostDto>(g(guildId, '/news/drafts'), { body: input }),
    update: (guildId: string, id: number, input: UpdateNewsPostInput) => api<NewsPostDto>(g(guildId, `/news/${id}`), { body: input }),
    sendExisting: (guildId: string, id: number) => api<SendNewsResponse>(g(guildId, `/news/${id}/send`), { method: 'POST' }),
    remove: (guildId: string, id: number, deleteDiscordMessage = false) =>
        api<SuccessResponse & { discordDeleted: boolean }>(g(guildId, `/news/${id}/delete`), { body: { deleteDiscordMessage } }),
    saveTemplate: (guildId: string, input: SaveNewsTemplateInput) => api<NewsTemplateDto>(g(guildId, '/news/templates'), { body: input }),
    removeTemplate: (guildId: string, id: number) => api<SuccessResponse>(g(guildId, `/news/templates/${id}/delete`), { method: 'POST' }),
};

export function useNewsMutations(guildId: string) {
    const queryClient = useQueryClient();
    const invalidate = () => queryClient.invalidateQueries({ queryKey: newsKey(guildId) });

    const send = useMutation({
        mutationFn: (input: NewsInput) => newsApi.send(guildId, input),
        onSuccess: invalidate,
    });
    const createDraftOrSchedule = useMutation({
        mutationFn: (input: SaveNewsPostInput) => newsApi.createDraftOrSchedule(guildId, input),
        onSuccess: invalidate,
    });
    const update = useMutation({
        mutationFn: ({ id, input }: { id: number; input: UpdateNewsPostInput }) => newsApi.update(guildId, id, input),
        onSuccess: invalidate,
    });
    const sendExisting = useMutation({
        mutationFn: (id: number) => newsApi.sendExisting(guildId, id),
        onSuccess: invalidate,
    });
    const remove = useMutation({
        mutationFn: ({ id, deleteDiscordMessage = false }: { id: number; deleteDiscordMessage?: boolean }) =>
            newsApi.remove(guildId, id, deleteDiscordMessage),
        onSuccess: invalidate,
    });
    const saveTemplate = useMutation({
        mutationFn: (input: SaveNewsTemplateInput) => newsApi.saveTemplate(guildId, input),
        onSuccess: invalidate,
    });
    const removeTemplate = useMutation({
        mutationFn: (id: number) => newsApi.removeTemplate(guildId, id),
        onSuccess: invalidate,
    });

    return { send, createDraftOrSchedule, update, sendExisting, remove, saveTemplate, removeTemplate };
}
