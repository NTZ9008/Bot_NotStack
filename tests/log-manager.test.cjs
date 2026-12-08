const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const backendRequire = createRequire(require.resolve('../apps/backend/package.json'));
const { EmbedBuilder } = backendRequire('discord.js');
const { DEFAULT_LOG_APPEARANCE: defaults, LOG_EVENTS, formatLogEmbed, updateLogOptionsSchema } = require('../packages/shared/dist');
const { LogSettingsService } = require('../apps/backend/dist/log-manager/services/log-settings.service');
const { LogDispatcher } = require('../apps/backend/dist/log-manager/services/log-dispatcher.service');

const payload = {
    title: '📝 แก้ไขข้อความ',
    description: '<@123> แก้ไขข้อความ',
    thumbnail: 'https://cdn.discordapp.com/embed/avatars/0.png',
    fields: [
        null,
        { name: '👤 ผู้เขียน', value: '<@123>' },
        { name: '🆔 User ID', value: '123' },
        { name: 'ก่อนแก้ไข', value: 'a'.repeat(1100), inline: false },
        { name: 'หลังแก้ไข', value: 'ข้อความใหม่', inline: false },
    ],
};

test('appearance validation rejects invalid layouts, lengths, and booleans; accepts legacy option updates', () => {
    assert.equal(updateLogOptionsSchema.safeParse({ ignoreBots: false }).success, true);
    for (const patch of [{ layout: 'invalid' }, { maxContentLength: 6000 }, { showIds: 'false' }, { footerText: 'a'.repeat(101) }]) {
        assert.equal(updateLogOptionsSchema.safeParse({ appearance: { ...defaults, ...patch } }).success, false);
    }
    assert.equal(updateLogOptionsSchema.parse({ appearance: { ...defaults, footerText: '  ทีมงาน  ' } }).appearance.footerText, 'ทีมงาน');
});

test('readable defaults hide IDs and field icons, preserve before/after and original activity payload', () => {
    const before = JSON.stringify(payload);
    const result = formatLogEmbed('messageUpdate', payload);
    assert.equal(result.fields.length, 3);
    assert.equal(result.fields[0].name, 'ผู้เขียน');
    assert.equal(result.fields[0].inline, true);
    assert.equal(result.fields[1].name, 'ก่อนแก้ไข');
    assert.equal(result.fields[1].value.length, 500);
    assert.equal(result.fields[1].inline, false);
    assert.equal(result.fields[2].value, 'ข้อความใหม่');
    assert.equal(JSON.stringify(payload), before);
    assert.doesNotThrow(() => new EmbedBuilder(result).toJSON());
});

test('all presentation controls affect delivery and preserve event-specific footer context', () => {
    const result = formatLogEmbed(
        'memberJoin',
        { ...payload, footer: 'รายละเอียดเฉพาะเหตุการณ์' },
        {
            ...defaults,
            layout: 'comfortable',
            showIds: true,
            showFieldIcons: true,
            showThumbnail: false,
            showTimestamp: false,
            footerText: 'ทีมดูแล',
            maxContentLength: 250,
        },
        '#ABCDEF',
    );
    assert.equal(result.color, 0xabcdef);
    assert.equal(result.fields[0].name, '👤 ผู้เขียน');
    assert.ok(result.fields.some((f) => f.name.includes('ID')));
    assert.ok(result.fields.every((f) => !f.inline));
    assert.equal(result.fields[2].value.length, 250);
    assert.equal(result.thumbnail, undefined);
    assert.equal(result.timestamp, undefined);
    assert.equal(result.footer.text, 'ทีมดูแล • รายละเอียดเฉพาะเหตุการณ์');
    assert.equal(formatLogEmbed('memberJoin', {}, { ...defaults, footerText: '' }).footer, undefined);
});

test('every catalog event builds a valid embed; extreme payloads respect Discord total and per-field limits', () => {
    for (const event of LOG_EVENTS) {
        assert.doesNotThrow(() => new EmbedBuilder(formatLogEmbed(event.key, {})).toJSON());
    }
    const embed = formatLogEmbed(
        'messageUpdate',
        {
            title: 't'.repeat(500),
            description: 'd'.repeat(6000),
            footer: 'f'.repeat(3000),
            fields: Array.from({ length: 40 }, () => ({ name: 'n'.repeat(300), value: 'v'.repeat(5000) })),
        },
        { ...defaults, maxContentLength: 1024 },
        'invalid',
    );
    assert.ok(embed.title.length <= 256);
    assert.ok(embed.description.length <= 4096);
    assert.ok(embed.footer.text.length <= 2048);
    assert.ok(embed.fields.length <= 25);
    assert.match(embed.description, /มีรายละเอียดอีก/);
    assert.ok(embed.fields.every((f) => f.name.length <= 256 && f.value.length <= 1024));
    const total =
        embed.title.length + embed.description.length + embed.footer.text.length + embed.fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0);
    assert.ok(total <= 5500);
    assert.doesNotThrow(() => new EmbedBuilder(embed).toJSON());
});

function database() {
    const options = new Map();
    const settings = new Map();
    const table = (rows, field) => ({
        createMany: async ({ data }) => {
            for (const row of data) {
                const key = `${row.guildId}:${row[field]}`;
                if (!rows.has(key)) rows.set(key, { ...row });
            }
        },
        findMany: async ({ where }) => [...rows.values()].filter((row) => row.guildId === where.guildId).map((row) => ({ ...row })),
        updateMany: async ({ where, data }) => {
            for (const row of rows.values()) if (row.guildId === where.guildId && (!where[field] || row[field] === where[field])) Object.assign(row, data);
        },
        upsert: async ({ create, update }) => {
            const key = `${create.guildId}:${create[field]}`;
            rows.set(key, rows.has(key) ? { ...rows.get(key), ...update } : { ...create });
        },
    });
    return { logOption: table(options, 'key'), logSetting: table(settings, 'eventKey'), options };
}

test('appearance survives reload/restart, stays guild-scoped, and legacy/corrupt rows fall back safely', async () => {
    const db = database();
    const service = new LogSettingsService(db);
    assert.deepEqual((await service.listOptions('a')).appearance, defaults);
    const appearance = { ...defaults, footerText: 'ทีม A', showIds: true };
    await service.updateOptions('a', { appearance });
    await service.updateOptions('a', { ignoreBots: false });
    assert.deepEqual(service.getOptions('a').appearance, appearance);
    assert.deepEqual((await service.listOptions('b')).appearance, defaults);
    const restarted = new LogSettingsService(db);
    assert.deepEqual((await restarted.listOptions('a')).appearance, appearance);
    assert.equal((await restarted.listOptions('a')).ignoreBots, false);
    db.options.set('b:APPEARANCE', { guildId: 'b', key: 'APPEARANCE', value: '{broken' });
    assert.deepEqual((await new LogSettingsService(db).listOptions('b')).appearance, defaults);
    db.options.set('b:APPEARANCE', { guildId: 'b', key: 'APPEARANCE', value: '{"layout":"invalid"}' });
    assert.deepEqual((await new LogSettingsService(db).listOptions('b')).appearance, defaults);
});

test('dispatcher uses saved appearance for queued and attached logs without changing activity/filter behavior', async () => {
    const db = database();
    const settings = new LogSettingsService(db);
    await settings.updateSetting('a', 'messageUpdate', { enabled: true, channelId: '123456789012345678', color: '#123456' });
    await settings.updateOptions('a', { appearance: { ...defaults, footerText: 'ทีม A', showTimestamp: false } });
    const sent = [],
        recorded = [];
    const logs = new LogDispatcher(
        { ready: true, fetchGuildChannel: async () => ({ isSendable: () => true, send: async (value) => sent.push(value) }) },
        settings,
        { record: (...args) => recorded.push(args) },
    );
    await logs.sendLog('a', 'messageUpdate', payload);
    await logs.flushQueue('a', '123456789012345678');
    assert.equal(sent[0].embeds[0].data.footer.text, 'ทีม A');
    assert.equal(sent[0].embeds[0].data.timestamp, undefined);
    assert.equal(sent[0].embeds[0].data.color, 0x123456);
    assert.deepEqual(sent[0].allowedMentions, { parse: [] });
    assert.equal(recorded[0][2], payload);
    await logs.sendLog('a', 'messageUpdate', { ...payload, files: ['attachment'] });
    assert.deepEqual(sent[1].files, ['attachment']);
    assert.equal(sent[1].embeds[0].data.footer.text, 'ทีม A');
    await logs.sendLog('a', 'messageUpdate', { ...payload, context: { isBot: true } });
    assert.equal(sent.length, 2);
    assert.equal(recorded.length, 2);
    await settings.setSystemEnabled('a', false);
    await logs.sendLog('a', 'messageUpdate', payload);
    assert.equal(sent.length, 2);
    assert.equal(recorded.length, 3);
});

test('log channels must belong to the guild and queues never mix guilds that share a channel id', async () => {
    const db = database();
    const owner = { '111111111111111111': 'a', '222222222222222222': 'b' };
    const discord = {
        ready: true,
        fetchGuildChannel: async (guildId, channelId) => (owner[channelId] === guildId ? { isSendable: () => true, send: async (value) => sent.push({ guildId, channelId, value }) } : null),
    };
    const sent = [];
    const settings = new LogSettingsService(db, discord);
    await assert.rejects(settings.updateSetting('a', 'messageUpdate', { channelId: '222222222222222222' }), /ไม่พบห้อง/);
    await assert.rejects(settings.setChannelForAll('a', '222222222222222222'), /ไม่พบห้อง/);
    await settings.updateSetting('a', 'messageUpdate', { enabled: true, channelId: '111111111111111111' });

    // ค่าเก่าที่ชี้ข้ามเซิร์ฟเวอร์ (ตั้งไว้ก่อนมีการตรวจ) ต้องไม่ทำให้คิวของสองเซิร์ฟเวอร์รวมกัน
    const legacy = new LogSettingsService(db);
    await legacy.updateSetting('a', 'messageUpdate', { channelId: '222222222222222222' });
    await legacy.updateSetting('b', 'messageUpdate', { enabled: true, channelId: '222222222222222222' });
    const logs = new LogDispatcher(discord, legacy, { record: () => {} });
    await logs.sendLog('b', 'messageUpdate', payload);
    await logs.sendLog('a', 'messageUpdate', { ...payload, title: 'จาก A' });
    await logs.flushQueue('b', '222222222222222222');
    await logs.flushQueue('a', '222222222222222222');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].value.embeds.length, 1);
    assert.equal(sent[0].guildId, 'b');
});

test('audit gateway state and buffer are tracked per guild', async () => {
    const logs = new LogDispatcher({}, {}, {});
    let restCalls = 0;
    const guildB = {
        id: 'b',
        fetchAuditLogs: async () => {
            restCalls++;
            return { entries: { find: () => ({ executor: { id: 'mod-b' }, reason: null, createdTimestamp: Date.now() }) } };
        },
    };
    logs.pushAuditEntry({ action: 20, targetId: 'u1', executor: { id: 'mod-a' }, reason: null }, { id: 'a' });
    assert.equal(logs.findInAuditBuffer('b', 20, 'u1', 10000), null);
    assert.equal(logs.findInAuditBuffer('a', 20, 'u1', 10000).executor.id, 'mod-a');
    const hit = await logs.fetchExecutor(guildB, 20, 'u1');
    assert.equal(restCalls, 1);
    assert.equal(hit.executor.id, 'mod-b');
});

const { bucketLabels, breakdownFromSeries, buildDatasets, summarizeVoiceTime } = require('../apps/backend/dist/log-manager/utils/activity-stats.util');
const { activityEventLabel, humanizeMentions } = require('../apps/backend/dist/log-manager/utils/activity-humanize.util');

test('activity buckets cover the whole range in the selected time zone without gaps', () => {
    const from = new Date('2026-10-20T15:30:00Z'); // 22:30 เวลาไทย
    const to = new Date('2026-10-20T18:10:00Z'); // 01:10 ของวันถัดไป
    assert.deepEqual(bucketLabels(from, to, 'hour', 'Asia/Bangkok'), ['2026-10-20 22:00', '2026-10-20 23:00', '2026-10-21 00:00', '2026-10-21 01:00']);
    assert.deepEqual(bucketLabels(from, to, 'day', 'Asia/Bangkok'), ['2026-10-20 00:00', '2026-10-21 00:00']);

    const datasets = buildDatasets(['2026-10-20 00:00', '2026-10-21 00:00'], [
        { bucket: '2026-10-20 00:00', eventKey: 'memberJoin', total: 2 },
        { bucket: '2026-10-21 00:00', eventKey: 'memberBan', total: 1 },
        { bucket: '2026-10-21 00:00', eventKey: 'voiceDisconnected', total: 3 },
        { bucket: '2026-10-21 00:00', eventKey: 'messageSent', total: 5 },
        { bucket: 'not-in-range', eventKey: 'memberJoin', total: 9 },
    ]);
    assert.deepEqual(datasets, { serverJoin: [2, 0], serverLeave: [0, 1], voiceJoin: [0, 0], voiceLeave: [0, 3], total: [2, 9] });
});

test('voice time totals per-user and per-channel minutes from SQL (user, channel) pairs', () => {
    const min = 60000;
    const { users, channels } = summarizeVoiceTime([
        { userId: 'u1', userName: 'Boat', channelId: 'a', channelName: 'Lobby', ms: 10 * min, sessions: 1 },
        { userId: 'u1', userName: null, channelId: 'b', channelName: 'Game', ms: 20 * min + 20000, sessions: 2 },
        { userId: 'u2', userName: null, channelId: 'a', channelName: null, ms: 30 * min, sessions: 1 },
        { userId: 'u3', userName: 'Zero', channelId: 'a', channelName: 'Lobby', ms: 0, sessions: 0 }, // ไม่มี session ที่ยาวกว่า 0
    ]);
    assert.deepEqual(users, [
        { userId: 'u1', userName: 'Boat', minutes: 30, sessions: 3 },
        { userId: 'u2', userName: 'u2', minutes: 30, sessions: 1 },
    ]);
    assert.deepEqual(channels, [
        { channelId: 'a', channelName: 'Lobby', minutes: 40 },
        { channelId: 'b', channelName: 'Game', minutes: 20 },
    ]);
    assert.deepEqual(
        breakdownFromSeries([
            { eventKey: 'voiceJoin', total: 2 },
            { eventKey: 'messageSent', total: 3 },
            { eventKey: 'voiceJoin', total: 4 },
            { eventKey: 'memberJoin', total: 3 },
        ]),
        [
            { eventKey: 'voiceJoin', total: 6 },
            { eventKey: 'memberJoin', total: 3 },
            { eventKey: 'messageSent', total: 3 },
        ],
    );
});

test('activity text turns Discord mentions into readable names', () => {
    const resolvers = { user: (id) => (id === '1' ? 'Boat' : null), role: () => 'Mod', channel: (id) => (id === '3' ? 'general' : null) };
    assert.equal(humanizeMentions('<@1> ให้ <@&2> ใน <#3>\n<@9>', resolvers), '@Boat ให้ @Mod ใน #general · @9');
    assert.equal(humanizeMentions('', resolvers), '');
    assert.deepEqual(activityEventLabel('memberJoin'), { label: LOG_EVENTS.find((e) => e.key === 'memberJoin').label, group: LOG_EVENTS.find((e) => e.key === 'memberJoin').group });
    assert.deepEqual(activityEventLabel('unknownEvent'), { label: 'unknownEvent', group: 'อื่นๆ' });
});

test('log listeners bind every Discord event once and route member/voice changes to the right log keys', async () => {
    backendRequire('reflect-metadata');
    const { Collection: DjsCollection, PermissionsBitField: Perms } = backendRequire('discord.js');
    const { DISCORD_LISTENERS } = require('../apps/backend/dist/discord/decorators/on-discord.decorator');
    const { LOG_LISTENERS } = require('../apps/backend/dist/log-manager/listeners');

    const sent = [];
    const logs = {
        isActive: () => true,
        pushAuditEntry: () => {},
        findInAuditBuffer: () => null,
        fetchExecutor: async () => null,
        sendLog: async (_guild, key, payload) => sent.push({ key, title: payload.title }),
    };
    const listeners = LOG_LISTENERS.map((Listener) => new Listener(logs));
    const events = listeners.flatMap((listener) =>
        Object.getOwnPropertyNames(Object.getPrototypeOf(listener)).flatMap((name) => (Reflect.getMetadata(DISCORD_LISTENERS, listener[name]) ?? []).map((meta) => meta.event)),
    );
    assert.equal(events.length, 39);
    assert.equal(new Set(events).size, 39, 'แต่ละ event ควรมี handler ของ Log Manager แค่ตัวเดียว');
    const call = (name, ...args) => listeners.find((l) => typeof l[name] === 'function')[name](...args);

    const guild = { id: 'g1', memberCount: 3 };
    const role = (id) => ({ id, guild, permissions: new Perms() });
    const member = (nickname, roleIds, timeoutUntil) => ({
        id: 'u1',
        guild,
        nickname,
        user: { id: 'u1', bot: false, username: 'u', displayAvatarURL: () => 'a' },
        roles: { cache: new DjsCollection(roleIds.map((id) => [id, role(id)])) },
        communicationDisabledUntilTimestamp: timeoutUntil,
    });
    await call('onMemberUpdate', member('a', ['r1'], null), member('b', ['r2'], Date.now() + 60000));
    assert.deepEqual(
        sent.map((s) => s.key),
        ['nicknameUpdate', 'roleGiven', 'roleRemoved', 'memberTimeout'],
    );

    sent.length = 0;
    const voice = (channelId, extra = {}) => ({ member: member(null, [], null), guild, channelId, selfMute: false, ...extra });
    await call('onVoiceStateUpdate', voice(null), voice('v1'));
    await call('onVoiceStateUpdate', voice('v1'), voice('v2'));
    await call('onVoiceStateUpdate', voice('v2'), voice(null));
    await call('onVoiceStateUpdate', voice('v2'), voice('v2', { selfMute: true }));
    assert.deepEqual(
        sent.map((s) => s.key),
        ['voiceJoin', 'voiceSwitch', 'voiceLeave', 'voiceStateChange'],
    );
});

const { ActivityStatsService } = require('../apps/backend/dist/log-manager/services/activity-stats.service');

test('activity stats attach cached Discord avatars to the top 3 users only, and work without Discord', async () => {
    const row = (id, total) => ({
        user_id: id,
        user_name: `name-${id}`,
        is_bot: false,
        total,
        messages: total,
        voice_joins: 0,
        commands: 0,
        last_seen: new Date(),
    });
    // ตอบเฉพาะ query อันดับผู้ใช้ — ที่เหลือคืนว่าง (ไม่มีเหตุการณ์)
    const prisma = {
        $queryRaw: async (sql) => (sql.join('').includes('MAX(user_name) AS user_name') ? [row('u1', 9), row('u2', 8), row('u3', 7), row('u4', 6)] : []),
    };
    const avatar = (url) => ({ displayAvatarURL: () => url });
    const discord = {
        client: {
            guilds: { cache: new Map([['g1', { members: { cache: new Map([['u1', avatar('https://cdn/member-u1.png')]]) } }]]) },
            users: {
                cache: new Map([
                    ['u2', avatar('https://cdn/user-u2.png')],
                    ['u4', avatar('https://cdn/user-u4.png')],
                ]),
            },
        },
    };
    const range = {
        guildId: 'g1',
        from: new Date(Date.now() - 86_400_000),
        to: new Date(),
        includeBots: false,
        interval: 'day',
        timeZone: 'Asia/Bangkok',
        limit: 10,
    };

    const { topUsers } = await new ActivityStatsService(prisma, discord).stats(range);
    assert.deepEqual(
        topUsers.map((u) => u.avatarUrl),
        ['https://cdn/member-u1.png', 'https://cdn/user-u2.png', null, undefined], // สมาชิกใน guild ก่อน, แล้ว user cache, ไม่เจอ = null, อันดับ 4+ ไม่แนบ
    );

    const withoutDiscord = await new ActivityStatsService(prisma).stats(range);
    assert.deepEqual(
        withoutDiscord.topUsers.slice(0, 3).map((u) => u.avatarUrl),
        [null, null, null],
    );
    assert.equal(withoutDiscord.summary.activeUsers, 4);
});

test('LogDispatcher bounds queue length and flushes pending embeds on shutdown', async () => {
    const sent = [];
    const discord = {
        ready: {},
        fetchGuildChannel: async () => ({
            isSendable: () => true,
            send: async (payload) => sent.push(payload),
        }),
    };
    const settings = {
        isLoaded: () => true,
        isSystemEnabled: () => true,
        getOptions: () => ({ activityRecording: false, ignoreBots: false, ignoredUsers: new Set(), ignoredChannels: new Set(), ignoredRoles: new Set(), appearance: defaults }),
        getSetting: () => ({ enabled: true, channelId: 'ch1', color: '#5865f2' }),
    };
    const dispatcher = new LogDispatcher(discord, settings, { record() {} });

    // Enqueue 3 embeds (below batch threshold of 10, so timer is armed)
    for (let i = 0; i < 3; i++) {
        await dispatcher.sendLog('g1', 'memberJoin', { title: `Join ${i}`, description: 'desc' });
    }
    assert.equal(sent.length, 0);
    await dispatcher.onApplicationShutdown();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].embeds.length, 3);
});

test('LogFilesService caches ensured dirs, recovers on ENOENT, and reads/lists log files', async () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { LogFilesService } = require('../apps/backend/dist/log-files/log-files.service');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notstack-logfiles-'));
    try {
        const config = {
            get: (key) => ({ LOG_DIR: tmpDir, LOG_RETENTION_DAYS: 7 })[key],
        };
        const svc = new LogFilesService(config);
        svc.appendMessage('line 1\n');
        svc.appendVoiceHistory('voice 1\n');
        svc.appendSpecialRole('role 1\n');

        await new Promise((r) => setTimeout(r, 80));
        const files = svc.list();
        assert.ok(files.length >= 2);
        assert.match(svc.read(files[0]), /1/);

        // Remove directory after it was cached in ensuredDirs to exercise ENOENT recreate retry
        fs.rmSync(tmpDir, { recursive: true, force: true });
        svc.appendMessage('recovered line\n');
        await new Promise((r) => setTimeout(r, 120));
        const recoveredFiles = svc.list();
        assert.ok(recoveredFiles.length >= 1);
        assert.match(svc.read(recoveredFiles[0]), /recovered line/);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('activityInspectQuerySchema validates kinds, metrics, snowflakes, event lists, and limits', () => {
    const { activityInspectQuerySchema, activityQuerySchema } = require('../packages/shared/dist');

    assert.equal(activityInspectQuerySchema.safeParse({ kind: 'invalid' }).success, false);
    assert.equal(activityInspectQuerySchema.safeParse({ kind: 'metric', metric: 'unknown' }).success, false);

    const parsed = activityInspectQuerySchema.parse({
        kind: 'user',
        userId: '123456789012345678',
        channelId: 'not-a-snowflake',
        executorId: '987654321098765432',
        eventKey: 'voiceJoin, voiceLeave , , messageSent',
        includeBots: 'true',
        limit: '999',
    });
    assert.equal(parsed.kind, 'user');
    assert.equal(parsed.userId, '123456789012345678');
    assert.equal(parsed.channelId, undefined);
    assert.equal(parsed.executorId, '987654321098765432');
    assert.deepEqual(parsed.eventKey, ['voiceJoin', 'voiceLeave', 'messageSent']);
    assert.equal(parsed.includeBots, true);
    assert.equal(parsed.limit, 50);

    const queryParsed = activityQuerySchema.parse({ executorId: '123456789012345678' });
    assert.equal(queryParsed.executorId, '123456789012345678');

    const defaultInspect = activityInspectQuerySchema.parse({ kind: 'bucket' });
    assert.equal(defaultInspect.eventKey, undefined);
    assert.equal(defaultInspect.includeBots, false);
    assert.equal(defaultInspect.limit, 12);
});

test('activity inspect utility helpers summarize voice sessions, hourly distribution, and metric event keys', () => {
    const {
        buildHourlyDistribution,
        buildScopedSeries,
        mapVoiceEndReason,
        metricEventKeys,
        summarizeVoiceSessions,
    } = require('../apps/backend/dist/log-manager/utils/activity-stats.util');

    assert.deepEqual(metricEventKeys('messages'), ['messageSent']);
    assert.ok(metricEventKeys('voice').includes('voiceJoin'));
    assert.ok(metricEventKeys('memberChange').includes('memberJoin'));
    assert.equal(metricEventKeys('activeUsers'), undefined);

    const dist = buildHourlyDistribution([
        { hour: 14, total: 5 },
        { hour: 14, total: 3 },
        { hour: 23, total: 2 },
        { hour: 99, total: 10 },
    ]);
    assert.equal(dist.length, 24);
    assert.equal(dist[14], 8);
    assert.equal(dist[23], 2);
    assert.equal(dist[0], 0);

    assert.deepEqual(
        buildScopedSeries(
            ['2026-12-08 14:00', '2026-12-08 15:00', '2026-12-08 16:00'],
            [
                { bucket: '2026-12-08 14:00', total: 4 },
                { bucket: '2026-12-08 16:00', total: 9 },
            ],
        ),
        [4, 0, 9],
    );

    assert.equal(mapVoiceEndReason(null), 'ongoing');
    assert.equal(mapVoiceEndReason('voiceLeave'), 'left');
    assert.equal(mapVoiceEndReason('voiceSwitch'), 'switched');
    assert.equal(mapVoiceEndReason('voiceMoved'), 'moved');
    assert.equal(mapVoiceEndReason('voiceDisconnected'), 'disconnected');

    const start = new Date('2026-12-08T10:00:00.000Z');
    const summary = summarizeVoiceSessions([
        {
            userId: 'u1',
            userName: 'Dorime',
            channelId: 'c1',
            channelName: 'ทั่วไป',
            startedAt: start,
            endedAt: new Date(start.getTime() + 90 * 60000),
            nextEventKey: 'voiceLeave',
            ms: 90 * 60000,
        },
        {
            userId: 'u1',
            userName: 'Dorime',
            channelId: 'c1',
            channelName: 'ทั่วไป',
            startedAt: start,
            endedAt: new Date(start.getTime() + 30 * 60000),
            nextEventKey: null,
            ms: 30 * 60000,
        },
        {
            userId: 'u2',
            userName: 'Zero',
            channelId: 'c1',
            channelName: 'ทั่วไป',
            startedAt: start,
            endedAt: start,
            nextEventKey: 'voiceLeave',
            ms: 0,
        },
    ]);
    assert.equal(summary.sessionCount, 2);
    assert.equal(summary.totalMinutes, 120);
    assert.equal(summary.avgMinutes, 60);
    assert.equal(summary.longestMinutes, 90);
    assert.equal(summary.minutesByUser.get('u1'), 120);
    assert.equal(summary.minutesByChannel.get('c1'), 120);
    assert.equal(summary.sessions[1].endReason, 'ongoing');
});

test('ActivityStatsService.inspect aggregates scoped stats, voice sessions, and Discord cache context', async () => {
    const { ActivityStatsService } = require('../apps/backend/dist/log-manager/services/activity-stats.service');
    const { ChannelType } = backendRequire('discord.js');

    const from = new Date('2026-12-08T07:00:00.000Z');
    const to = new Date('2026-12-08T11:00:00.000Z');
    let call = 0;
    const responses = [
        [
            { bucket: '2026-12-08 15:00', event_key: 'voiceJoin', total: 2 },
            { bucket: '2026-12-08 16:00', event_key: 'messageSent', total: 5 },
        ],
        [
            { hour: 15, total: 2 },
            { hour: 16, total: 5 },
        ],
        [
            {
                unique_users: 2,
                unique_channels: 1,
                unique_executors: 1,
                first_event: new Date('2026-12-08T08:05:00.000Z'),
                last_event: new Date('2026-12-08T09:40:00.000Z'),
            },
        ],
        [{ total: 20 }],
        [{ total: 4 }],
        [
            {
                user_id: '111111111111111111',
                user_name: 'Dorime',
                is_bot: false,
                total: 7,
                messages: 5,
                voice_joins: 2,
                commands: 0,
                last_seen: new Date('2026-12-08T09:40:00.000Z'),
            },
        ],
        [{ channel_id: '222222222222222222', channel_name: 'ทั่วไป', total: 7, unique_users: 2 }],
        [{ executor_id: '333333333333333333', executor_name: 'Admin', total: 1 }],
        [
            {
                userId: '111111111111111111',
                userName: 'Dorime',
                channelId: '222222222222222222',
                channelName: 'ทั่วไป',
                startedAt: new Date('2026-12-08T08:05:00.000Z'),
                endedAt: new Date('2026-12-08T09:05:00.000Z'),
                nextEventKey: 'voiceLeave',
                ms: 60 * 60000,
            },
        ],
    ];
    const prisma = { $queryRaw: async () => responses[call++] ?? [] };
    const rolesMap = new Map([
        ['g1', { id: 'g1', name: '@everyone', position: 0, color: 0, hexColor: '#000000' }],
        ['r1', { id: 'r1', name: 'Core Team', position: 5, color: 0x2945ff, hexColor: '#2945ff' }],
    ]);
    const discord = {
        client: {
            guilds: {
                cache: new Map([
                    [
                        'g1',
                        {
                            id: 'g1',
                            members: {
                                cache: new Map([
                                    [
                                        '111111111111111111',
                                        {
                                            displayName: 'Dorime',
                                            joinedAt: new Date('2025-01-01T00:00:00.000Z'),
                                            presence: { status: 'online' },
                                            roles: { cache: rolesMap },
                                            displayAvatarURL: () => 'https://cdn/dorime.png',
                                            user: {
                                                username: 'dorime',
                                                bot: false,
                                                displayAvatarURL: () => 'https://cdn/dorime.png',
                                            },
                                        },
                                    ],
                                ]),
                            },
                            channels: {
                                cache: new Map([
                                    [
                                        '222222222222222222',
                                        {
                                            name: 'ทั่วไป',
                                            type: ChannelType.GuildVoice,
                                            parent: { name: 'Voice Rooms' },
                                            isVoiceBased: () => true,
                                            members: new Map([['111111111111111111', {}]]),
                                        },
                                    ],
                                ]),
                            },
                        },
                    ],
                ]),
            },
            users: { cache: new Map() },
        },
    };

    const result = await new ActivityStatsService(prisma, discord).inspect({
        guildId: 'g1',
        kind: 'user',
        from,
        to,
        interval: 'hour',
        timeZone: 'Asia/Bangkok',
        includeBots: false,
        limit: 12,
        userId: '111111111111111111',
        channelId: '222222222222222222',
    });

    assert.equal(result.summary.totalEvents, 7);
    assert.equal(result.summary.previousPeriodEvents, 4);
    assert.equal(result.summary.serverTotalEvents, 20);
    assert.equal(result.summary.messages, 5);
    assert.equal(result.summary.voiceMinutes, 60);
    assert.equal(result.summary.voiceSessions, 1);
    assert.equal(result.summary.peakBucketLabel, '2026-12-08 16:00');
    assert.equal(result.summary.peakBucketCount, 5);
    assert.equal(result.hourlyDistribution[16], 5);
    assert.equal(result.topUsers[0].voiceMinutes, 60);
    assert.equal(result.topChannels[0].voiceMinutes, 60);
    assert.equal(result.topExecutors[0].executorName, 'Admin');
    assert.equal(result.voiceSessions.length, 1);
    assert.equal(result.memberContext.displayName, 'Dorime');
    assert.equal(result.memberContext.presenceStatus, 'online');
    assert.deepEqual(result.memberContext.roles, [{ id: 'r1', name: 'Core Team', color: '#2945ff' }]);
    assert.equal(result.channelContext.type, 'voice');
    assert.equal(result.channelContext.categoryName, 'Voice Rooms');
    assert.equal(result.channelContext.activeMembersNow, 1);

    // Non-voice metric skips voice session SQL, and missing Discord client / invisible presence / channel types are handled cleanly
    let nonVoiceCalls = 0;
    const emptyPrisma = {
        $queryRaw: async () => {
            nonVoiceCalls++;
            return [];
        },
    };
    const metricResult = await new ActivityStatsService(emptyPrisma).inspect({
        guildId: 'g1',
        kind: 'metric',
        metric: 'messages',
        from,
        to,
        interval: 'hour',
        timeZone: 'Asia/Bangkok',
        includeBots: true,
        limit: 10,
    });
    assert.equal(metricResult.summary.totalEvents, 0);
    assert.equal(metricResult.memberContext, null);
    assert.equal(metricResult.channelContext, null);
    assert.equal(nonVoiceCalls, 8); // 9 minus skipped scopedVoiceSessions

    const extraChannels = new Map([
        ['c-stage', { name: 'stage', type: ChannelType.GuildStageVoice, parent: null, isVoiceBased: () => true, members: new Map() }],
        ['c-text', { name: 'chat', type: ChannelType.GuildText, parent: null, isVoiceBased: () => false }],
        ['c-news', { name: 'news', type: ChannelType.GuildAnnouncement, parent: null, isVoiceBased: () => false }],
        ['c-thread', { name: 't1', type: ChannelType.PublicThread, parent: null, isVoiceBased: () => false }],
        ['c-forum', { name: 'f1', type: ChannelType.GuildForum, parent: null, isVoiceBased: () => false }],
        ['c-other', { name: 'o1', type: ChannelType.GuildCategory, parent: null, isVoiceBased: () => false }],
    ]);
    const extraDiscord = {
        client: {
            guilds: {
                cache: new Map([
                    [
                        'g1',
                        {
                            id: 'g1',
                            members: {
                                cache: new Map([
                                    [
                                        'u-invis',
                                        {
                                            displayName: 'Ghost',
                                            joinedAt: null,
                                            presence: { status: 'invisible' },
                                            roles: { cache: new Map() },
                                            displayAvatarURL: () => null,
                                            user: { username: 'ghost', bot: true, displayAvatarURL: () => null },
                                        },
                                    ],
                                ]),
                            },
                            channels: { cache: extraChannels },
                        },
                    ],
                ]),
            },
            users: { cache: new Map() },
        },
    };
    const svcWithExtra = new ActivityStatsService({ $queryRaw: async () => [] }, extraDiscord);
    for (const [channelId, expectedType] of [
        ['c-stage', 'stage'],
        ['c-text', 'text'],
        ['c-news', 'announcement'],
        ['c-thread', 'thread'],
        ['c-forum', 'forum'],
        ['c-other', 'other'],
    ]) {
        const res = await svcWithExtra.inspect({
            guildId: 'g1',
            kind: 'channel',
            from,
            to,
            interval: 'hour',
            timeZone: 'Asia/Bangkok',
            includeBots: false,
            limit: 5,
            userId: 'u-invis',
            channelId,
            executorId: '333333333333333333',
        });
        assert.equal(res.channelContext.type, expectedType);
        assert.equal(res.memberContext.presenceStatus, 'offline');
    }
});

test('ActivityController.inspect caches responses and ActivityController.list + ActivityService.query filter by executorId', async () => {
    const { ActivityController } = require('../apps/backend/dist/log-manager/controllers/activity.controller');
    const { ActivityService } = require('../apps/backend/dist/log-manager/services/activity.service');

    let inspectCalls = 0;
    let lastListArgs = null;
    const controller = new ActivityController(
        {
            query: async (args) => {
                lastListArgs = args;
                return { items: [], nextCursor: null };
            },
            meta: async () => ({ total: 0, since: null, retentionDays: 30, enabled: true, eventTypes: [] }),
        },
        {
            stats: async () => ({}),
            inspect: async (input) => {
                inspectCalls++;
                return { kind: input.kind, range: { from: input.from.toISOString(), to: input.to.toISOString(), interval: input.interval, timeZone: input.timeZone, includeBots: input.includeBots } };
            },
        },
        { listOptions: async () => ({ activityRecording: true }) },
    );

    const headers = {};
    const res = {
        set: (k, v) => {
            headers[k] = v;
        },
        setHeader: (k, v) => {
            headers[k] = v;
        },
        getHeader: (k) => headers[k],
    };
    const from = new Date('2026-12-08T00:00:00.000Z');
    const to = new Date('2026-12-08T06:00:00.000Z');
    const q = { kind: 'user', from, to, includeBots: false, limit: 10, userId: '111111111111111111', executorId: '333333333333333333' };
    const first = await controller.inspect('g1', q, res);
    const second = await controller.inspect('g1', q, res);
    assert.equal(first.kind, 'user');
    assert.equal(second.kind, 'user');
    assert.equal(inspectCalls, 1);
    assert.equal(headers['Cache-Control'], 'no-store');

    await controller.list('g1', { from, to, includeBots: false, limit: 20, executorId: '333333333333333333' });
    assert.equal(lastListArgs.executorId, '333333333333333333');

    let capturedWhere = null;
    const activitySvc = new ActivityService(
        {
            activityEvent: {
                findMany: async ({ where }) => {
                    capturedWhere = where;
                    return [];
                },
            },
        },
        { client: { users: { cache: new Map() }, channels: { cache: new Map() }, guilds: { cache: new Map() } } },
        { publish() {} },
        { get: () => 30 },
    );
    await activitySvc.query({ guildId: 'g1', executorId: '333333333333333333', limit: 10 });
    assert.equal(capturedWhere.executorId, '333333333333333333');
});
