'use strict';

const { after, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');

const backendRequire = createRequire(path.resolve(__dirname, '../apps/backend/dist/main.js'));
const { pairVoiceSessions, buildBangkokBuckets, bangkokBucketKey } = backendRequire('./custom-summary/voice-pairing.util.js');
const { renderCustomSummaryPdf, buildReportHtml, closePdfBrowser, findBrowserExecutable } = backendRequire('./custom-summary/custom-summary-pdf.service.js');
const { CustomSummaryService } = backendRequire('./custom-summary/custom-summary.service.js');
const { ChannelType } = backendRequire('discord.js');
const {
    CUSTOM_SUMMARY_MODULES,
    customSummaryRequestSchema,
    customSummaryPdfRequestSchema,
    filterActiveSummaryModules,
} = require('../packages/shared/dist/index.js');

const CH_TEXT = '111111111111111111';
const CH_VOICE_A = '222222222222222222';
const CH_VOICE_B = '333333333333333333';
const CH_DEVOPS = '444444444444444444';
const USER_A = '555555555555555555';
const USER_B = '666666666666666666';
const GUILD_ID = '999999999999999999';

describe('customSummary Zod schemas', () => {
    it('validates customSummaryRequestSchema and deduplicates modules', () => {
        const parsed = customSummaryRequestSchema.parse({
            from: '2026-11-10T00:00:00.000Z',
            to: '2026-11-14T00:00:00.000Z',
            channelIds: [CH_VOICE_A, CH_TEXT],
            modules: ['voice', 'messages', 'voice'],
            includeBots: true,
        });

        assert.deepEqual(parsed.modules, ['voice', 'messages']);
        assert.deepEqual(parsed.channelIds, [CH_VOICE_A, CH_TEXT]);
        assert.equal(parsed.includeBots, true);
        assert.equal(parsed.interval, 'auto');
    });

    it('rejects empty modules, malformed channel ids, and inverted date range', () => {
        assert.throws(() =>
            customSummaryRequestSchema.parse({
                modules: [],
            }),
        );

        assert.throws(() =>
            customSummaryRequestSchema.parse({
                channelIds: ['not-a-snowflake'],
            }),
        );

        assert.throws(() =>
            customSummaryRequestSchema.parse({
                from: '2026-11-14T10:00:00.000Z',
                to: '2026-11-14T08:00:00.000Z',
            }),
        );
    });

    it('applies PDF export defaults and validates options', () => {
        const parsed = customSummaryPdfRequestSchema.parse({
            title: 'รายงานสรุปประจำสัปดาห์ ห้องไหลลื่นคลื่นศาลายา',
        });

        assert.equal(parsed.theme, 'dark');
        assert.equal(parsed.detailMode, 'executive');
        assert.deepEqual(parsed.modules, [...CUSTOM_SUMMARY_MODULES]);
        assert.throws(() => customSummaryPdfRequestSchema.parse({ title: '   ', theme: 'dark' }));
        assert.throws(() => customSummaryPdfRequestSchema.parse({ title: 'OK', theme: 'sepia' }));
    });

    it('normalizes legacy devopsOther module to server + devops and filters by installed plugins', () => {
        const legacy = customSummaryRequestSchema.parse({
            modules: ['voice', 'devopsOther'],
        });
        assert.deepEqual(legacy.modules, ['voice', 'server', 'devops']);

        assert.deepEqual(filterActiveSummaryModules(CUSTOM_SUMMARY_MODULES, []), ['voice', 'messages', 'server']);
        assert.deepEqual(filterActiveSummaryModules(CUSTOM_SUMMARY_MODULES, ['grafana-alert']), ['voice', 'messages', 'server', 'devops']);
        assert.deepEqual(filterActiveSummaryModules(CUSTOM_SUMMARY_MODULES, ['github-pr']), ['voice', 'messages', 'server', 'githubPr']);
        assert.deepEqual(filterActiveSummaryModules(CUSTOM_SUMMARY_MODULES, ['github-pr', 'grafana-alert', 'jira-card']), [
            'voice',
            'messages',
            'server',
            'githubPr',
            'devops',
        ]);
    });
});

describe('pairVoiceSessions engine', () => {
    it('pairs join -> switch -> leave across channels even when filtering single channel', () => {
        const from = Date.parse('2026-11-14T02:00:00.000Z');
        const to = Date.parse('2026-11-14T06:00:00.000Z');
        const events = [
            {
                id: 1,
                eventKey: 'voiceJoin',
                userId: USER_A,
                userName: 'นัท',
                channelId: CH_VOICE_A,
                channelName: 'ไหลลื่นคลื่นศาลายา',
                createdAt: new Date('2026-11-14T03:00:00.000Z'),
            },
            {
                id: 2,
                eventKey: 'voiceSwitch',
                userId: USER_A,
                userName: 'นัท',
                channelId: CH_VOICE_B,
                channelName: "println('ห้องเล่นเกม')",
                createdAt: new Date('2026-11-14T03:25:00.000Z'),
            },
            {
                id: 3,
                eventKey: 'voiceLeave',
                userId: USER_A,
                userName: 'นัท',
                channelId: CH_VOICE_B,
                channelName: "println('ห้องเล่นเกม')",
                createdAt: new Date('2026-11-14T04:10:00.000Z'),
            },
        ];

        const all = pairVoiceSessions(events, { from, to, now: to }, 'hour');
        assert.equal(all.totals.sessions, 2);
        assert.equal(all.totals.totalSeconds, 70 * 60);
        assert.equal(all.byChannel.find((c) => c.channelId === CH_VOICE_A)?.totalSeconds, 25 * 60);
        assert.equal(all.byChannel.find((c) => c.channelId === CH_VOICE_B)?.totalSeconds, 45 * 60);

        // Filtering only Voice A must still stop Voice A session at 03:25 when user switched to Voice B!
        const onlyA = pairVoiceSessions(events, { from, to, now: to, channelIds: [CH_VOICE_A] }, 'hour');
        assert.equal(onlyA.totals.totalSeconds, 25 * 60);
        assert.equal(onlyA.totals.sessions, 1);
    });

    it('handles lookback joins before range start and still-connected users at cutoff', () => {
        const from = Date.parse('2026-11-14T00:00:00.000Z');
        const now = Date.parse('2026-11-14T02:00:00.000Z');
        const to = Date.parse('2026-11-14T04:00:00.000Z'); // future upper bound -> cutoff should clamp to `now`

        const events = [
            {
                id: 10,
                eventKey: 'voiceJoin',
                userId: USER_A,
                userName: 'Alice',
                channelId: CH_VOICE_A,
                channelName: 'ห้องเสียง A',
                createdAt: new Date('2026-11-13T23:30:00.000Z'), // 30m before `from`
            },
            {
                id: 11,
                eventKey: 'voiceLeave',
                userId: USER_A,
                userName: 'Alice',
                channelId: CH_VOICE_A,
                channelName: 'ห้องเสียง A',
                createdAt: new Date('2026-11-14T01:00:00.000Z'),
            },
            {
                id: 12,
                eventKey: 'voiceJoin',
                userId: USER_B,
                userName: 'บอมบ์',
                channelId: CH_VOICE_B,
                channelName: 'ห้องเสียง B',
                createdAt: new Date('2026-11-14T01:15:00.000Z'),
            },
        ];

        const result = pairVoiceSessions(
            events,
            {
                from,
                to,
                now,
                activeVoiceStates: [{ userId: USER_B, userName: 'บอมบ์', channelId: CH_VOICE_B, channelName: 'ห้องเสียง B' }],
            },
            'hour',
        );

        assert.equal(result.cutoffMs, now);
        assert.equal(result.totals.activeAtCutoffCount, 1);

        const alice = result.byUser.find((u) => u.userId === USER_A);
        const bob = result.byUser.find((u) => u.userId === USER_B);
        assert.equal(alice?.totalSeconds, 60 * 60); // clipped [00:00, 01:00]
        assert.equal(bob?.totalSeconds, 45 * 60); // [01:15, 02:00] cutoff
        assert.equal(bob?.ongoingAtCutoff, true);
    });

    it('distributes sessions crossing midnight Asia/Bangkok accurately into daily buckets', () => {
        // 23:30 Asia/Bangkok = 16:30Z, 01:30 Asia/Bangkok next day = 18:30Z
        const from = Date.parse('2026-11-13T16:00:00.000Z'); // 23:00 BKK Nov 13
        const to = Date.parse('2026-11-13T20:00:00.000Z'); // 03:00 BKK Nov 14

        const result = pairVoiceSessions(
            [
                {
                    id: 1,
                    eventKey: 'voiceJoin',
                    userId: USER_A,
                    channelId: CH_VOICE_A,
                    createdAt: Date.parse('2026-11-13T16:30:00.000Z'), // 23:30 BKK Nov 13
                },
                {
                    id: 2,
                    eventKey: 'voiceLeave',
                    userId: USER_A,
                    channelId: CH_VOICE_A,
                    createdAt: Date.parse('2026-11-13T18:30:00.000Z'), // 01:30 BKK Nov 14
                },
            ],
            { from, to, now: to },
            'day',
        );

        const day1Key = bangkokBucketKey(Date.parse('2026-11-13T16:30:00.000Z'), 'day');
        const day2Key = bangkokBucketKey(Date.parse('2026-11-13T18:00:00.000Z'), 'day');
        assert.equal(day1Key, '2026-11-13 00:00');
        assert.equal(day2Key, '2026-11-14 00:00');
        assert.equal(result.bucketMs.get(day1Key), 30 * 60_000);
        assert.equal(result.bucketMs.get(day2Key), 90 * 60_000);

        const buckets = buildBangkokBuckets(from, to, 'day');
        assert.deepEqual(buckets, ['2026-11-13 00:00', '2026-11-14 00:00']);
    });
});

function buildSampleSummary(extraRows = 0) {
    const channelBreakdown = [
        {
            channelId: CH_VOICE_A,
            channelName: 'ไหลลื่นคลื่นศาลายา',
            kind: 'voice',
            messages: 0,
            voiceSeconds: 511_320,
            voiceMinutes: 8522,
            voiceJoins: 42,
            voiceLeaves: 40,
            prEvents: 0,
            grafanaAlerts: 0,
            jiraCards: 0,
            otherEvents: 0,
            totalActivity: 82,
        },
        {
            channelId: CH_TEXT,
            channelName: 'peagasus',
            kind: 'text',
            messages: 1284,
            voiceSeconds: 0,
            voiceMinutes: 0,
            voiceJoins: 0,
            voiceLeaves: 0,
            prEvents: 0,
            grafanaAlerts: 0,
            jiraCards: 0,
            otherEvents: 4,
            totalActivity: 1288,
        },
        {
            channelId: CH_DEVOPS,
            channelName: 'github-pr-devops',
            kind: 'devops',
            messages: 19,
            voiceSeconds: 0,
            voiceMinutes: 0,
            voiceJoins: 0,
            voiceLeaves: 0,
            prEvents: 38,
            grafanaAlerts: 5,
            jiraCards: 7,
            otherEvents: 2,
            totalActivity: 71,
        },
    ];

    const detailedLogs = Array.from({ length: 8 + extraRows }, (_, idx) => ({
        id: `log-${idx}`,
        createdAt: new Date(Date.parse('2026-11-14T04:00:00.000Z') - idx * 600_000).toISOString(),
        source: idx % 3 === 0 ? 'pr' : idx % 3 === 1 ? 'grafana' : 'activity',
        eventKey: idx % 3 === 0 ? 'pr_merged' : idx % 3 === 1 ? 'grafana_resolved' : 'voiceJoin',
        eventLabel: idx % 3 === 0 ? 'Merge PR' : idx % 3 === 1 ? 'Grafana ปกติแล้ว' : 'เข้าห้องเสียง',
        userId: USER_A,
        userName: 'ปู่ย่าก้ำกึ่งน้ำใส',
        isBot: false,
        channelId: idx % 3 === 0 ? CH_DEVOPS : CH_VOICE_A,
        channelName: idx % 3 === 0 ? 'github-pr-devops' : 'ไหลลื่นคลื่นศาลายา',
        summary: `ทดสอบสระภาษาไทย น้ำ ก้ำกึ่ง ปู่ย่า รายการที่ ${idx + 1}`,
    }));

    return {
        guild: { id: GUILD_ID, name: 'NotStackOverflow', iconUrl: null },
        range: {
            from: '2026-11-07T00:00:00.000Z',
            to: '2026-11-14T00:00:00.000Z',
            cutoff: '2026-11-14T00:00:00.000Z',
            interval: 'day',
            timeZone: 'Asia/Bangkok',
        },
        filters: {
            channelIds: [],
            selectedChannels: [],
            modules: ['voice', 'messages', 'server', 'githubPr', 'devops'],
            userId: null,
            userQuery: null,
            includeBots: false,
        },
        availableChannels: [],
        kpis: {
            voice: {
                totalSeconds: 511_320,
                totalMinutes: 8522,
                joins: 42,
                leaves: 40,
                switches: 9,
                sessions: 42,
                avgSessionMinutes: 203,
                activeAtCutoffCount: 2,
            },
            messages: {
                totalSent: 1303,
                deleted: 12,
                edited: 18,
                busiestChannel: { channelId: CH_TEXT, channelName: 'peagasus', count: 1284 },
            },
            server: {
                memberJoin: 6,
                memberLeave: 1,
                netMembers: 5,
                commandsUsed: 94,
            },
            githubPr: {
                totalNotifications: 38,
                openedOrUpdated: 18,
                merged: 16,
                closed: 4,
                mergeRatePercent: 42,
                uniquePrCount: 20,
            },
            devops: {
                grafanaSent: 5,
                grafanaFiring: 2,
                grafanaResolved: 3,
                jiraCreated: 4,
                jiraIssueCreated: 3,
                jiraClosed: 2,
            },
            activeUsers: 19,
            totalEvents: 1518,
        },
        timeline: [
            {
                bucket: '2026-11-07 00:00',
                label: '07/11',
                messages: 120,
                voiceJoins: 4,
                voiceLeaves: 4,
                voiceMinutes: 420,
                prSent: 2,
                prMerged: 1,
                prClosed: 0,
                grafanaAlerts: 1,
                jiraCards: 1,
                memberJoin: 1,
                memberLeave: 0,
            },
            {
                bucket: '2026-11-08 00:00',
                label: '08/11',
                messages: 210,
                voiceJoins: 7,
                voiceLeaves: 6,
                voiceMinutes: 980,
                prSent: 4,
                prMerged: 3,
                prClosed: 1,
                grafanaAlerts: 0,
                jiraCards: 2,
                memberJoin: 2,
                memberLeave: 0,
            },
            {
                bucket: '2026-11-09 00:00',
                label: '09/11',
                messages: 305,
                voiceJoins: 9,
                voiceLeaves: 9,
                voiceMinutes: 1450,
                prSent: 5,
                prMerged: 4,
                prClosed: 1,
                grafanaAlerts: 2,
                jiraCards: 1,
                memberJoin: 0,
                memberLeave: 1,
            },
        ],
        voiceChannels: [
            {
                channelId: CH_VOICE_A,
                channelName: 'ไหลลื่นคลื่นศาลายา',
                totalSeconds: 511_320,
                totalMinutes: 8522,
                joins: 42,
                leaves: 40,
                sessions: 42,
                avgSessionMinutes: 203,
                uniqueUsers: 14,
                activeAtCutoffCount: 2,
            },
        ],
        prBreakdown: {
            byRepo: [
                {
                    repoFullName: 'notstack/bot-v4',
                    channelId: CH_DEVOPS,
                    channelName: 'github-pr-devops',
                    sent: 18,
                    merged: 16,
                    closed: 4,
                    total: 38,
                },
            ],
            byChannel: [
                {
                    channelId: CH_DEVOPS,
                    channelName: 'github-pr-devops',
                    sent: 18,
                    merged: 16,
                    closed: 4,
                    total: 38,
                },
            ],
        },
        channelBreakdown,
        topContributors: [
            {
                userId: USER_A,
                userName: 'ปู่ย่าก้ำกึ่งน้ำใส',
                isBot: false,
                voiceSeconds: 280_000,
                voiceMinutes: 4667,
                voiceSessions: 19,
                voiceJoins: 19,
                messages: 642,
                prActivity: 12,
                jiraTickets: 3,
                commandsUsed: 41,
                totalScore: 5900,
                lastSeen: '2026-11-14T04:00:00.000Z',
            },
        ],
        detailedLogs,
        detailedLogsTruncated: false,
        generatedAt: '2026-11-14T04:30:00.000Z',
    };
}

describe('renderCustomSummaryPdf (Chromium formal Thai business report)', () => {
    after(async () => {
        await closePdfBrowser();
    });

    it('renders formal A4 business report PDF with valid embedded Thai fonts and unmasked IDs by default', async () => {
        const sample = buildSampleSummary(0);
        const buf = await renderCustomSummaryPdf(sample, {
            title: 'รายงานสรุปกิจกรรมเซิร์ฟเวอร์ NotStackOverflow น้ำไหลลื่นคลื่นศาลายา',
            theme: 'dark',
            detailMode: 'executive',
            adminName: 'Admin ทดสอบ',
        });

        assert.ok(Buffer.isBuffer(buf));
        assert.ok(buf.length > 20_000, `expected embedded font PDF size > 20KB, got ${buf.length}`);
        const raw = buf.toString('latin1');
        assert.match(raw.slice(0, 12), /^%PDF-1\.\d/);
        assert.match(raw, /\/ToUnicode/);
    });

    it('renders multi-page detailed report, strips emojis/markdown links, renames PR label, supports maskIds, and preserves Thai shaping in pdftotext', async () => {
        const execBuf = await renderCustomSummaryPdf(buildSampleSummary(0), {
            title: 'รายงานสรุปกิจกรรมเซิร์ฟเวอร์ NotStackOverflow',
            theme: 'light',
            detailMode: 'executive',
            adminName: 'Admin',
        });

        const sample = buildSampleSummary(55);
        sample.channelBreakdown = [
            {
                ...sample.channelBreakdown[0],
                channelName: '🟢💬พูดคุย-ทั่วไป',
            },
            ...sample.channelBreakdown.slice(1),
        ];
        sample.detailedLogs = [
            {
                id: 'log-pr-open',
                createdAt: '2026-11-14T04:10:00.000Z',
                source: 'pr',
                eventKey: 'pr_opened',
                eventLabel: 'PR แจ้งเตือน',
                userId: USER_A,
                userName: 'ปู่ย่าก้ำกึ่งน้ำใส',
                isBot: false,
                channelId: CH_DEVOPS,
                channelName: '🚀github-pr-devops',
                summary: 'เปิด [PR #42 ปรับปรุงระบบอื่นๆ และข้อความ](https://github.com/notstack/bot-v4/pull/42) ใน repo',
            },
            ...sample.detailedLogs,
        ];

        const detailedUnmasked = await renderCustomSummaryPdf(sample, {
            title: 'รายงานสรุปกิจกรรมเซิร์ฟเวอร์ NotStackOverflow',
            theme: 'light',
            detailMode: 'detailed',
            adminName: 'Admin ทดสอบ',
        });

        const detailedMasked = await renderCustomSummaryPdf(sample, {
            title: 'รายงานสรุปกิจกรรมเซิร์ฟเวอร์ NotStackOverflow',
            theme: 'light',
            detailMode: 'detailed',
            adminName: 'Admin ทดสอบ',
            maskIds: true,
        });

        const raw = detailedUnmasked.toString('latin1');
        assert.match(raw.slice(0, 12), /^%PDF-1\.\d/);
        assert.ok(detailedUnmasked.length > execBuf.length, 'detailed multi-page PDF should contain additional pages/content');
        const pageCount = (raw.match(/\/Type\s*\/Page\b/g) || []).length;
        assert.ok(pageCount >= 2, `expected multi-page PDF (>= 2 pages), got ${pageCount}`);

        // ทดสอบการดึงข้อความภาษาไทยจริงด้วย pdftotext (หากติดตั้งอยู่ในระบบ)
        let pdftotextBin = 'pdftotext';
        if (process.platform === 'win32' && fs.existsSync('C:/Program Files/Git/mingw64/bin/pdftotext.exe')) {
            pdftotextBin = 'C:/Program Files/Git/mingw64/bin/pdftotext.exe';
        }
        try {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notstack-pdf-test-'));
            const unmaskedPath = path.join(tmpDir, 'unmasked.pdf');
            const maskedPath = path.join(tmpDir, 'masked.pdf');
            fs.writeFileSync(unmaskedPath, detailedUnmasked);
            fs.writeFileSync(maskedPath, detailedMasked);

            const extracted = execFileSync(pdftotextBin, ['-enc', 'UTF-8', '-layout', unmaskedPath, '-'], {
                encoding: 'utf8',
            });
            const extractedMasked = execFileSync(pdftotextBin, ['-enc', 'UTF-8', '-layout', maskedPath, '-'], {
                encoding: 'utf8',
            });

            fs.rmSync(tmpDir, { recursive: true, force: true });

            for (const word of ['ข้อความ', 'เปิด', 'ปิด', 'อื่นๆ', 'ที่เลือก']) {
                assert.ok(extracted.includes(word), `expected clean Thai word "${word}" in extracted PDF text`);
            }
            assert.ok(!extracted.includes('PR แจ้งเตือน'), 'expected "PR แจ้งเตือน" to be renamed to "เปิด PR"');
            assert.ok(extracted.includes('เปิด PR'), 'expected "เปิด PR" in extracted PDF text');
            assert.ok(extracted.includes('PR #42 ปรับปรุงระบบอื่นๆ และข้อความ'), 'expected markdown link label kept as plain text');
            assert.doesNotMatch(extracted, /github\.com\/notstack\/bot-v4\/pull\/42/, 'expected markdown link URL dropped');
            assert.ok(extracted.includes('#พูดคุย-ทั่วไป'), 'expected channel emoji stripped in PDF');
            assert.ok(!extracted.includes('🟢'), 'expected emoji stripped from channel name');

            assert.ok(extracted.includes(GUILD_ID), 'expected Server ID visible when maskIds is false');
            assert.ok(!extractedMasked.includes(GUILD_ID), 'expected Server ID hidden when maskIds is true');
            assert.ok(!extractedMasked.includes(USER_A), 'expected User ID hidden when maskIds is true');
        } catch (err) {
            if (err && err.code === 'ENOENT') {
                return; // ข้ามเฉพาะกรณีเครื่องไม่มีไบนารี pdftotext
            }
            throw err;
        }
    });

    it('findBrowserExecutable checks env vars, PATH binaries, and Puppeteer/Playwright cache directories', () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'notstack-browser-find-'));
        try {
            const makeExec = (relPath) => {
                const fullPath = path.join(tmpRoot, relPath);
                fs.mkdirSync(path.dirname(fullPath), { recursive: true });
                fs.writeFileSync(fullPath, 'stub-binary', 'utf8');
                if (process.platform !== 'win32') {
                    fs.chmodSync(fullPath, 0o755);
                }
                return fullPath;
            };

            const isWin = process.platform === 'win32';
            const pathBinName = isWin ? 'chrome.exe' : 'google-chrome-stable';
            const cacheBinName = isWin ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';

            const envBrowser = makeExec(`custom/${pathBinName}`);
            const pathDir = path.join(tmpRoot, 'bin');
            const pathBrowser = makeExec(`bin/${pathBinName}`);
            const oldCached = makeExec(`cache/chrome-headless-shell/linux-140.0.0.0/chrome-headless-shell-linux64/${cacheBinName}`);
            const newCached = makeExec(`cache/chrome-headless-shell/linux-157.0.8103.50/chrome-headless-shell-linux64/${cacheBinName}`);
            assert.ok(fs.existsSync(oldCached));

            // 1. คืนค่าจาก env พร้อมตัดเครื่องหมายคำพูดรอบ path
            assert.equal(
                findBrowserExecutable({
                    includeSystemPaths: false,
                    homeDir: '',
                    env: { PUPPETEER_EXECUTABLE_PATH: `"${envBrowser}"` },
                }),
                envBrowser,
            );

            // 2. ข้าม env ที่ไม่มีไฟล์จริงแล้วตกหล่นไปค้นหาจาก PATH
            assert.equal(
                findBrowserExecutable({
                    includeSystemPaths: false,
                    homeDir: '',
                    env: {
                        PUPPETEER_EXECUTABLE_PATH: path.join(tmpRoot, 'missing/chrome'),
                        PATH: pathDir,
                    },
                }),
                pathBrowser,
            );

            // 3. ค้นหาใน PUPPETEER_CACHE_DIR โดยเลือกเวอร์ชันใหม่ล่าสุดก่อน
            assert.equal(
                findBrowserExecutable({
                    includeSystemPaths: false,
                    homeDir: '',
                    env: {
                        PUPPETEER_CACHE_DIR: path.join(tmpRoot, 'cache'),
                    },
                }),
                newCached,
            );

            // 4. คืน null เมื่อไม่พบในทุกแหล่ง
            assert.equal(
                findBrowserExecutable({
                    includeSystemPaths: false,
                    homeDir: path.join(tmpRoot, 'empty-home'),
                    env: {},
                }),
                null,
            );
        } finally {
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });
});

function collectSqlMeta(strings, values) {
    const fragments = [];
    const params = [];
    const visit = (node) => {
        if (node === null || node === undefined) return;
        if (typeof node === 'object' && Array.isArray(node.strings) && Array.isArray(node.values)) {
            node.strings.forEach((s, idx) => {
                fragments.push(s);
                if (idx < node.values.length) visit(node.values[idx]);
            });
            return;
        }
        params.push(node);
    };
    strings.forEach((s, idx) => {
        fragments.push(s);
        if (idx < values.length) visit(values[idx]);
    });
    return { sql: fragments.join(' '), params };
}

function createSummaryServiceMock(installedPlugins) {
    const tracker = {
        botConfigKeys: [],
        prMessagesQueried: false,
        jiraSettingQueried: false,
        jiraTicketsQueried: false,
        prNotificationsQueried: false,
        grafanaNotificationsQueried: false,
        activitySeriesKeys: [],
    };

    const channelsMap = new Map([
        [CH_TEXT, { id: CH_TEXT, name: 'peagasus', type: ChannelType.GuildText, parent: { name: 'General' }, rawPosition: 1 }],
        [CH_DEVOPS, { id: CH_DEVOPS, name: 'github-pr-devops', type: ChannelType.GuildText, parent: { name: 'Eng' }, rawPosition: 2 }],
        [CH_VOICE_A, { id: CH_VOICE_A, name: 'voice-room', type: ChannelType.GuildVoice, parent: { name: 'Voice' }, rawPosition: 3 }],
    ]);

    const prisma = {
        guild: { findUnique: async () => null },
        activityEvent: { findFirst: async () => null },
        prMessage: {
            findMany: async () => {
                tracker.prMessagesQueried = true;
                return [];
            },
        },
        jiraSetting: {
            findUnique: async () => {
                tracker.jiraSettingQueried = true;
                return { panelChannelId: CH_DEVOPS, logChannelId: CH_DEVOPS };
            },
        },
        jiraTicket: {
            findMany: async () => {
                tracker.jiraTicketsQueried = true;
                return [
                    {
                        id: 1,
                        userId: USER_A,
                        userName: 'Alice',
                        channelId: CH_DEVOPS,
                        issueKey: 'PROJ-10',
                        issueType: 'Bug',
                        title: 'Fix bug',
                        createdAt: new Date('2026-11-10T04:00:00.000Z'),
                        closedAt: null,
                    },
                ];
            },
        },
        $queryRaw: async (strings, ...values) => {
            const { sql, params } = collectSqlMeta(strings, values);
            if (sql.includes('bool_or(event_key IN') && sql.includes('LIMIT 250')) {
                return [];
            }
            if (sql.includes('ORDER BY created_at ASC')) {
                return [];
            }
            if (sql.includes('SELECT to_char(')) {
                const keysArr = params.find((p) => Array.isArray(p)) ?? [];
                tracker.activitySeriesKeys = [...keysArr];
                const rows = [];
                if (keysArr.includes('messageSent')) rows.push({ bucket: '2026-11-10 00:00', event_key: 'messageSent', total: 15 });
                if (keysArr.includes('memberJoin')) rows.push({ bucket: '2026-11-10 00:00', event_key: 'memberJoin', total: 4 });
                if (keysArr.includes('memberLeave')) rows.push({ bucket: '2026-11-10 00:00', event_key: 'memberLeave', total: 1 });
                if (keysArr.includes('commandUsed')) rows.push({ bucket: '2026-11-10 00:00', event_key: 'commandUsed', total: 7 });
                return rows;
            }
            if (sql.includes("COUNT(*) FILTER (WHERE event_key = 'messageSent')::int AS messages") && sql.includes('GROUP BY channel_id')) {
                return [{ channel_id: CH_TEXT, channel_name: 'peagasus', messages: 15, deleted: 0, edited: 0, other_events: 2 }];
            }
            if (sql.includes('GROUP BY user_id')) {
                return [
                    {
                        user_id: USER_A,
                        user_name: 'Alice',
                        is_bot: false,
                        messages: 15,
                        commands_used: 7,
                        total_events: 22,
                        last_seen: new Date('2026-11-10T05:00:00.000Z'),
                    },
                ];
            }
            if (sql.includes('FROM pr_notifications pn')) {
                tracker.prNotificationsQueried = true;
                return [
                    {
                        message_id: 'm1',
                        kind: 'merged',
                        created_at: new Date('2026-11-10T03:00:00.000Z'),
                        repo_full_name: 'org/repo',
                        pr_number: 1,
                        channel_id: CH_DEVOPS,
                        pr_author: 'Alice',
                        pr_title: 'Test PR',
                    },
                ];
            }
            if (sql.includes('FROM pr_notifications') && sql.includes('grafana_sent')) {
                tracker.grafanaNotificationsQueried = true;
                return [
                    { message_id: 'g1', kind: 'grafana_sent', created_at: new Date('2026-11-10T03:00:00.000Z') },
                    { message_id: 'g1', kind: 'grafana_firing', created_at: new Date('2026-11-10T03:00:00.000Z') },
                ];
            }
            return [];
        },
    };

    const discord = {
        guild: () => ({
            id: GUILD_ID,
            name: 'Mock Guild',
            iconURL: () => null,
            channels: { cache: channelsMap },
            voiceStates: { cache: new Map() },
            members: { cache: new Map() },
        }),
    };

    const botConfig = {
        get: async (_guildId, key) => {
            tracker.botConfigKeys.push(key);
            if (key === 'GRAFANA_CHANNEL_ID') return CH_DEVOPS;
            return null;
        },
    };

    const plugins = {
        getInstalledIds: async () => installedPlugins,
    };

    return { service: new CustomSummaryService(prisma, discord, botConfig, plugins), tracker };
}

describe('CustomSummaryService plugin separation', () => {
    const baseReq = customSummaryRequestSchema.parse({
        from: '2026-11-09T00:00:00.000Z',
        to: '2026-11-11T00:00:00.000Z',
        modules: ['voice', 'messages', 'server', 'githubPr', 'devops'],
    });

    it('0 plugins installed: strips plugin modules, skips plugin queries, keeps #github-pr-devops in text group, and returns Core server KPIs', async () => {
        const { service, tracker } = createSummaryServiceMock([]);
        const summary = await service.buildSummary(GUILD_ID, baseReq);

        assert.deepEqual(summary.filters.modules, ['voice', 'messages', 'server']);
        assert.equal(tracker.prMessagesQueried, false);
        assert.equal(tracker.prNotificationsQueried, false);
        assert.equal(tracker.grafanaNotificationsQueried, false);
        assert.equal(tracker.jiraSettingQueried, false);
        assert.equal(tracker.jiraTicketsQueried, false);
        assert.equal(tracker.botConfigKeys.length, 0);
        assert.ok(tracker.activitySeriesKeys.includes('memberJoin'));
        assert.ok(tracker.activitySeriesKeys.includes('commandUsed'));

        const devopsNamedCh = summary.availableChannels.find((c) => c.id === CH_DEVOPS);
        assert.equal(devopsNamedCh?.group, 'text');
        assert.equal(devopsNamedCh?.isDevops, false);

        assert.equal(summary.kpis.server.memberJoin, 4);
        assert.equal(summary.kpis.server.memberLeave, 1);
        assert.equal(summary.kpis.server.netMembers, 3);
        assert.equal(summary.kpis.server.commandsUsed, 7);
        assert.equal(summary.kpis.githubPr.totalNotifications, 0);
        assert.equal(summary.kpis.devops.grafanaSent, 0);
        assert.equal(summary.kpis.devops.jiraCreated, 0);
    });

    it('partial plugins (grafana-alert only): enables devops for Grafana, skips PR and Jira', async () => {
        const { service, tracker } = createSummaryServiceMock(['grafana-alert']);
        const summary = await service.buildSummary(GUILD_ID, baseReq);

        assert.deepEqual(summary.filters.modules, ['voice', 'messages', 'server', 'devops']);
        assert.equal(tracker.grafanaNotificationsQueried, true);
        assert.equal(tracker.prNotificationsQueried, false);
        assert.equal(tracker.jiraTicketsQueried, false);
        assert.equal(summary.kpis.devops.grafanaSent, 1);
        assert.equal(summary.kpis.devops.grafanaFiring, 1);
        assert.equal(summary.kpis.devops.jiraCreated, 0);
    });

    it('all plugins installed: runs all Core and Plugin queries', async () => {
        const { service, tracker } = createSummaryServiceMock(['github-pr', 'grafana-alert', 'jira-card']);
        const summary = await service.buildSummary(GUILD_ID, baseReq);

        assert.deepEqual(summary.filters.modules, ['voice', 'messages', 'server', 'githubPr', 'devops']);
        assert.equal(tracker.prNotificationsQueried, true);
        assert.equal(tracker.grafanaNotificationsQueried, true);
        assert.equal(tracker.jiraTicketsQueried, true);
        assert.equal(summary.kpis.githubPr.merged, 1);
        assert.equal(summary.kpis.devops.grafanaSent, 1);
        assert.equal(summary.kpis.devops.jiraCreated, 1);
        assert.equal(summary.kpis.server.commandsUsed, 7);
    });
});

describe('buildReportHtml plugin visibility', () => {
    const renderOpts = {
        title: 'รายงานทดสอบ',
        theme: 'light',
        detailMode: 'executive',
        adminName: 'Admin',
        printedAt: new Date('2026-11-14T04:30:00.000Z'),
    };

    it('hides all plugin sections, series and columns when 0 plugins are installed', () => {
        const sample = buildSampleSummary(0);
        sample.installedPlugins = [];
        sample.channelBreakdown = sample.channelBreakdown.filter((ch) => ch.id !== CH_DEVOPS && ch.channelId !== CH_DEVOPS).map((ch) => ({ ...ch }));

        const html = buildReportHtml(sample, renderOpts, renderOpts.printedAt);
        assert.match(html, /สมาชิกและระบบ/);
        assert.match(html, /สมาชิกเข้า-ออก และการใช้คำสั่งบอท/);
        assert.match(html, /เหตุการณ์อื่นๆ/);
        assert.doesNotMatch(html, /GitHub PR/);
        assert.doesNotMatch(html, /Merge rate/);
        assert.doesNotMatch(html, /Grafana/);
        assert.doesNotMatch(html, /Jira/);
        assert.doesNotMatch(html, /DevOps/);
        assert.doesNotMatch(html, /github:&lt;username&gt;/);
    });

    it('shows only Grafana Alert under DevOps when only grafana-alert is installed', () => {
        const sample = buildSampleSummary(0);
        sample.installedPlugins = ['grafana-alert'];

        const html = buildReportHtml(sample, renderOpts, renderOpts.printedAt);
        assert.match(html, /DevOps \(Grafana Alert\)/);
        assert.match(html, /การแจ้งเตือน Grafana Alert/);
        assert.doesNotMatch(html, /กิจกรรม GitHub Pull Request/);
        assert.doesNotMatch(html, /Merge rate/);
        assert.doesNotMatch(html, /ความเคลื่อนไหว Jira Cards/);
    });

    it('shows all plugin sections when github-pr, grafana-alert, and jira-card are installed', () => {
        const sample = buildSampleSummary(0);
        sample.installedPlugins = ['github-pr', 'grafana-alert', 'jira-card'];

        const html = buildReportHtml(sample, renderOpts, renderOpts.printedAt);
        assert.match(html, /GitHub PR/);
        assert.match(html, /DevOps \(Grafana Alert &amp; Jira Card\)/);
        assert.match(html, /การแจ้งเตือน Grafana Alert/);
        assert.match(html, /ความเคลื่อนไหว Jira Cards/);
        assert.match(html, /สมาชิกและระบบ/);
    });
});

describe('pdf-browser.manager and custom-summary.aggregator helpers', () => {
    const { withPdfSlot, setPdfBrowserIdleTimeoutMs } = backendRequire('./custom-summary/pdf-browser.manager.js');
    const { CustomSummaryPdfService } = backendRequire('./custom-summary/custom-summary-pdf.service.js');
    const { safeJsonRecord, classifySummaryChannel, aggregatePrRows, aggregateGrafanaRows, aggregateJiraTickets } = backendRequire(
        './custom-summary/custom-summary.aggregator.js',
    );

    it('enforces PDF concurrency slots, queue bounds, idle timeout setter, and service lifecycle', async () => {
        setPdfBrowserIdleTimeoutMs(300_000);
        setPdfBrowserIdleTimeoutMs(-1);

        let release1;
        let release2;
        const p1 = withPdfSlot(
            () =>
                new Promise((r) => {
                    release1 = () => r('one');
                }),
        );
        const p2 = withPdfSlot(
            () =>
                new Promise((r) => {
                    release2 = () => r('two');
                }),
        );
        const queued = Array.from({ length: 8 }, (_, idx) => withPdfSlot(async () => `q-${idx}`));
        await assert.rejects(() => withPdfSlot(async () => 'overflow'), /จำนวนมาก/);

        release1();
        release2();
        const results = await Promise.all([p1, p2, ...queued]);
        assert.equal(results[0], 'one');
        assert.equal(results[1], 'two');
        assert.equal(results.length, 10);

        const svc = new CustomSummaryPdfService();
        await svc.onModuleDestroy();
    });

    it('handles safeJsonRecord edge cases, channel classification, and PR/Grafana/Jira aggregations', () => {
        assert.deepEqual(safeJsonRecord(null), {});
        assert.deepEqual(safeJsonRecord('not-json'), {});
        assert.deepEqual(safeJsonRecord('["arr"]'), {});
        assert.deepEqual(safeJsonRecord('{"org":"123","empty":"","num":4}'), { org: '123' });

        const cfg = {
            anyDevopsPluginInstalled: true,
            prDefaultChannelId: CH_DEVOPS,
            prChannelIds: new Set([CH_DEVOPS]),
            grafanaDefaultChannelId: CH_DEVOPS,
            grafanaChannelIds: new Set([CH_DEVOPS]),
            jiraChannelIds: new Set([CH_DEVOPS]),
            jiraLogChannelId: CH_DEVOPS,
            jiraPanelChannelId: CH_DEVOPS,
        };
        assert.equal(classifySummaryChannel(CH_VOICE_A, 'pr-voice', true, cfg).group, 'voice');
        assert.equal(classifySummaryChannel(CH_DEVOPS, 'alerts', false, cfg).group, 'devops');
        assert.equal(classifySummaryChannel(CH_TEXT, 'general', false, cfg).group, 'text');

        const channelMeta = new Map([[CH_DEVOPS, { id: CH_DEVOPS, name: 'devops' }]]);
        const from = new Date('2026-11-01T00:00:00.000Z');
        const cutoff = new Date('2026-11-30T00:00:00.000Z');

        const prAgg = aggregatePrRows(
            [
                {
                    message_id: 'm1',
                    kind: 'sent',
                    created_at: from,
                    repo_full_name: 'a/b',
                    pr_number: 1,
                    channel_id: CH_DEVOPS,
                    pr_author: 'alice',
                    pr_title: 'T1',
                },
                {
                    message_id: 'm2',
                    kind: 'merged',
                    created_at: from,
                    repo_full_name: 'a/b',
                    pr_number: 1,
                    channel_id: CH_DEVOPS,
                    pr_author: 'alice',
                    pr_title: 'T1',
                },
                {
                    message_id: 'm3',
                    kind: 'closed',
                    created_at: from,
                    repo_full_name: 'a/b',
                    pr_number: null,
                    channel_id: null,
                    pr_author: 'dependabot[bot]',
                    pr_title: 'Bot',
                },
                {
                    message_id: 'm4',
                    kind: 'closed',
                    created_at: from,
                    repo_full_name: 'a/b',
                    pr_number: 2,
                    channel_id: CH_DEVOPS,
                    pr_author: 'alice',
                    pr_title: 'T2',
                },
            ],
            cfg,
            channelMeta,
            new Set([CH_DEVOPS]),
            { includeBots: false, userId: null, userQuery: 'ali' },
            null,
        );
        assert.equal(prAgg.prSent, 1);
        assert.equal(prAgg.prMerged, 1);
        assert.equal(prAgg.prClosed, 1);
        assert.equal(prAgg.mergeRatePercent, 50);

        const grafAgg = aggregateGrafanaRows(
            [
                { message_id: 'g1', kind: 'grafana_sent', created_at: from },
                { message_id: 'g2', kind: 'grafana_firing', created_at: from },
                { message_id: 'g3', kind: 'grafana_resolved', created_at: from },
            ],
            cfg,
            channelMeta,
            null,
            { userId: null, userQuery: null },
        );
        assert.deepEqual([grafAgg.grafanaSent, grafAgg.grafanaFiring, grafAgg.grafanaResolved], [1, 1, 1]);

        const jiraAgg = aggregateJiraTickets(
            [
                {
                    id: 1,
                    userId: USER_A,
                    userName: 'Alice',
                    channelId: CH_DEVOPS,
                    issueKey: 'P-1',
                    issueType: 'Bug',
                    title: 'B',
                    createdAt: from,
                    closedAt: cutoff,
                },
                { id: 2, userId: USER_B, userName: 'Bob', channelId: CH_TEXT, issueKey: null, issueType: 'Task', title: 'T', createdAt: from, closedAt: null },
            ],
            cfg,
            new Set([CH_DEVOPS]),
            from,
            cutoff,
        );
        assert.equal(jiraAgg.jiraCreated, 2);
        assert.equal(jiraAgg.jiraIssueCreated, 1);
        assert.equal(jiraAgg.jiraClosed, 1);
    });
});

describe('Custom Summary CSV export & Discord delivery', () => {
    const { buildCustomSummaryCsv, customSummarySendDiscordSchema } = require('../packages/shared/dist');
    const { CustomSummaryController } = require('../apps/backend/dist/custom-summary/custom-summary.controller');
    const { CustomSummaryService } = require('../apps/backend/dist/custom-summary/custom-summary.service');

    it('buildCustomSummaryCsv outputs UTF-8 BOM, escapes formula injection, and masks IDs when requested', () => {
        const sample = buildSampleSummary(1);
        sample.topContributors[0].userName = '=CMD()';
        sample.installedPlugins = ['github-pr'];

        const unmasked = buildCustomSummaryCsv(sample, { title: 'Weekly Report', adminName: 'Admin', maskIds: false });
        assert.ok(unmasked.startsWith('\uFEFF'));
        assert.match(unmasked, /'=CMD\(\)/);
        assert.ok(unmasked.includes(sample.guild.id));
        assert.ok(unmasked.includes(sample.topContributors[0].userId));

        const masked = buildCustomSummaryCsv(sample, { title: 'Weekly Report', adminName: 'Admin', maskIds: true, includeDetailedLogs: false });
        assert.ok(masked.includes('[HIDDEN]'));
        assert.equal(masked.includes(sample.guild.id), false);
        assert.equal(masked.includes('=== บันทึกรายบรรทัด (Detailed Logs) ==='), false);

        // ตัวเลขติดลบต้องเป็นตัวเลข ไม่โดนเติม ' แต่ข้อความที่ขึ้นต้นด้วย - ยังโดน
        sample.kpis.server.netMembers = -3;
        sample.topContributors[0].userName = '-cmd';
        const negative = buildCustomSummaryCsv(sample, {});
        assert.match(negative, /,-3(\r|$)/m);
        assert.equal(negative.includes("'-3"), false);
        assert.match(negative, /'-cmd/);
    });

    it('CustomSummaryService.deliverReportToDiscord sends embed/PDF safely with allowedMentions disabled and rejects invalid channels', async () => {
        const sentPayloads = [];
        const discord = {
            requireReady() {},
            fetchGuildChannel: async (_gid, cid) =>
                cid === '12345678901234567'
                    ? {
                          id: cid,
                          name: 'reports',
                          isTextBased: () => true,
                          isVoiceBased: () => false,
                          isSendable: () => true,
                          send: async (payload) => {
                              sentPayloads.push(payload);
                              return { id: 'msg-999' };
                          },
                      }
                    : null,
        };
        const service = new CustomSummaryService({}, discord, {});
        const sample = buildSampleSummary(0);

        await assert.rejects(
            service.deliverReportToDiscord('g1', sample, {
                targetChannelId: '99999999999999999',
                title: 'Test',
                adminName: 'Admin',
                format: 'embed',
            }),
            /ไม่พบห้องข้อความนี้ในเซิร์ฟเวอร์/,
        );

        const delivered = await service.deliverReportToDiscord('g1', sample, {
            targetChannelId: '12345678901234567',
            title: 'Monthly Summary',
            adminName: 'Admin',
            maskIds: true,
            format: 'both',
            pdfBuffer: Buffer.from('%PDF-1.4'),
            pdfFilename: 'summary.pdf',
        });
        assert.equal(delivered.success, true);
        assert.equal(delivered.channelName, 'reports');
        assert.equal(delivered.messageId, 'msg-999');
        assert.equal(sentPayloads.length, 1);
        assert.deepEqual(sentPayloads[0].allowedMentions, { parse: [] });
        assert.equal(sentPayloads[0].embeds.length, 1);
        assert.equal(sentPayloads[0].files.length, 1);

        // Controller exportCsv & sendDiscord wiring + audit recording
        const ctrl = new CustomSummaryController(
            {
                buildSummary: async () => sample,
                deliverReportToDiscord: async (_gid, s, opts) => service.deliverReportToDiscord('g1', s, opts),
            },
            { render: async () => Buffer.from('%PDF-1.4') },
        );
        const csvAudit = {};
        const csvFile = await ctrl.exportCsv(
            'g1',
            {
                title: 'CSV Test',
                channelIds: [],
                modules: ['messages'],
                includeBots: false,
                includeDetailedLogs: true,
                detailedLogLimit: 50,
                interval: 'auto',
                maskIds: false,
            },
            { displayName: 'Boss' },
            csvAudit,
        );
        const csvHeaders = csvFile.getHeaders();
        assert.equal(csvHeaders.type, 'text/csv; charset=utf-8');
        assert.match(csvHeaders.disposition, /^attachment; filename="notstack-summary-g1-/);
        const csvBody = Buffer.concat(await csvFile.getStream().toArray()).toString('utf8');
        assert.ok(csvBody.startsWith('\uFEFF'));
        assert.equal(csvHeaders.length, Buffer.byteLength(csvBody, 'utf8'));
        assert.equal(csvAudit.extra.title, 'CSV Test');

        const sendAudit = {};
        const parsedSend = customSummarySendDiscordSchema.parse({
            targetChannelId: '12345678901234567',
            format: 'embed',
        });
        const sendRes = await ctrl.sendDiscord('g1', parsedSend, { displayName: 'Boss' }, sendAudit);
        assert.equal(sendRes.success, true);
        assert.equal(sendAudit.targetId, '12345678901234567');
        assert.equal(sendAudit.extra.format, 'embed');
    });
});
