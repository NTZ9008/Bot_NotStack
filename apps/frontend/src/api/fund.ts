import {
    DEFAULT_FUND_REPORT_THEME,
    type AddFundMembersInput,
    type BatchFundPaymentInput,
    type CreateFundPaymentInput,
    type CreateFundTopicInput,
    type FundReportThemeId,
    type FundTopicDetail,
    type FundTopicSummary,
    type SendFundReportInput,
    type SuccessResponse,
    type UpdateFundMemberInput,
    type UpdateFundPaymentInput,
    type UpdateFundTopicInput,
} from '@notstack/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, apiUrl, downloadBlob, type ApiBlobResponse } from '@/lib/api';
import { guildKey } from './guilds';

// ==========================================
// เก็บเงินตามเป้า — /api/guilds/:guildId/funds/*
// ==========================================
const f = (guildId: string, path = '') => `/guilds/${guildId}/funds${path}`;

export const fundsKey = (guildId: string) => [...guildKey(guildId), 'funds'] as const;

export const fundsQuery = (guildId: string) =>
    queryOptions({ queryKey: fundsKey(guildId), queryFn: ({ signal }) => api<FundTopicSummary[]>(f(guildId), { signal }) });

export const fundQuery = (guildId: string, topicId: number | null) =>
    queryOptions({
        queryKey: [...fundsKey(guildId), topicId],
        queryFn: ({ signal }) => api<FundTopicDetail>(f(guildId, `/${topicId}`), { signal }),
        enabled: topicId !== null,
    });

export const fundApi = {
    create: (guildId: string, input: CreateFundTopicInput) => api<FundTopicDetail>(f(guildId), { body: input }),
    update: (guildId: string, id: number, input: UpdateFundTopicInput) => api<FundTopicDetail>(f(guildId, `/${id}`), { body: input }),
    remove: (guildId: string, id: number) => api<SuccessResponse>(f(guildId, `/${id}/delete`), { method: 'POST' }),
    addMembers: (guildId: string, id: number, input: AddFundMembersInput) => api<SuccessResponse>(f(guildId, `/${id}/members`), { body: input }),
    updateMember: (guildId: string, id: number, memberId: number, input: UpdateFundMemberInput) =>
        api<SuccessResponse>(f(guildId, `/${id}/members/${memberId}`), { body: input }),
    removeMember: (guildId: string, id: number, memberId: number) => api<SuccessResponse>(f(guildId, `/${id}/members/${memberId}/delete`), { method: 'POST' }),
    addPayment: (guildId: string, id: number, input: CreateFundPaymentInput) => api<SuccessResponse>(f(guildId, `/${id}/payments`), { body: input }),
    updatePayment: (guildId: string, id: number, paymentId: number, input: UpdateFundPaymentInput) =>
        api<SuccessResponse>(f(guildId, `/${id}/payments/${paymentId}`), { body: input }),
    batchPayment: (guildId: string, id: number, input: BatchFundPaymentInput) => api<SuccessResponse>(f(guildId, `/${id}/payments/batch`), { body: input }),
    removePayment: (guildId: string, id: number, paymentId: number) =>
        api<SuccessResponse>(f(guildId, `/${id}/payments/${paymentId}/delete`), { method: 'POST' }),
    sendReport: (guildId: string, id: number, input: SendFundReportInput) => api<SuccessResponse>(f(guildId, `/${id}/report`), { body: input }),
    reportImageUrl: (guildId: string, id: number, version = '', theme: FundReportThemeId = DEFAULT_FUND_REPORT_THEME) => {
        const params = new URLSearchParams();
        params.set('theme', theme);
        if (version) params.set('v', version);
        return apiUrl(`${f(guildId, `/${id}/report-image`)}?${params.toString()}`);
    },
    downloadReportPng: async (guildId: string, id: number, topicName: string, theme: FundReportThemeId = DEFAULT_FUND_REPORT_THEME) => {
        const { blob } = await api<ApiBlobResponse>(f(guildId, `/${id}/report-image`), {
            query: { theme, v: String(Date.now()) },
            responseType: 'blob',
        });
        const safeName = (topicName || 'fund').replace(/[/\\?%*:|"<>]/g, '_').slice(0, 50);
        downloadBlob(blob, `fund-report-${safeName}-${theme}.png`);
    },
    exportCsv: async (guildId: string, id: number) => {
        const { blob, filename } = await api<ApiBlobResponse>(f(guildId, `/${id}/export`), { responseType: 'blob' });
        downloadBlob(blob, filename || `fund-${id}.csv`);
    },
};
