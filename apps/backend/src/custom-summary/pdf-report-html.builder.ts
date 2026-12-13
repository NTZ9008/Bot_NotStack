import {
    filterActiveSummaryModules,
    type CustomSummaryChannelGroup,
    type CustomSummaryChannelRow,
    type CustomSummaryDetailMode,
    type CustomSummaryModule,
    type CustomSummaryPdfTheme,
    type CustomSummaryResponse,
} from '@notstack/shared';
import { getEmbeddedFontCss } from './pdf-browser.manager';
import {
    buildEventCountsTimelineSvg,
    buildTopComparisonSvgs,
    buildVoiceMinutesTimelineSvg,
    channelGroupLabel,
    devopsModuleLabel,
    escapeCssString,
    escapeHtml,
    formatBangkokDateTime,
    formatBangkokShortDateTime,
    formatNum,
    formatThaiDuration,
    pdfEventLabel,
    resolvePdfPlugins,
    stripEmojiForPdf,
    stripMarkdownLinks,
    type PdfPluginState,
} from './pdf-charts.util';

export interface RenderCustomSummaryPdfOptions {
    title: string;
    theme: CustomSummaryPdfTheme;
    detailMode: CustomSummaryDetailMode;
    adminName: string;
    printedAt?: Date;
    maskIds?: boolean;
}

function renderSummaryOverviewSection(
    summary: CustomSummaryResponse,
    enabled: Set<CustomSummaryModule>,
    plugins: PdfPluginState,
): string {
    const v = summary.kpis.voice;
    const m = summary.kpis.messages;
    const s = summary.kpis.server;
    const pr = summary.kpis.githubPr;
    const d = summary.kpis.devops;

    const rows: Array<{ label: string; value: string }> = [
        {
            label: 'ระยะเวลารวมในห้องเสียง',
            value: enabled.has('voice')
                ? `${formatThaiDuration(v.totalSeconds)} (${formatNum(v.sessions)} ช่วงสนทนา · เข้า ${formatNum(v.joins)} / ออก ${formatNum(v.leaves)} / ย้ายห้อง ${formatNum(v.switches)})`
                : 'ไม่ได้เลือกโมดูลห้องเสียง',
        },
        {
            label: 'เวลาสนทนาเฉลี่ยต่อช่วงสนทนา',
            value: enabled.has('voice')
                ? `${v.avgSessionMinutes.toLocaleString('en-US')} นาที${v.activeAtCutoffCount > 0 ? ` (ยังอยู่ในห้อง ณ เวลาตัดยอด ${formatNum(v.activeAtCutoffCount)} คน)` : ''}`
                : '-',
        },
        {
            label: 'ข้อความในช่องแชท',
            value: enabled.has('messages')
                ? `${formatNum(m.totalSent)} ข้อความ (ลบ ${formatNum(m.deleted)} · แก้ไข ${formatNum(m.edited)}${
                      m.busiestChannel ? ` · คึกคักสุด #${stripEmojiForPdf(m.busiestChannel.channelName)} (${formatNum(m.busiestChannel.count)})` : ''
                  })`
                : 'ไม่ได้เลือกโมดูลข้อความ',
        },
        {
            label: 'สมาชิกเข้า-ออก และการใช้คำสั่งบอท',
            value: enabled.has('server')
                ? `เข้า +${formatNum(s.memberJoin)} / ออก -${formatNum(s.memberLeave)} (สุทธิ ${s.netMembers >= 0 ? '+' : ''}${formatNum(s.netMembers)}) · คำสั่งบอท ${formatNum(s.commandsUsed)} ครั้ง`
                : 'ไม่ได้เลือกโมดูลสมาชิกและระบบ',
        },
    ];

    if (plugins.prInstalled) {
        rows.push(
            {
                label: 'กิจกรรม GitHub Pull Request',
                value: enabled.has('githubPr')
                    ? `รวม ${formatNum(pr.totalNotifications)} ครั้ง (เปิด/อัปเดต ${formatNum(pr.openedOrUpdated)} · Merge ${formatNum(pr.merged)} · ปิด ${formatNum(pr.closed)} · PR ไม่ซ้ำ ${formatNum(pr.uniquePrCount)} ใบ)`
                    : 'ไม่ได้เลือกโมดูล GitHub PR',
            },
            {
                label: 'อัตราการ Merge PR (Merge rate)',
                value: enabled.has('githubPr') ? `${pr.mergeRatePercent}%` : '-',
            },
        );
    }

    if (plugins.grafanaInstalled) {
        rows.push({
            label: 'การแจ้งเตือน Grafana Alert',
            value: enabled.has('devops')
                ? `${formatNum(d.grafanaSent)} ครั้ง (Firing ${formatNum(d.grafanaFiring)} / Resolved ${formatNum(d.grafanaResolved)})`
                : 'ไม่ได้เลือกโมดูลสถิติ DevOps',
        });
    }

    if (plugins.jiraInstalled) {
        rows.push({
            label: 'ความเคลื่อนไหว Jira Cards',
            value: enabled.has('devops')
                ? `สร้าง/เปิด ${formatNum(d.jiraCreated + d.jiraIssueCreated)} รายการ · ปิดงาน ${formatNum(d.jiraClosed)} รายการ`
                : plugins.grafanaInstalled
                  ? '-'
                  : 'ไม่ได้เลือกโมดูลสถิติ DevOps',
        });
    }

    rows.push({
        label: 'ผู้ใช้งานที่มีส่วนร่วม (บัญชี Discord)',
        value: `${formatNum(summary.kpis.activeUsers)} คน · เหตุการณ์รวมทั้งหมด ${formatNum(summary.kpis.totalEvents)} รายการ (จาก ${formatNum(summary.channelBreakdown.length)} ห้อง)`,
    });

    const trHtml = rows
        .map(
            (r) => `<tr>
                <td class="kv-key">${escapeHtml(r.label)}</td>
                <td>${escapeHtml(r.value)}</td>
            </tr>`,
        )
        .join('\n');

    const footnoteLines = [
        ...(plugins.prInstalled
            ? ['<div>• <em>อัตราการ Merge PR (Merge rate)</em> = จำนวน PR ที่ Merge ÷ (จำนวน PR ที่ Merge + จำนวน PR ที่ปิดโดยไม่ Merge) × 100</div>']
            : []),
        '<div>• <em>เวลาสนทนาเฉลี่ยต่อช่วง (Session)</em> = เวลารวมทั้งหมดในห้องเสียง ÷ จำนวนช่วงสนทนาที่จับคู่ได้ (รวมการย้ายห้องเสียงและการสนทนาที่ยังเปิดอยู่ ณ เวลาตัดยอด จึงต่างจากเวลาหารด้วยจำนวนครั้งที่เข้าห้อง)</div>',
        '<div>• <em>เวลารวมระดับเซิร์ฟเวอร์ vs รายแถว</em> คำนวณเวลาจริงในหน่วยมิลลิวินาทีแล้วจึงปัดเศษในแต่ละระดับ ตารางรายห้องและรายบุคคลแสดงหน่วยชั่วโมง/นาที (ไม่รวมเศษวินาที) และจำกัดตารางผู้มีส่วนร่วมไว้ที่ 50 อันดับแรก</div>',
    ];

    return `
    <section>
        <h2>สรุปภาพรวม</h2>
        <table class="kv-table">
            <thead>
                <tr>
                    <th style="width: 34%">ตัวชี้วัดหลัก</th>
                    <th>ผลสรุปในช่วงเวลาที่เลือก</th>
                </tr>
            </thead>
            <tbody>
                ${trHtml}
            </tbody>
        </table>
        <div class="footnote">
            <div><strong>นิยามตัวชี้วัด:</strong></div>
            ${footnoteLines.join('\n            ')}
        </div>
    </section>`;
}

function renderTrendsSection(
    summary: CustomSummaryResponse,
    enabled: Set<CustomSummaryModule>,
    plugins: PdfPluginState,
): string {
    const points = summary.timeline;
    const isHourly = summary.range.interval === 'hour';
    const heading = isHourly ? 'แนวโน้มรายชั่วโมง' : 'แนวโน้มรายวัน';

    if (points.length === 0) {
        return `
        <section>
            <h2>${heading}</h2>
            <p class="empty-note">ไม่มีข้อมูลแนวโน้มตามช่วงเวลาที่เลือก</p>
        </section>`;
    }

    const parts: string[] = [];
    if (enabled.has('voice')) {
        parts.push(buildVoiceMinutesTimelineSvg(points));
    }
    if (
        enabled.has('messages') ||
        enabled.has('server') ||
        (enabled.has('githubPr') && plugins.prInstalled) ||
        (enabled.has('devops') && plugins.anyDevopsInstalled)
    ) {
        parts.push(buildEventCountsTimelineSvg(points, enabled, plugins));
    }

    return `
    <section>
        <h2>${heading}</h2>
        <p class="meta" style="margin: 0 0 6pt;">แสดงข้อมูลความละเอียด${isHourly ? 'รายชั่วโมง' : 'รายวัน'}ตามเวลาไทย (Asia/Bangkok) โดยแยกแกนเวลาห้องเสียง (นาที) ออกจากแกนจำนวนเหตุการณ์ (ครั้ง/ข้อความ)</p>
        ${parts.length > 0 ? parts.join('\n') : '<p class="empty-note">ไม่ได้เลือกโมดูลสำหรับแสดงแนวโน้มรายวัน</p>'}
    </section>`;
}

function renderChannelBreakdownSection(
    summary: CustomSummaryResponse,
    detailMode: CustomSummaryDetailMode,
    enabled: Set<CustomSummaryModule>,
    plugins: PdfPluginState,
): string {
    const maxRows = detailMode === 'detailed' ? summary.channelBreakdown.length : Math.min(25, summary.channelBreakdown.length);
    const rows: CustomSummaryChannelRow[] = summary.channelBreakdown.slice(0, maxRows);
    const comparisonHtml = buildTopComparisonSvgs(summary, enabled, plugins);
    const thirdColHeader = plugins.anyDevopsInstalled ? 'DevOps / อื่นๆ' : 'เหตุการณ์อื่นๆ';

    const tableHtml =
        rows.length === 0
            ? '<p class="empty-note">ไม่พบกิจกรรมของห้องในเงื่อนไขที่เลือก</p>'
            : `
        <table>
            <thead>
                <tr>
                    <th class="num" style="width: 32px">#</th>
                    <th style="width: 30%">ชื่อห้อง</th>
                    <th style="width: 72px">ประเภท</th>
                    <th class="num">ข้อความ</th>
                    <th class="num">เวลาห้องเสียง</th>
                    ${plugins.prInstalled ? '<th class="num">GitHub PR</th>' : ''}
                    <th class="num">${thirdColHeader}</th>
                    <th class="num">รวม</th>
                </tr>
            </thead>
            <tbody>
                ${rows
                    .map((row, idx) => {
                        const cleanName = `#${stripEmojiForPdf(row.channelName)}`;
                        const displayKind: CustomSummaryChannelGroup =
                            row.kind === 'devops' && !plugins.prInstalled && !plugins.anyDevopsInstalled ? 'text' : row.kind;
                        const devopsOrOther =
                            (plugins.grafanaInstalled ? row.grafanaAlerts : 0) +
                            (plugins.jiraInstalled ? row.jiraCards : 0) +
                            row.otherEvents;
                        const prCount = plugins.prInstalled ? row.prEvents : 0;
                        const visibleTotal = row.messages + row.voiceJoins + prCount + devopsOrOther;
                        const voiceText = row.voiceSeconds > 0 ? formatThaiDuration(row.voiceSeconds) : '-';
                        return `<tr>
                            <td class="num">${idx + 1}</td>
                            <td>${escapeHtml(cleanName)}</td>
                            <td>${escapeHtml(channelGroupLabel(displayKind))}</td>
                            <td class="num">${row.messages > 0 ? formatNum(row.messages) : '-'}</td>
                            <td class="num">${escapeHtml(voiceText)}</td>
                            ${plugins.prInstalled ? `<td class="num">${prCount > 0 ? formatNum(prCount) : '-'}</td>` : ''}
                            <td class="num">${devopsOrOther > 0 ? formatNum(devopsOrOther) : '-'}</td>
                            <td class="num">${formatNum(visibleTotal)}</td>
                        </tr>`;
                    })
                    .join('\n')}
            </tbody>
        </table>`;

    return `
    <section>
        <h2>สรุปรายห้อง</h2>
        <p class="meta" style="margin: 0 0 6pt;">แสดง ${formatNum(rows.length)} จากทั้งหมด ${formatNum(summary.channelBreakdown.length)} ห้องที่มีความเคลื่อนไหว (จัดกลุ่มแยกตาม Discord Channel ID)</p>
        ${comparisonHtml}
        ${tableHtml}
    </section>`;
}

function renderContributorsSection(
    summary: CustomSummaryResponse,
    detailMode: CustomSummaryDetailMode,
    maskIds: boolean,
    plugins: PdfPluginState,
): string {
    const visibleContributors = plugins.prInstalled
        ? summary.topContributors
        : summary.topContributors.filter((c) => !c.userId.startsWith('github:'));
    const maxRows = detailMode === 'detailed' ? visibleContributors.length : Math.min(20, visibleContributors.length);
    const rows = visibleContributors.slice(0, maxRows);

    const discordOnlyInTable = visibleContributors.filter((c) => !c.userId.startsWith('github:')).length;
    const githubOnlyInTable = visibleContributors.filter((c) => c.userId.startsWith('github:')).length;

    const tableHtml =
        rows.length === 0
            ? '<p class="empty-note">ไม่พบข้อมูลผู้ใช้งานในช่วงเวลาที่เลือก</p>'
            : `
        <table>
            <thead>
                <tr>
                    <th class="num" style="width: 38px">อันดับ</th>
                    <th style="width: 30%">ผู้ใช้งาน</th>
                    <th class="num">เวลาห้องเสียง</th>
                    <th class="num">ข้อความ</th>
                    ${plugins.prInstalled ? '<th class="num">PR</th>' : ''}
                    ${plugins.jiraInstalled ? '<th class="num">Jira</th>' : ''}
                    <th class="num">คำสั่ง</th>
                    <th class="num">คะแนนรวม</th>
                </tr>
            </thead>
            <tbody>
                ${rows
                    .map((row, idx) => {
                        const displayName = row.isBot ? `${row.userName} [BOT]` : row.userName;
                        const voiceText = row.voiceSeconds > 0 ? formatThaiDuration(row.voiceSeconds) : '-';
                        const idMeta = !maskIds ? `<div class="meta">ID: ${escapeHtml(row.userId)}</div>` : '';
                        return `<tr>
                            <td class="num">${idx + 1}</td>
                            <td>
                                <div><strong>${escapeHtml(displayName)}</strong></div>
                                ${idMeta}
                            </td>
                            <td class="num">${escapeHtml(voiceText)}</td>
                            <td class="num">${row.messages > 0 ? formatNum(row.messages) : '-'}</td>
                            ${plugins.prInstalled ? `<td class="num">${row.prActivity > 0 ? formatNum(row.prActivity) : '-'}</td>` : ''}
                            ${plugins.jiraInstalled ? `<td class="num">${row.jiraTickets > 0 ? formatNum(row.jiraTickets) : '-'}</td>` : ''}
                            <td class="num">${row.commandsUsed > 0 ? formatNum(row.commandsUsed) : '-'}</td>
                            <td class="num"><strong>${formatNum(row.totalScore)}</strong></td>
                        </tr>`;
                    })
                    .join('\n')}
            </tbody>
        </table>`;

    const formulaParts = [
        'เวลาห้องเสียง (นาที)',
        'จำนวนข้อความ',
        ...(plugins.prInstalled ? ['(5 × กิจกรรม GitHub PR)'] : []),
        ...(plugins.jiraInstalled ? ['(3 × Jira Cards)'] : []),
        'จำนวนคำสั่งบอทที่ใช้',
    ];

    const githubFootnote = plugins.prInstalled
        ? `<div><strong>ความหมายของจำนวนผู้ใช้งาน 2 ชุด:</strong> ตัวเลขในสรุปภาพรวม (${formatNum(summary.kpis.activeUsers)} คน) นับเฉพาะบัญชีผู้ใช้ Discord ที่มีส่วนร่วมจริง ส่วนตารางผู้มีส่วนร่วมสูงสุด (${formatNum(visibleContributors.length)} รายการ) รวมทั้งบัญชี Discord (${formatNum(discordOnlyInTable)} ราย) และผู้เขียน PR จาก GitHub ที่ยังไม่ได้ผูกบัญชี Discord ในระบบ (<code>github:&lt;username&gt;</code> จำนวน ${formatNum(githubOnlyInTable)} ราย)</div>`
        : '';

    return `
    <section>
        <h2>ผู้ใช้งานที่มีส่วนร่วมสูงสุด</h2>
        <p class="meta" style="margin: 0 0 6pt;">แสดง ${formatNum(rows.length)} อันดับแรกจาก ${formatNum(visibleContributors.length)} รายการที่จัดอันดับ (สูงสุด 50 อันดับ)</p>
        ${tableHtml}
        <div class="footnote">
            <div><strong>สูตรคำนวณคะแนนรวม:</strong> คะแนนรวม = ${formulaParts.join(' + ')}</div>
            ${githubFootnote}
        </div>
    </section>`;
}

function renderDetailedLogsAppendix(summary: CustomSummaryResponse, maskIds: boolean): string {
    const logs = summary.detailedLogs;
    const truncatedNote = summary.detailedLogsTruncated
        ? `(${formatNum(logs.length)} รายการล่าสุดจากทั้งหมด ${formatNum(summary.kpis.totalEvents)}+ เหตุการณ์)`
        : `(${formatNum(logs.length)} รายการจากทั้งหมด ${formatNum(logs.length)} รายการ)`;

    const tableHtml =
        logs.length === 0
            ? '<p class="empty-note">ไม่มีรายการบันทึกกิจกรรมในช่วงเวลาที่เลือก</p>'
            : `
        <table class="appendix-table">
            <thead>
                <tr>
                    <th style="width: 72px">เวลา</th>
                    <th style="width: 88px">เหตุการณ์</th>
                    <th style="width: 102px">ผู้ใช้งาน</th>
                    <th style="width: 118px">ห้อง</th>
                    <th>รายละเอียด</th>
                </tr>
            </thead>
            <tbody>
                ${logs
                    .map((log) => {
                        const timeStr = formatBangkokShortDateTime(log.createdAt);
                        const evtText = pdfEventLabel(log);
                        const rawUser = log.userName || (maskIds ? 'ผู้ใช้ (ปกปิด ID)' : log.userId) || '-';
                        const chanStr = log.channelName ? `#${stripEmojiForPdf(log.channelName)}` : '-';
                        const cleanSummary = stripMarkdownLinks(log.summary || '-');

                        return `<tr>
                            <td style="white-space: nowrap; color: var(--muted);">${escapeHtml(timeStr)}</td>
                            <td><strong>${escapeHtml(evtText)}</strong></td>
                            <td>${escapeHtml(rawUser)}</td>
                            <td>${escapeHtml(chanStr)}</td>
                            <td>${escapeHtml(cleanSummary)}</td>
                        </tr>`;
                    })
                    .join('\n')}
            </tbody>
        </table>`;

    return `
    <section class="appendix-section">
        <h2 class="appendix">ภาคผนวก: บันทึกกิจกรรม ${escapeHtml(truncatedNote)}</h2>
        ${
            summary.detailedLogsTruncated
                ? `<p class="meta" style="margin: 0 0 6pt;">หมายเหตุ: รายการนี้ถูกจำกัดไว้เฉพาะ ${formatNum(logs.length)} รายการล่าสุด เนื่องจากจำนวนเหตุการณ์รวมในช่วงเวลาที่เลือก (${formatNum(summary.kpis.totalEvents)} เหตุการณ์) เกินขีดจำกัดต่อไฟล์รายงาน</p>`
                : ''
        }
        ${tableHtml}
    </section>`;
}

export function buildReportHtml(summary: CustomSummaryResponse, opts: RenderCustomSummaryPdfOptions, printedAt = new Date()): string {
    const maskIds = Boolean(opts.maskIds);
    const plugins = resolvePdfPlugins(summary);
    const activeModules = filterActiveSummaryModules(summary.filters.modules, summary.installedPlugins);
    const enabled = new Set<CustomSummaryModule>(activeModules);
    const printedLabel = formatBangkokDateTime(printedAt);
    const title = opts.title.trim() || `รายงานสรุปกิจกรรมเซิร์ฟเวอร์ ${summary.guild.name}`;
    const selected = summary.filters.selectedChannels;
    const channelsSummary =
        selected.length === 0
            ? `ทุกห้องในเซิร์ฟเวอร์ (${formatNum(summary.availableChannels.length)} ห้อง)`
            : selected.length <= 6
              ? selected.map((c) => `#${stripEmojiForPdf(c.name)}`).join(', ')
              : `${selected
                    .slice(0, 6)
                    .map((c) => `#${stripEmojiForPdf(c.name)}`)
                    .join(', ')} (+${formatNum(selected.length - 6)} ห้อง)`;

    const moduleLabelMap: Record<CustomSummaryModule, string> = {
        voice: 'ห้องเสียง',
        messages: 'ข้อความ',
        server: 'สมาชิกและระบบ',
        githubPr: 'GitHub PR',
        devops: devopsModuleLabel(plugins),
    };
    const moduleText = activeModules.map((m) => moduleLabelMap[m] ?? m).join(', ') || '-';
    const userFilterText = summary.filters.userId
        ? maskIds
            ? 'กรองเฉพาะผู้ใช้ (ปกปิด ID)'
            : `User ID: ${summary.filters.userId}`
        : summary.filters.userQuery
          ? `ค้นหาผู้ใช้: ${summary.filters.userQuery}`
          : 'สมาชิกทุกคน';

    const dataModeLabel =
        opts.detailMode === 'detailed'
            ? 'รายงานฉบับสมบูรณ์ (รวมภาคผนวกบันทึกกิจกรรมรายบรรทัด)'
            : 'รายงานสรุปสำหรับผู้บริหาร';

    const footerLeft = `${summary.guild.name} · รายงานสรุปกิจกรรมเซิร์ฟเวอร์ · พิมพ์เมื่อ ${printedLabel}`;

    const fontCss = getEmbeddedFontCss();
    const sectionsHtml = [
        renderSummaryOverviewSection(summary, enabled, plugins),
        renderTrendsSection(summary, enabled, plugins),
        renderChannelBreakdownSection(summary, opts.detailMode, enabled, plugins),
        renderContributorsSection(summary, opts.detailMode, maskIds, plugins),
        opts.detailMode === 'detailed' ? renderDetailedLogsAppendix(summary, maskIds) : '',
    ]
        .filter(Boolean)
        .join('\n');

    return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
${fontCss}

@page {
    size: A4 portrait;
    margin: 18mm 15mm 20mm;
    @bottom-left {
        content: "${escapeCssString(footerLeft)}";
        font-family: 'Sarabun', 'Noto Sans Thai', 'Leelawadee UI', 'Tahoma', sans-serif;
        font-size: 8pt;
        color: #6B7280;
        border-top: 0.5pt solid #D1D5DB;
        padding-top: 4pt;
        vertical-align: top;
        white-space: nowrap;
    }
    @bottom-right {
        content: "หน้า " counter(page) " จาก " counter(pages);
        font-family: 'Sarabun', 'Noto Sans Thai', 'Leelawadee UI', 'Tahoma', sans-serif;
        font-size: 8pt;
        color: #6B7280;
        border-top: 0.5pt solid #D1D5DB;
        padding-top: 4pt;
        vertical-align: top;
    }
}

:root {
    --ink: #1F2937;
    --muted: #6B7280;
    --rule: #D1D5DB;
    --brand: #1E3A5F;
    --zebra: #F5F7FA;
    --ok: #2E7D32;
    --warn: #B45309;
    --bad: #B91C1C;
}

html {
    font-family: 'Sarabun', 'Noto Sans Thai', sans-serif;
    text-rendering: geometricPrecision;
}

* {
    box-sizing: border-box;
    letter-spacing: 0;
}

body {
    margin: 0;
    font-size: 10.5pt;
    line-height: 1.5;
    color: var(--ink);
    background: #FFFFFF;
    counter-reset: sec;
}

h1 {
    font-size: 20pt;
    font-weight: 700;
    color: var(--brand);
    margin: 0;
    line-height: 1.25;
}

h2 {
    font-size: 13pt;
    font-weight: 700;
    color: var(--brand);
    border-bottom: 1.5pt solid var(--brand);
    padding-bottom: 2pt;
    margin: 14pt 0 6pt;
    break-after: avoid;
    page-break-after: avoid;
    counter-increment: sec;
}

h2::before {
    content: counter(sec) ". ";
}

h2.appendix {
    counter-increment: none;
}

h2.appendix::before {
    content: none;
}

.report-header {
    border-bottom: 1.5pt solid var(--brand);
    padding-bottom: 8pt;
    margin-bottom: 12pt;
}

.subtitle-grid {
    margin-top: 5pt;
    font-size: 9.5pt;
    color: var(--ink);
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2pt 16pt;
}

.meta {
    color: var(--muted);
    font-size: 9pt;
}

.meta-block {
    margin-top: 5pt;
    line-height: 1.45;
}

table {
    width: 100%;
    border-collapse: collapse;
    font-size: 9.5pt;
}

thead {
    display: table-header-group;
}

th {
    background: var(--brand);
    color: #FFFFFF;
    font-weight: 600;
    text-align: left;
    padding: 4pt 6pt;
}

td {
    padding: 3.5pt 6pt;
    border-bottom: 0.5pt solid var(--rule);
    vertical-align: top;
    overflow-wrap: anywhere;
}

tr {
    break-inside: avoid;
    page-break-inside: avoid;
}

tbody tr:nth-child(even) {
    background: var(--zebra);
}

td.num, th.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.kv-key {
    font-weight: 600;
    color: var(--ink);
}

.footnote {
    margin-top: 6pt;
    padding: 5pt 8pt;
    background: var(--zebra);
    border-left: 2pt solid var(--brand);
    font-size: 8.5pt;
    line-height: 1.45;
    color: var(--muted);
    break-inside: avoid;
    page-break-inside: avoid;
}

.empty-note {
    font-size: 9.5pt;
    color: var(--muted);
    padding: 8pt 10pt;
    border: 0.5pt solid var(--rule);
    background: var(--zebra);
}

.chart-panel {
    border: 0.75pt solid var(--rule);
    padding: 7pt 9pt;
    margin-bottom: 8pt;
    break-inside: avoid;
    page-break-inside: avoid;
}

.chart-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8pt;
    margin-bottom: 4pt;
    flex-wrap: wrap;
}

.chart-title {
    font-size: 9.5pt;
    font-weight: 600;
    color: var(--brand);
}

.chart-meta {
    font-size: 8.5pt;
    color: var(--muted);
}

.chart-legend {
    display: flex;
    gap: 10pt;
    flex-wrap: wrap;
    font-size: 8pt;
    color: var(--muted);
}

.legend-item {
    display: inline-flex;
    align-items: center;
    gap: 4pt;
}

.chart-svg {
    display: block;
    width: 100%;
    height: auto;
}

.top-bar-list {
    display: flex;
    flex-direction: column;
    gap: 5pt;
    margin-top: 3pt;
}

.top-bar-row {
    display: grid;
    grid-template-columns: minmax(0, 44%) 1fr auto;
    align-items: center;
    gap: 6pt;
    font-size: 8.5pt;
}

.top-bar-label {
    color: var(--ink);
    overflow-wrap: anywhere;
    line-height: 1.25;
}

.top-bar-track {
    width: 100%;
    height: 7pt;
    display: block;
}

.top-bar-val {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--ink);
    text-align: right;
}

.chart-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8pt;
    margin-bottom: 8pt;
}

.chart-grid-1 {
    margin-bottom: 8pt;
}

.appendix-section {
    break-before: page;
    page-break-before: always;
}

.appendix-table {
    font-size: 8.5pt;
}

.appendix-table th {
    padding: 3.5pt 5pt;
}

.appendix-table td {
    padding: 3pt 5pt;
    line-height: 1.4;
}

code {
    font-family: 'Sarabun', 'Noto Sans Thai', monospace;
    background: #EEF2F6;
    padding: 0 3pt;
}
</style>
</head>
<body>
    <header class="report-header">
        <h1>${escapeHtml(title)}</h1>
        <div class="subtitle-grid">
            <div><strong>ช่วงข้อมูล:</strong> ${escapeHtml(formatBangkokDateTime(summary.range.from))} – ${escapeHtml(formatBangkokDateTime(summary.range.to))}</div>
            <div><strong>วันที่พิมพ์รายงาน:</strong> ${escapeHtml(printedLabel)}</div>
            <div><strong>ผู้จัดทำรายงาน:</strong> ${escapeHtml(opts.adminName)}</div>
            <div><strong>โหมดเอกสาร:</strong> ${escapeHtml(dataModeLabel)}</div>
        </div>
        <div class="meta meta-block">
            <span>เซิร์ฟเวอร์: ${escapeHtml(summary.guild.name)}</span>
            ${!maskIds ? `<span> · Server ID: ${escapeHtml(summary.guild.id)}</span>` : '<span> · ปกปิด Discord ID</span>'}
            <span> · โมดูล: ${escapeHtml(moduleText)}</span>
            <span> · ตัวกรองผู้ใช้: ${escapeHtml(userFilterText)} (${summary.filters.includeBots ? 'รวมบอท' : 'ไม่รวมบอท'})</span>
            <span> · ห้องที่เลือก: ${escapeHtml(channelsSummary)}</span>
        </div>
    </header>
    ${sectionsHtml}
</body>
</html>`;
}
