import type {
    CustomSummaryChannelGroup,
    CustomSummaryLogRow,
    CustomSummaryModule,
    CustomSummaryResponse,
    PluginId,
} from '@notstack/shared';

const BANGKOK_TZ = 'Asia/Bangkok';

export function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function escapeCssString(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');
}

/** ตัดอีโมจิออกจากชื่อห้องเฉพาะในรายงาน PDF เพื่อความเป็นทางการของเอกสาร */
export function stripEmojiForPdf(name: string): string {
    const cleaned = name.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').replace(/\s+/g, ' ').trim();
    return cleaned || name.trim();
}

/** แปลงลิงก์ Markdown [text](url) ให้เหลือเฉพาะข้อความธรรมดาในตาราง Log */
export function stripMarkdownLinks(text: string): string {
    return text.replace(/\[([^[\]\n]+)\]\([^)\s]+\)/g, '$1');
}

/** ปรับชื่อเหตุการณ์ใน PDF ให้กระชับตรงบริบทรายงานทางการ */
export function pdfEventLabel(log: CustomSummaryLogRow): string {
    if (log.eventLabel === 'PR แจ้งเตือน') return 'เปิด PR';
    return log.eventLabel;
}

export function formatNum(value: number): string {
    return value.toLocaleString('en-US');
}

export function formatThaiDuration(totalSeconds: number): string {
    const safe = Math.max(0, Math.round(totalSeconds));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    if (hours === 0) return `${minutes} นาที`;
    return `${formatNum(hours)} ชม. ${minutes} นาที`;
}

export function formatBangkokDateTime(value: string | Date): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return `${new Intl.DateTimeFormat('th-TH', {
        timeZone: BANGKOK_TZ,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(date)} น.`;
}

export function formatBangkokShortDateTime(value: string | Date): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return new Intl.DateTimeFormat('th-TH', {
        timeZone: BANGKOK_TZ,
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(date);
}

export function channelGroupLabel(kind: CustomSummaryChannelGroup): string {
    if (kind === 'voice') return 'ห้องเสียง';
    if (kind === 'devops') return 'DevOps';
    return 'ข้อความ';
}

function computeNiceScale(maxValue: number, tickCount = 4): { niceMax: number; ticks: number[] } {
    if (maxValue <= 0) {
        return { niceMax: 4, ticks: [0, 1, 2, 3, 4] };
    }
    const rawStep = maxValue / tickCount;
    const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const fraction = rawStep / magnitude;
    let niceFraction = 1;
    if (fraction > 5) niceFraction = 10;
    else if (fraction > 2) niceFraction = 5;
    else if (fraction > 1) niceFraction = 2;

    const step = Math.max(1, Math.ceil(niceFraction * magnitude));
    const niceMax = step * tickCount;
    const ticks: number[] = [];
    for (let i = 0; i <= tickCount; i++) {
        ticks.push(step * i);
    }
    return { niceMax, ticks };
}

export function buildVoiceMinutesTimelineSvg(points: CustomSummaryResponse['timeline']): string {
    const w = 680;
    const h = 165;
    const padL = 48;
    const padR = 16;
    const padT = 14;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const values = points.map((p) => p.voiceMinutes);
    const maxVal = Math.max(0, ...values);
    const totalVoice = values.reduce((sum, v) => sum + v, 0);
    const { niceMax, ticks } = computeNiceScale(maxVal, 4);

    const xAt = (idx: number) =>
        points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
    const yAt = (val: number) => padT + plotH - (val / niceMax) * plotH;

    const gridLines = ticks
        .map((tick) => {
            const y = yAt(tick).toFixed(1);
            return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E5E7EB" stroke-width="1" />
<text x="${padL - 6}" y="${y}" text-anchor="end" dominant-baseline="middle" font-size="9.5" fill="#6B7280">${formatNum(tick)}</text>`;
        })
        .join('\n');

    const coords = points.map((pt, idx) => ({
        x: xAt(idx),
        y: yAt(pt.voiceMinutes),
        label: pt.label,
    }));

    const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPath =
        coords.length > 1
            ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
            : '';

    const markers =
        coords.length <= 35
            ? coords
                  .map(
                      (c) =>
                          `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="2.6" fill="#1E3A5F" stroke="#FFFFFF" stroke-width="0.9" />`,
                  )
                  .join('')
            : '';

    const labelStride = Math.max(1, Math.ceil(points.length / 8));
    const xLabels = coords
        .filter((_, idx) => idx % labelStride === 0 || idx === coords.length - 1)
        .map((c) => {
            const x = Math.min(w - 18, Math.max(padL + 12, c.x));
            return `<text x="${x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="9" fill="#6B7280">${escapeHtml(c.label)}</text>`;
        })
        .join('');

    return `
    <div class="chart-panel">
        <div class="chart-head">
            <span class="chart-title">เวลาใช้งานห้องเสียง (หน่วย: นาที)</span>
            <span class="chart-meta">รวม ${formatNum(totalVoice)} นาที · สูงสุดต่อช่วงเวลา ${formatNum(maxVal)} นาที</span>
        </div>
        <svg viewBox="0 0 ${w} ${h}" class="chart-svg" role="img" aria-label="กราฟเวลาใช้งานห้องเสียง">
            ${gridLines}
            <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#9CA3AF" stroke-width="1" />
            ${areaPath ? `<path d="${areaPath}" fill="rgba(30, 58, 95, 0.10)" />` : ''}
            ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="#1E3A5F" stroke-width="2" />` : ''}
            ${markers}
            ${xLabels}
        </svg>
    </div>`;
}

export interface PdfPluginState {
    prInstalled: boolean;
    grafanaInstalled: boolean;
    jiraInstalled: boolean;
    anyDevopsInstalled: boolean;
}

export function resolvePdfPlugins(summary: CustomSummaryResponse): PdfPluginState {
    const installed = summary.installedPlugins;
    if (!installed) {
        return {
            prInstalled: true,
            grafanaInstalled: true,
            jiraInstalled: true,
            anyDevopsInstalled: true,
        };
    }
    const set = new Set<PluginId>(installed);
    const prInstalled = set.has('github-pr');
    const grafanaInstalled = set.has('grafana-alert');
    const jiraInstalled = set.has('jira-card');
    return {
        prInstalled,
        grafanaInstalled,
        jiraInstalled,
        anyDevopsInstalled: grafanaInstalled || jiraInstalled,
    };
}

export function devopsSeriesLabel(plugins: PdfPluginState): string {
    if (plugins.grafanaInstalled && plugins.jiraInstalled) return 'DevOps (Grafana/Jira)';
    if (plugins.grafanaInstalled) return 'DevOps (Grafana Alert)';
    return 'DevOps (Jira Card)';
}

export function devopsModuleLabel(plugins: PdfPluginState): string {
    if (plugins.grafanaInstalled && plugins.jiraInstalled) return 'DevOps (Grafana Alert & Jira Card)';
    if (plugins.grafanaInstalled) return 'DevOps (Grafana Alert)';
    return 'DevOps (Jira Card)';
}

export function buildEventCountsTimelineSvg(
    points: CustomSummaryResponse['timeline'],
    enabled: Set<CustomSummaryModule>,
    plugins: PdfPluginState,
): string {
    const seriesList: Array<{
        key: string;
        label: string;
        stroke: string;
        dash: string;
        marker: 'circle' | 'square' | 'diamond';
        value: (pt: CustomSummaryResponse['timeline'][number]) => number;
    }> = [];

    if (enabled.has('messages')) {
        seriesList.push({
            key: 'messages',
            label: 'ข้อความที่ส่ง',
            stroke: '#1E3A5F',
            dash: '',
            marker: 'circle',
            value: (pt) => pt.messages,
        });
    }
    if (enabled.has('server')) {
        seriesList.push({
            key: 'server',
            label: 'สมาชิกเข้า-ออกเซิร์ฟเวอร์',
            stroke: '#2E7D32',
            dash: '4,2',
            marker: 'circle',
            value: (pt) => pt.memberJoin + pt.memberLeave,
        });
    }
    if (enabled.has('githubPr') && plugins.prInstalled) {
        seriesList.push({
            key: 'pr',
            label: 'GitHub PR (แจ้งเตือน/Merge/ปิด)',
            stroke: '#B45309',
            dash: '6,3',
            marker: 'square',
            value: (pt) => pt.prSent + pt.prMerged + pt.prClosed,
        });
    }
    if (enabled.has('devops') && plugins.anyDevopsInstalled) {
        seriesList.push({
            key: 'devops',
            label: devopsSeriesLabel(plugins),
            stroke: '#6B7280',
            dash: '2.5,2.5',
            marker: 'diamond',
            value: (pt) => (plugins.grafanaInstalled ? pt.grafanaAlerts : 0) + (plugins.jiraInstalled ? pt.jiraCards : 0),
        });
    }

    if (seriesList.length === 0) return '';

    const w = 680;
    const h = 172;
    const padL = 48;
    const padR = 16;
    const padT = 14;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    let maxVal = 0;
    for (const s of seriesList) {
        for (const pt of points) {
            maxVal = Math.max(maxVal, s.value(pt));
        }
    }
    const { niceMax, ticks } = computeNiceScale(maxVal, 4);

    const xAt = (idx: number) =>
        points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
    const yAt = (val: number) => padT + plotH - (val / niceMax) * plotH;

    const gridLines = ticks
        .map((tick) => {
            const y = yAt(tick).toFixed(1);
            return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E5E7EB" stroke-width="1" />
<text x="${padL - 6}" y="${y}" text-anchor="end" dominant-baseline="middle" font-size="9.5" fill="#6B7280">${formatNum(tick)}</text>`;
        })
        .join('\n');

    const paths = seriesList
        .map((s) => {
            const pts = points.map((pt, idx) => ({
                x: xAt(idx),
                y: yAt(s.value(pt)),
            }));
            const d = pts.map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
            const dashAttr = s.dash ? ` stroke-dasharray="${s.dash}"` : '';
            const markerEls =
                pts.length <= 35
                    ? pts
                          .map((c) => {
                              if (s.marker === 'square') {
                                  return `<rect x="${(c.x - 2.3).toFixed(1)}" y="${(c.y - 2.3).toFixed(1)}" width="4.6" height="4.6" fill="${s.stroke}" stroke="#FFFFFF" stroke-width="0.7" />`;
                              }
                              if (s.marker === 'diamond') {
                                  return `<polygon points="${c.x.toFixed(1)},${(c.y - 3).toFixed(1)} ${(c.x + 3).toFixed(1)},${c.y.toFixed(1)} ${c.x.toFixed(1)},${(c.y + 3).toFixed(1)} ${(c.x - 3).toFixed(1)},${c.y.toFixed(1)}" fill="${s.stroke}" stroke="#FFFFFF" stroke-width="0.7" />`;
                              }
                              return `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="2.5" fill="${s.stroke}" stroke="#FFFFFF" stroke-width="0.7" />`;
                          })
                          .join('')
                    : '';

            return `${pts.length > 1 ? `<path d="${d}" fill="none" stroke="${s.stroke}" stroke-width="1.9"${dashAttr} />` : ''}${markerEls}`;
        })
        .join('\n');

    const labelStride = Math.max(1, Math.ceil(points.length / 8));
    const xLabels = points
        .map((pt, idx) => ({ x: xAt(idx), label: pt.label, idx }))
        .filter((item) => item.idx % labelStride === 0 || item.idx === points.length - 1)
        .map((item) => {
            const x = Math.min(w - 18, Math.max(padL + 12, item.x));
            return `<text x="${x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="9" fill="#6B7280">${escapeHtml(item.label)}</text>`;
        })
        .join('');

    const legendItems = seriesList
        .map((s) => {
            const dashAttr = s.dash ? ` stroke-dasharray="${s.dash}"` : '';
            return `<span class="legend-item"><svg width="20" height="10" viewBox="0 0 20 10"><line x1="0" y1="5" x2="20" y2="5" stroke="${s.stroke}" stroke-width="2"${dashAttr} /></svg><span>${escapeHtml(s.label)}</span></span>`;
        })
        .join('');

    return `
    <div class="chart-panel">
        <div class="chart-head">
            <span class="chart-title">ปริมาณเหตุการณ์แยกตามประเภท (หน่วย: ครั้ง / ข้อความ)</span>
            <div class="chart-legend">${legendItems}</div>
        </div>
        <svg viewBox="0 0 ${w} ${h}" class="chart-svg" role="img" aria-label="กราฟปริมาณเหตุการณ์ตามประเภท">
            ${gridLines}
            <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#9CA3AF" stroke-width="1" />
            ${paths}
            ${xLabels}
        </svg>
    </div>`;
}

export function buildTopComparisonSvgs(
    summary: CustomSummaryResponse,
    enabled: Set<CustomSummaryModule>,
    plugins: PdfPluginState,
): string {
    const voiceTop = enabled.has('voice') ? summary.voiceChannels.filter((r) => r.totalSeconds > 0).slice(0, 8) : [];
    const prTop = plugins.prInstalled && enabled.has('githubPr') ? summary.prBreakdown.byRepo.filter((r) => r.total > 0).slice(0, 8) : [];

    if (voiceTop.length === 0 && prTop.length === 0) return '';

    const panels: string[] = [];

    if (voiceTop.length > 0) {
        const maxSec = Math.max(1, ...voiceTop.map((r) => r.totalSeconds));
        const rowsHtml = voiceTop
            .map((row) => {
                const pct = Math.max(2, (row.totalSeconds / maxSec) * 100);
                const label = `#${stripEmojiForPdf(row.channelName)}`;
                return `<div class="top-bar-row">
                    <span class="top-bar-label">${escapeHtml(label)}</span>
                    <svg class="top-bar-track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                        <rect x="0" y="0" width="100" height="8" rx="2" fill="#E5E7EB" />
                        <rect x="0" y="0" width="${pct.toFixed(1)}" height="8" rx="2" fill="#1E3A5F" />
                    </svg>
                    <span class="top-bar-val">${escapeHtml(formatThaiDuration(row.totalSeconds))}</span>
                </div>`;
            })
            .join('\n');

        panels.push(`
        <div class="chart-panel chart-panel-half">
            <div class="chart-head">
                <span class="chart-title">Top ${voiceTop.length} ห้องเสียงที่มีการใช้งาน</span>
                <span class="chart-meta">ตัดห้องที่เวลาเป็น 0 ออก</span>
            </div>
            <div class="top-bar-list">${rowsHtml}</div>
        </div>`);
    }

    if (prTop.length > 0) {
        const maxTotal = Math.max(1, ...prTop.map((r) => r.total));
        const rowsHtml = prTop
            .map((repo) => {
                let curX = 0;
                const segments = [
                    { count: repo.merged, color: '#1E3A5F' },
                    { count: repo.sent, color: '#9CA3AF' },
                    { count: repo.closed, color: '#B45309' },
                ];
                const rects = segments
                    .filter((s) => s.count > 0)
                    .map((s) => {
                        const segW = (s.count / maxTotal) * 100;
                        const rect = `<rect x="${curX.toFixed(1)}" y="0" width="${segW.toFixed(1)}" height="8" fill="${s.color}" />`;
                        curX += segW;
                        return rect;
                    })
                    .join('');
                return `<div class="top-bar-row">
                    <span class="top-bar-label">${escapeHtml(repo.repoFullName)}</span>
                    <svg class="top-bar-track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                        <rect x="0" y="0" width="100" height="8" rx="2" fill="#E5E7EB" />
                        ${rects}
                    </svg>
                    <span class="top-bar-val">${formatNum(repo.total)}</span>
                </div>`;
            })
            .join('\n');

        panels.push(`
        <div class="chart-panel chart-panel-half">
            <div class="chart-head">
                <span class="chart-title">Top ${prTop.length} Repository (GitHub PR)</span>
                <div class="chart-legend">
                    <span class="legend-item"><svg width="10" height="10"><rect width="10" height="8" y="1" fill="#1E3A5F"/></svg><span>Merge</span></span>
                    <span class="legend-item"><svg width="10" height="10"><rect width="10" height="8" y="1" fill="#9CA3AF"/></svg><span>เปิด/อัปเดต</span></span>
                    <span class="legend-item"><svg width="10" height="10"><rect width="10" height="8" y="1" fill="#B45309"/></svg><span>ปิด</span></span>
                </div>
            </div>
            <div class="top-bar-list">${rowsHtml}</div>
        </div>`);
    }

    return `<div class="${panels.length === 2 ? 'chart-grid-2' : 'chart-grid-1'}">${panels.join('')}</div>`;
}
