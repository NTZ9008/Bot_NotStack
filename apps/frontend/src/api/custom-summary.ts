import type {
    CustomSummaryChannelOption,
    CustomSummaryCsvRequestInput,
    CustomSummaryPdfRequestInput,
    CustomSummaryRequestInput,
    CustomSummaryResponse,
    CustomSummarySendDiscordInput,
    CustomSummarySendDiscordResponse,
} from '@notstack/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, type ApiBlobResponse } from '../lib/api';
import { guildKey } from './guilds';

export const customSummaryKey = (guildId: string) => [...guildKey(guildId), 'custom-summary'] as const;

export const customSummaryChannelsQuery = (guildId: string) =>
    queryOptions({
        queryKey: [...customSummaryKey(guildId), 'channels'],
        queryFn: ({ signal }) => api<CustomSummaryChannelOption[]>(`/guilds/${guildId}/custom-summary/channels`, { signal }),
        staleTime: 60_000,
    });

export function fetchCustomSummary(guildId: string, body: CustomSummaryRequestInput, signal?: AbortSignal) {
    return api<CustomSummaryResponse>(`/guilds/${guildId}/custom-summary`, {
        method: 'POST',
        body,
        signal,
    });
}

export function exportCustomSummaryPdf(guildId: string, body: CustomSummaryPdfRequestInput) {
    return api<ApiBlobResponse>(`/guilds/${guildId}/custom-summary/pdf`, {
        method: 'POST',
        body,
        responseType: 'blob',
    });
}

export function exportCustomSummaryCsv(guildId: string, body: CustomSummaryCsvRequestInput) {
    return api<ApiBlobResponse>(`/guilds/${guildId}/custom-summary/csv`, {
        method: 'POST',
        body,
        responseType: 'blob',
    });
}

export function sendCustomSummaryDiscord(guildId: string, body: CustomSummarySendDiscordInput) {
    return api<CustomSummarySendDiscordResponse>(`/guilds/${guildId}/custom-summary/send-discord`, {
        method: 'POST',
        body,
    });
}
