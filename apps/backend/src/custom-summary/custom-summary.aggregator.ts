import type {
    CustomSummaryChannelGroup,
    CustomSummaryChannelOption,
    CustomSummaryPrChannelRow,
    CustomSummaryPrRepoRow,
    CustomSummaryRequest,
} from '@notstack/shared';

const DEVOPS_CHANNEL_NAME_RE = /(?:^|[-_])(pr|pull-?request|github|grafana|alert|devops|jira|deploy|ci|webhook)(?:$|[-_])/i;

export interface DevopsChannelConfig {
    anyDevopsPluginInstalled: boolean;
    prDefaultChannelId: string;
    prChannelIds: Set<string>;
    grafanaDefaultChannelId: string;
    grafanaChannelIds: Set<string>;
    jiraChannelIds: Set<string>;
    jiraLogChannelId: string;
    jiraPanelChannelId: string;
}

export interface RawPrRow {
    message_id: string;
    kind: string;
    created_at: Date;
    repo_full_name: string | null;
    pr_number: number | null;
    channel_id: string | null;
    pr_author: string | null;
    pr_title: string | null;
}

export interface RawGrafanaRow {
    message_id: string;
    kind: string;
    created_at: Date;
}

export interface RawJiraTicket {
    id: number;
    userId: string;
    userName: string;
    channelId: string | null;
    issueKey: string | null;
    issueType: string | null;
    title: string | null;
    createdAt: Date;
    closedAt: Date | null;
}

export function safeJsonRecord(raw: string | null | undefined): Record<string, string> {
    if (!raw) return {};
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1])));
    } catch {
        return {};
    }
}

export function classifySummaryChannel(
    id: string,
    name: string,
    isVoice: boolean,
    devopsCfg: DevopsChannelConfig,
): { group: CustomSummaryChannelGroup; isDevops: boolean; devopsTags: ('pr' | 'grafana' | 'jira')[] } {
    const devopsTags: ('pr' | 'grafana' | 'jira')[] = [];
    if (devopsCfg.prChannelIds.has(id)) devopsTags.push('pr');
    if (devopsCfg.grafanaChannelIds.has(id)) devopsTags.push('grafana');
    if (devopsCfg.jiraChannelIds.has(id)) devopsTags.push('jira');
    const isDevops = !isVoice && (devopsTags.length > 0 || (devopsCfg.anyDevopsPluginInstalled && DEVOPS_CHANNEL_NAME_RE.test(name)));
    const group: CustomSummaryChannelGroup = isVoice ? 'voice' : isDevops ? 'devops' : 'text';
    return { group, isDevops, devopsTags };
}

export function aggregatePrRows(
    prRaw: readonly RawPrRow[],
    devopsCfg: DevopsChannelConfig,
    channelMetaById: Map<string, CustomSummaryChannelOption>,
    channelIdSet: Set<string> | null,
    request: Pick<CustomSummaryRequest, 'includeBots' | 'userId' | 'userQuery'>,
    resolvedUserHint: string | null,
) {
    const prFiltered = prRaw
        .map((row) => {
            const resolvedChannelId = row.channel_id || devopsCfg.prDefaultChannelId || 'pr-default';
            const chMeta = channelMetaById.get(resolvedChannelId);
            return {
                ...row,
                resolvedChannelId,
                channelName: chMeta?.name || (resolvedChannelId === 'pr-default' ? 'ห้องแจ้งเตือน PR' : resolvedChannelId),
                repoFullName: row.repo_full_name || 'ไม่ระบุ Repository',
            };
        })
        .filter((row) => {
            if (channelIdSet && !channelIdSet.has(row.resolvedChannelId)) return false;
            if (!request.includeBots && row.pr_author && /\[bot\]$/i.test(row.pr_author)) return false;
            if (request.userId || request.userQuery) {
                const author = (row.pr_author ?? '').toLowerCase();
                if (!author) return false;
                const q = (request.userQuery || resolvedUserHint || '').toLowerCase();
                if (!q || !author.includes(q)) return false;
            }
            return true;
        });

    let prSent = 0;
    let prMerged = 0;
    let prClosed = 0;
    const uniquePrSet = new Set<string>();
    const prByRepoMap = new Map<string, CustomSummaryPrRepoRow>();
    const prByChannelMap = new Map<string, CustomSummaryPrChannelRow>();
    const prByUserMap = new Map<string, number>();

    for (const row of prFiltered) {
        if (row.kind === 'sent') prSent += 1;
        else if (row.kind === 'merged') prMerged += 1;
        else if (row.kind === 'closed') prClosed += 1;

        if (row.pr_number !== null) uniquePrSet.add(`${row.repoFullName}#${row.pr_number}`);
        else uniquePrSet.add(row.message_id);

        const repoKey = `${row.repoFullName}::${row.resolvedChannelId}`;
        const repoEntry = prByRepoMap.get(repoKey) ?? {
            repoFullName: row.repoFullName,
            channelId: row.resolvedChannelId,
            channelName: row.channelName,
            sent: 0,
            merged: 0,
            closed: 0,
            total: 0,
        };
        if (row.kind === 'sent') repoEntry.sent += 1;
        else if (row.kind === 'merged') repoEntry.merged += 1;
        else if (row.kind === 'closed') repoEntry.closed += 1;
        repoEntry.total += 1;
        prByRepoMap.set(repoKey, repoEntry);

        const chEntry = prByChannelMap.get(row.resolvedChannelId) ?? {
            channelId: row.resolvedChannelId,
            channelName: row.channelName,
            sent: 0,
            merged: 0,
            closed: 0,
            total: 0,
        };
        if (row.kind === 'sent') chEntry.sent += 1;
        else if (row.kind === 'merged') chEntry.merged += 1;
        else if (row.kind === 'closed') chEntry.closed += 1;
        chEntry.total += 1;
        prByChannelMap.set(row.resolvedChannelId, chEntry);

        if (row.pr_author) {
            prByUserMap.set(row.pr_author, (prByUserMap.get(row.pr_author) ?? 0) + 1);
        }
    }

    const prTotal = prSent + prMerged + prClosed;
    const prClosedTotal = prMerged + prClosed;
    const mergeRatePercent = prClosedTotal > 0 ? Math.round((prMerged / prClosedTotal) * 100) : prSent > 0 ? Math.round((prMerged / prSent) * 100) : 0;

    return { prFiltered, prSent, prMerged, prClosed, prTotal, mergeRatePercent, uniquePrSet, prByRepoMap, prByChannelMap, prByUserMap };
}

export function aggregateGrafanaRows(
    grafanaRaw: readonly RawGrafanaRow[],
    devopsCfg: DevopsChannelConfig,
    channelMetaById: Map<string, CustomSummaryChannelOption>,
    channelIdSet: Set<string> | null,
    request: Pick<CustomSummaryRequest, 'userId' | 'userQuery'>,
) {
    const matchingGrafanaChannels = channelIdSet
        ? [...devopsCfg.grafanaChannelIds].filter((id) => channelIdSet.has(id))
        : [...devopsCfg.grafanaChannelIds];
    const grafanaPassesFilter = !request.userId && !request.userQuery && (!channelIdSet || matchingGrafanaChannels.length > 0);
    const filteredGrafanaRows = grafanaPassesFilter ? grafanaRaw : [];
    const grafanaPrimaryChannelId = matchingGrafanaChannels[0] || devopsCfg.grafanaDefaultChannelId || 'grafana-default';
    const grafanaPrimaryChannelName =
        channelMetaById.get(grafanaPrimaryChannelId)?.name || (grafanaPrimaryChannelId === 'grafana-default' ? 'ห้องแจ้งเตือน Grafana' : grafanaPrimaryChannelId);

    let grafanaSent = 0;
    let grafanaFiring = 0;
    let grafanaResolved = 0;
    for (const row of filteredGrafanaRows) {
        if (row.kind === 'grafana_sent') grafanaSent += 1;
        else if (row.kind === 'grafana_firing') grafanaFiring += 1;
        else if (row.kind === 'grafana_resolved') grafanaResolved += 1;
    }

    return { filteredGrafanaRows, grafanaPrimaryChannelId, grafanaPrimaryChannelName, grafanaSent, grafanaFiring, grafanaResolved };
}

export function aggregateJiraTickets(
    jiraRaw: readonly RawJiraTicket[],
    devopsCfg: DevopsChannelConfig,
    channelIdSet: Set<string> | null,
    from: Date,
    cutoff: Date,
) {
    const filteredJira = jiraRaw.filter((ticket) => {
        if (!channelIdSet) return true;
        if (ticket.channelId && channelIdSet.has(ticket.channelId)) return true;
        if (devopsCfg.jiraLogChannelId && channelIdSet.has(devopsCfg.jiraLogChannelId)) return true;
        if (devopsCfg.jiraPanelChannelId && channelIdSet.has(devopsCfg.jiraPanelChannelId)) return true;
        return false;
    });

    let jiraCreated = 0;
    let jiraIssueCreated = 0;
    let jiraClosed = 0;
    const jiraPerChannel = new Map<string, number>();
    const jiraPerUser = new Map<string, { userName: string; count: number }>();

    for (const ticket of filteredJira) {
        if (ticket.createdAt >= from && ticket.createdAt <= cutoff) {
            jiraCreated += 1;
            if (ticket.issueKey) jiraIssueCreated += 1;
            const chId = ticket.channelId || devopsCfg.jiraLogChannelId || devopsCfg.jiraPanelChannelId || 'jira-default';
            jiraPerChannel.set(chId, (jiraPerChannel.get(chId) ?? 0) + 1);
            const usr = jiraPerUser.get(ticket.userId) ?? { userName: ticket.userName, count: 0 };
            usr.count += 1;
            jiraPerUser.set(ticket.userId, usr);
        }
        if (ticket.closedAt && ticket.closedAt >= from && ticket.closedAt <= cutoff) {
            jiraClosed += 1;
        }
    }

    return { filteredJira, jiraCreated, jiraIssueCreated, jiraClosed, jiraPerChannel, jiraPerUser };
}
