const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = createRequire(require('node:path').resolve('apps/backend/package.json'));
req('reflect-metadata');

const { pm25LevelInfo, pm25MonitorInputSchema, updatePm25MonitorSchema, PM25_LIMITS, auditLabel } = req('@notstack/shared');

const { Air4ThaiClient, filterTrustedIntermediatePems, haversineKm } = require('../apps/backend/dist/pm25/clients/air4thai.client');
const { OpenMeteoAirClient } = require('../apps/backend/dist/pm25/clients/openmeteo-air.client');
const { renderPm25ForecastChart } = require('../apps/backend/dist/pm25/report/pm25-chart.renderer');
const { Pm25Service, computeNextAlertState, buildPm25SubCustomId, parsePm25SubCustomId } = require('../apps/backend/dist/pm25/pm25.service');
const { Pm25Controller } = require('../apps/backend/dist/pm25/pm25.controller');
const { Pm25MonitorTask } = require('../apps/backend/dist/pm25/tasks/pm25-monitor.task');
const { Pm25InteractionListener } = require('../apps/backend/dist/pm25/listeners/pm25-interaction.listener');
const { Pm25Command } = require('../apps/backend/dist/commands/slash/pm25.command');

const GUILD_A = '11111111111111111';
const GUILD_B = '22222222222222222';
const CHANNEL_A = '33333333333333333';
const ROLE_A = '44444444444444444';
const USER_A = '55555555555555555';

function createPm25Prisma() {
    let nextId = 1;
    let nextLogId = 1;
    let nextSubId = 1;
    const monitors = [];
    const logs = [];
    const subs = [];

    const prisma = {
        monitors,
        logs,
        subs,
        async $transaction(ops) {
            return Promise.all(ops);
        },
        pm25Monitor: {
            async findMany({ where, take } = {}) {
                let items = monitors.filter((m) => {
                    if (where?.guildId !== undefined) {
                        if (typeof where.guildId === 'string' && m.guildId !== where.guildId) return false;
                        if (where.guildId?.in && !where.guildId.in.includes(m.guildId)) return false;
                    }
                    if (where?.enabled !== undefined && m.enabled !== where.enabled) return false;
                    if (where?.nextCheckAt?.lte && m.nextCheckAt.getTime() > where.nextCheckAt.lte.getTime()) return false;
                    return true;
                });
                items = [...items].sort((a, b) => a.nextCheckAt.getTime() - b.nextCheckAt.getTime() || a.id - b.id);
                if (take) items = items.slice(0, take);
                return items.map((m) => ({ ...m }));
            },
            async findFirst({ where }) {
                const found = monitors.find(
                    (m) =>
                        (!where?.id || m.id === where.id) &&
                        (!where?.guildId || m.guildId === where.guildId) &&
                        (where?.enabled === undefined || m.enabled === where.enabled),
                );
                return found ? { ...found } : null;
            },
            async count({ where }) {
                return monitors.filter((m) => !where?.guildId || m.guildId === where.guildId).length;
            },
            async create({ data }) {
                const now = new Date();
                const row = {
                    id: nextId++,
                    guildId: data.guildId,
                    name: data.name,
                    stationId: data.stationId ?? null,
                    lat: data.lat,
                    lon: data.lon,
                    source: data.source ?? 'auto',
                    threshold: data.threshold ?? 37.5,
                    intervalMinutes: data.intervalMinutes ?? 30,
                    channelId: data.channelId,
                    mentionRoleId: data.mentionRoleId ?? null,
                    webhookUrl: data.webhookUrl ?? null,
                    enabled: data.enabled ?? true,
                    lastPm25: null,
                    lastPm10: null,
                    lastAqi: null,
                    lastSource: null,
                    lastStationName: null,
                    lastAlertState: 'NORMAL',
                    lastAlertAt: null,
                    lastCheckedAt: null,
                    nextCheckAt: data.nextCheckAt ?? now,
                    createdAt: now,
                    updatedAt: now,
                };
                monitors.push(row);
                return { ...row };
            },
            async update({ where, data }) {
                const row = monitors.find((m) => m.id === where.id);
                if (!row) throw new Error('Not found');
                Object.assign(row, data, { updatedAt: new Date() });
                return { ...row };
            },
            async updateMany({ where, data }) {
                let count = 0;
                for (const row of monitors) {
                    if (where?.guildId && row.guildId !== where.guildId) continue;
                    if (where?.enabled !== undefined && row.enabled !== where.enabled) continue;
                    Object.assign(row, data, { updatedAt: new Date() });
                    count++;
                }
                return { count };
            },
            async delete({ where }) {
                const idx = monitors.findIndex((m) => m.id === where.id);
                if (idx >= 0) monitors.splice(idx, 1);
                for (let i = logs.length - 1; i >= 0; i--) {
                    if (logs[i].monitorId === where.id) logs.splice(i, 1);
                }
                return {};
            },
        },
        pm25ReadingLog: {
            async create({ data }) {
                const row = { id: nextLogId++, ...data, checkedAt: data.checkedAt ?? new Date() };
                logs.push(row);
                return { ...row };
            },
            async findMany({ where, orderBy, take } = {}) {
                let items = logs.filter((l) => {
                    if (where?.monitorId !== undefined) {
                        if (typeof where.monitorId === 'number' && l.monitorId !== where.monitorId) return false;
                        if (where.monitorId?.in && !where.monitorId.in.includes(l.monitorId)) return false;
                    }
                    if (where?.checkedAt?.gte && l.checkedAt.getTime() < where.checkedAt.gte.getTime()) return false;
                    return true;
                });
                const desc = orderBy?.checkedAt === 'desc';
                items = [...items].sort((a, b) => (desc ? b.checkedAt.getTime() - a.checkedAt.getTime() : a.checkedAt.getTime() - b.checkedAt.getTime()));
                if (take) items = items.slice(0, take);
                return items.map((l) => ({ ...l }));
            },
            async deleteMany({ where }) {
                const cutoff = where?.checkedAt?.lt?.getTime() ?? 0;
                let count = 0;
                for (let i = logs.length - 1; i >= 0; i--) {
                    if (logs[i].checkedAt.getTime() < cutoff) {
                        logs.splice(i, 1);
                        count++;
                    }
                }
                return { count };
            },
        },
        pm25UserSubscription: {
            async findMany({ where, take } = {}) {
                let items = subs.filter((s) => {
                    if (where?.enabled !== undefined && s.enabled !== where.enabled) return false;
                    if (where?.id?.gt !== undefined && s.id <= where.id.gt) return false;
                    if (where?.guildId !== undefined) {
                        if (typeof where.guildId === 'string' && s.guildId !== where.guildId) return false;
                        if (where.guildId?.in && !where.guildId.in.includes(s.guildId)) return false;
                    }
                    return true;
                });
                items = [...items].sort((a, b) => a.id - b.id);
                if (take) items = items.slice(0, take);
                return items.map((s) => ({ ...s }));
            },
            async findFirst({ where }) {
                const matchClause = (s, clause) =>
                    (clause.locationName === undefined || s.locationName === clause.locationName) &&
                    (clause.stationId === undefined || s.stationId === clause.stationId) &&
                    (clause.lat === undefined || (s.lat >= clause.lat.gte && s.lat <= clause.lat.lte)) &&
                    (clause.lon === undefined || (s.lon >= clause.lon.gte && s.lon <= clause.lon.lte));
                const found = subs.find(
                    (s) =>
                        s.guildId === where.guildId &&
                        s.userId === where.userId &&
                        (where.enabled === undefined || s.enabled === where.enabled) &&
                        matchClause(s, where) &&
                        (!where.OR || where.OR.some((clause) => matchClause(s, clause))),
                );
                return found ? { ...found } : null;
            },
            async count({ where }) {
                return subs.filter((s) => s.guildId === where.guildId && s.userId === where.userId && s.enabled === where.enabled).length;
            },
            async upsert({ where, create, update }) {
                const key = where.guildId_userId_locationName;
                const found = subs.find((s) => s.guildId === key.guildId && s.userId === key.userId && s.locationName === key.locationName);
                if (found) {
                    Object.assign(found, update, { updatedAt: new Date() });
                    return { ...found };
                }
                const now = new Date();
                const row = { id: nextSubId++, ...create, lastAlertState: 'NORMAL', lastAlertAt: null, createdAt: now, updatedAt: now };
                subs.push(row);
                return { ...row };
            },
            async update({ where, data }) {
                const row = subs.find((s) => s.id === where.id);
                if (!row) throw new Error('Not found');
                Object.assign(row, data, { updatedAt: new Date() });
                return { ...row };
            },
            async updateMany({ where, data }) {
                let count = 0;
                for (const row of subs) {
                    if (where?.guildId && row.guildId !== where.guildId) continue;
                    if (where?.enabled !== undefined && row.enabled !== where.enabled) continue;
                    Object.assign(row, data, { updatedAt: new Date() });
                    count++;
                }
                return { count };
            },
            async delete({ where }) {
                const idx = subs.findIndex((s) => s.id === where.id);
                if (idx >= 0) subs.splice(idx, 1);
                return {};
            },
        },
    };
    return prisma;
}

function createMockDiscord() {
    const sentMessages = [];
    const sentDms = [];
    return {
        ready: true,
        sentMessages,
        sentDms,
        client: {
            users: {
                async fetch(userId) {
                    return {
                        async send(payload) {
                            sentDms.push({ userId, payload });
                        },
                    };
                },
            },
        },
        async fetchGuildChannel(guildId, channelId) {
            return {
                id: channelId,
                guildId,
                isSendable: () => true,
                async send(payload) {
                    sentMessages.push({ guildId, channelId, payload });
                },
            };
        },
    };
}

const SAMPLE_AIR4THAI_RESPONSE = {
    stations: [
        {
            stationID: '02t',
            nameTH: 'มหาวิทยาลัยราชภัฏบ้านสมเด็จเจ้าพระยา',
            nameEN: 'Bansomdejchaopraya Rajabhat University',
            areaTH: 'แขวงหิรัญรูจี เขตธนบุรี กรุงเทพฯ',
            areaEN: 'Thon Buri, Bangkok',
            lat: '13.7328',
            long: '100.4876',
            AQILast: {
                date: '2026-12-06',
                time: '17:00',
                PM25: { value: '48.2', aqi: '128' },
                PM10: { value: '72', aqi: '60' },
                AQI: { aqi: '128' },
            },
        },
        {
            stationID: '35t',
            nameTH: 'ศูนย์ราชการจังหวัดเชียงใหม่',
            nameEN: 'Chiang Mai City Hall',
            areaTH: 'ต.ช้างเผือก อ.เมือง เชียงใหม่',
            areaEN: 'Mueang, Chiang Mai',
            lat: '18.8406',
            long: '98.9696',
            AQILast: {
                date: '2026-12-06',
                time: '17:00',
                PM25: { value: '12.4', aqi: '21' },
                PM10: { value: '24', aqi: '18' },
                AQI: { aqi: '21' },
            },
        },
        {
            stationID: 'bad',
            nameTH: 'Offline station',
            lat: '13.7',
            long: '100.5',
            AQILast: { PM25: { value: '-1' } },
        },
    ],
};

test('Thai PCD PM2.5 levels and Zod schemas validate correctly', () => {
    assert.equal(pm25LevelInfo(10).key, 'EXCELLENT');
    assert.equal(pm25LevelInfo(22).key, 'GOOD');
    assert.equal(pm25LevelInfo(35).key, 'MODERATE');
    assert.equal(pm25LevelInfo(50).key, 'UNHEALTHY_SENSITIVE');
    assert.equal(pm25LevelInfo(95).key, 'UNHEALTHY');

    const valid = pm25MonitorInputSchema.safeParse({
        name: 'ศาลายา',
        lat: 13.8015,
        lon: 100.3242,
        threshold: 37.5,
        intervalMinutes: 30,
        channelId: CHANNEL_A,
        webhookUrl: 'https://hooks.example.com/pm25',
    });
    assert.equal(valid.success, true);

    const invalidThreshold = pm25MonitorInputSchema.safeParse({
        name: 'Bad',
        lat: 13.8,
        lon: 100.3,
        threshold: 5,
        intervalMinutes: 30,
        channelId: CHANNEL_A,
    });
    assert.equal(invalidThreshold.success, false);

    const emptyUpdate = updatePm25MonitorSchema.safeParse({});
    assert.equal(emptyUpdate.success, false);

    assert.equal(pm25LevelInfo(null).key, 'EXCELLENT');
    assert.equal(pm25LevelInfo(Number.NaN).key, 'EXCELLENT');

    const badWebhook = pm25MonitorInputSchema.safeParse({
        name: 'Bad Webhook',
        lat: 13.8,
        lon: 100.3,
        threshold: PM25_LIMITS.minThreshold,
        intervalMinutes: 15,
        channelId: CHANNEL_A,
        webhookUrl: 'ftp://example.com/hook',
    });
    assert.equal(badWebhook.success, false);

    const blankWebhook = pm25MonitorInputSchema.safeParse({
        name: 'Blank Webhook',
        lat: 13.8,
        lon: 100.3,
        threshold: PM25_LIMITS.maxThreshold,
        intervalMinutes: 60,
        channelId: CHANNEL_A,
        webhookUrl: '',
        stationId: '',
        mentionRoleId: '',
    });
    assert.equal(blankWebhook.success, true);
    assert.equal(blankWebhook.data.webhookUrl, null);
    assert.equal(blankWebhook.data.stationId, null);
    assert.equal(blankWebhook.data.mentionRoleId, null);
});

test('Alert state transitions apply hysteresis and customId round-trips safely', () => {
    assert.equal(computeNextAlertState('NORMAL', 37.4, 37.5), 'NORMAL');
    assert.equal(computeNextAlertState('NORMAL', 37.5, 37.5), 'ALERT');
    // Still in ALERT above 85% of 37.5 (= 31.875)
    assert.equal(computeNextAlertState('ALERT', 34.0, 37.5), 'ALERT');
    assert.equal(computeNextAlertState('ALERT', 31.0, 37.5), 'NORMAL');

    const cid = buildPm25SubCustomId(13.7563, 100.5018, '02t', 37.5);
    assert.deepEqual(parsePm25SubCustomId(cid), { lat: 13.7563, lon: 100.5018, stationId: '02t', threshold: 37.5 });
    assert.equal(parsePm25SubCustomId('other:button'), null);
});

test('Air4ThaiClient normalizes stations, computes nearest distance, and produces Thailand snapshot', async () => {
    const client = new Air4ThaiClient();
    client.fetchImpl = async () => ({
        ok: true,
        status: 200,
        async json() {
            return SAMPLE_AIR4THAI_RESPONSE;
        },
    });

    const { stations } = await client.getAllStations();
    assert.equal(stations.length, 3);
    assert.equal(stations[0].pm25, 48.2);
    assert.equal(stations[2].pm25, null); // -1 becomes null

    const nearest = await client.findNearest(13.7563, 100.5018, 50, 3);
    assert.equal(nearest.length, 1);
    assert.equal(nearest[0].stationId, '02t');
    assert.ok(nearest[0].distanceKm < 5);

    const snap = await client.getThailandSnapshot(5);
    assert.equal(snap.stationCount, 2);
    assert.equal(snap.overStandardCount, 1);
    assert.equal(snap.topPolluted[0].stationId, '02t');
    assert.equal(snap.topCleanest[0].stationId, '35t');
    assert.ok(haversineKm(13.7563, 100.5018, 18.8406, 98.9696) > 500);
});

test('Pm25ChartRenderer produces a valid PNG buffer', () => {
    const now = Date.now();
    const points = Array.from({ length: 12 }, (_, i) => ({
        time: new Date(now + i * 3600_000).toISOString(),
        pm25: 25 + i * 4,
        pm10: 40 + i * 5,
    }));
    const buf = renderPm25ForecastChart({
        locationName: 'กรุงเทพฯ',
        stationName: 'สถานีทดสอบ',
        currentPm25: 48.2,
        threshold: 37.5,
        points,
    });
    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.length > 5_000);
    // PNG magic header
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
});

test('Pm25Service lifecycle: create, alert transition, outgoing webhook, recovery, and DM subscription', async () => {
    const prisma = createPm25Prisma();
    const discord = createMockDiscord();
    const air4thai = new Air4ThaiClient();
    const openMeteo = new OpenMeteoAirClient();

    let currentStationPm25 = 20.0;
    air4thai.fetchImpl = async () => ({
        ok: true,
        status: 200,
        async json() {
            return {
                stations: [
                    {
                        stationID: '02t',
                        nameTH: 'ธนบุรี',
                        nameEN: 'Thon Buri',
                        areaTH: 'กรุงเทพฯ',
                        areaEN: 'Bangkok',
                        lat: '13.7328',
                        long: '100.4876',
                        AQILast: {
                            date: '2026-12-06',
                            time: '17:00',
                            PM25: { value: String(currentStationPm25), aqi: '80' },
                            PM10: { value: '50' },
                            AQI: { aqi: '80' },
                        },
                    },
                ],
            };
        },
    });
    openMeteo.fetchImpl = async () => ({
        ok: true,
        status: 200,
        async json() {
            const now = Date.now();
            return {
                current: { pm2_5: currentStationPm25, pm10: 50, us_aqi: 80, time: new Date(now).toISOString() },
                hourly: {
                    time: [new Date(now).toISOString(), new Date(now + 3600_000).toISOString()],
                    pm2_5: [currentStationPm25, currentStationPm25 + 5],
                    pm10: [50, 55],
                },
            };
        },
    });

    const webhooksCalled = [];
    const service = new Pm25Service(prisma, discord, air4thai, openMeteo);
    service.lookupImpl = async () => [{ address: '93.184.216.34', family: 4 }];
    service.fetchImpl = async (url, init) => {
        webhooksCalled.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 200 };
    };

    // Create monitor (initial reading = 20.0 -> NORMAL, no alert sent)
    const created = await service.create(GUILD_A, {
        name: 'บ้านธนบุรี',
        stationId: '02t',
        lat: 13.7328,
        lon: 100.4876,
        source: 'auto',
        threshold: 37.5,
        intervalMinutes: 30,
        channelId: CHANNEL_A,
        mentionRoleId: ROLE_A,
        webhookUrl: 'https://hooks.example.com/pm25',
        enabled: true,
    });
    assert.equal(created.lastPm25, 20);
    assert.equal(created.lastAlertState, 'NORMAL');
    assert.equal(discord.sentMessages.length, 0);

    // Spike above threshold -> triggers Discord alert + outgoing webhook!
    currentStationPm25 = 55.4;
    air4thai.clearCache();
    const afterSpike = await service.checkNow(GUILD_A, created.id);
    assert.equal(afterSpike.lastAlertState, 'ALERT');
    assert.equal(discord.sentMessages.length, 1);
    assert.equal(discord.sentMessages[0].payload.content, `<@&${ROLE_A}>`);
    assert.equal(webhooksCalled.length, 1);
    assert.equal(webhooksCalled[0].body.event, 'pm25.alert');
    assert.equal(webhooksCalled[0].body.reading.pm25, 55.4);

    // Drop below 85% hysteresis line -> triggers recovery notification + webhook
    currentStationPm25 = 24.0;
    air4thai.clearCache();
    const afterRecover = await service.checkNow(GUILD_A, created.id);
    assert.equal(afterRecover.lastAlertState, 'NORMAL');
    assert.equal(discord.sentMessages.length, 2);
    assert.equal(webhooksCalled.length, 2);
    assert.equal(webhooksCalled[1].body.event, 'pm25.recovered');

    // Toggle personal DM subscription and verify alert DM
    const subRes = await service.toggleUserSubscription({
        guildId: GUILD_A,
        userId: USER_A,
        locationName: 'บ้านธนบุรี',
        stationId: '02t',
        lat: 13.7328,
        lon: 100.4876,
        threshold: 37.5,
    });
    assert.equal(subRes.subscribed, true);

    currentStationPm25 = 62.0;
    air4thai.clearCache();
    await service.evaluateUserSubscription(prisma.subs[0]);
    assert.equal(discord.sentDms.length, 1);
    assert.equal(discord.sentDms[0].userId, USER_A);

    // Controller audit + detail check
    const controller = new Pm25Controller(service);
    const detail = await controller.detail(GUILD_A, String(created.id));
    assert.equal(detail.monitor.id, created.id);
    assert.ok(detail.series24h.length >= 3);
    assert.ok(detail.forecast24h.length >= 2);
});

test('Pm25MonitorTask only checks monitors for guilds with pm25-monitor plugin installed', async () => {
    const prisma = createPm25Prisma();
    const checkedIds = [];
    const fakeService = {
        async executeCheck(m) {
            checkedIds.push(m.id);
        },
        async evaluateUserSubscription() {},
        async pruneOldLogs() {
            return 0;
        },
    };
    const fakePlugins = {
        async isInstalled(guildId, pluginId) {
            return guildId === GUILD_A && pluginId === 'pm25-monitor';
        },
    };

    const past = new Date(Date.now() - 60_000);
    await prisma.pm25Monitor.create({
        data: { guildId: GUILD_A, name: 'Guild A', lat: 13.7, lon: 100.5, channelId: CHANNEL_A, nextCheckAt: past },
    });
    await prisma.pm25Monitor.create({
        data: { guildId: GUILD_B, name: 'Guild B', lat: 18.8, lon: 98.9, channelId: CHANNEL_A, nextCheckAt: past },
    });

    const task = new Pm25MonitorTask(prisma, fakeService, fakePlugins);
    await task.tick();
    assert.deepEqual(checkedIds, [1]);
});

test('Air4ThaiClient search, findById, and stale-while-error fallback work reliably', async () => {
    const client = new Air4ThaiClient();
    let shouldFail = false;
    client.fetchImpl = async () => {
        if (shouldFail) throw new Error('Network down');
        return {
            ok: true,
            status: 200,
            async json() {
                return SAMPLE_AIR4THAI_RESPONSE;
            },
        };
    };

    const byId = await client.findById('35t');
    assert.equal(byId?.nameEn, 'Chiang Mai City Hall');
    assert.equal(await client.findById('missing'), null);

    const hits = await client.search('เชียงใหม่', 5);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].stationId, '35t');
    assert.deepEqual(await client.search('   '), []);

    // Force refresh while upstream fails -> returns stale cache
    shouldFail = true;
    const stale = await client.getAllStations(true);
    assert.equal(stale.stations.length, 3);

    // Cold cache failure -> empty snapshot
    client.clearCache();
    const emptySnap = await client.getThailandSnapshot(5);
    assert.equal(emptySnap.stationCount, 0);
    assert.equal(emptySnap.avgPm25, null);
});

test('OpenMeteoAirClient caches air quality, sorts Thai places first, and handles errors', async () => {
    const client = new OpenMeteoAirClient();
    let calls = 0;
    const now = Date.now();
    client.fetchImpl = async (url) => {
        calls++;
        if (String(url).includes('geocoding-api')) {
            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        results: [
                            { name: 'Bangkok', admin1: 'Other', country: 'US', country_code: 'US', latitude: 30, longitude: -90 },
                            { name: 'กรุงเทพมหานคร', admin1: 'กรุงเทพฯ', country: 'Thailand', country_code: 'TH', latitude: 13.7563, longitude: 100.5018 },
                        ],
                    };
                },
            };
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    current: { pm2_5: 32.14, pm10: 54.6, us_aqi: 92, time: '2026-12-06T17:00' },
                    hourly: {
                        time: [new Date(now + 3600_000).toISOString(), new Date(now + 7200_000).toISOString()],
                        pm2_5: [33.5, 40.2],
                        pm10: [55, 60],
                    },
                };
            },
        };
    };

    const first = await client.fetchAirQuality(13.7563, 100.5018, 24);
    assert.equal(first?.current.pm25, 32.1);
    assert.equal(first?.forecast.length, 2);
    const second = await client.fetchAirQuality(13.7563, 100.5018, 1);
    assert.equal(second?.forecast.length, 1);
    assert.equal(calls, 1);

    const places = await client.searchPlaces('กรุงเทพ');
    assert.equal(places.length, 2);
    assert.equal(places[0].name, 'กรุงเทพมหานคร');
    assert.deepEqual(await client.searchPlaces('a'), []);

    client.clearCache();
    client.fetchImpl = async () => ({ ok: false, status: 500 });
    assert.equal(await client.fetchAirQuality(13.7563, 100.5018, 24), null);
    assert.deepEqual(await client.searchPlaces('Chiang Mai'), []);
});

test('Pm25Service CRUD, SSRF guard, Open-Meteo fallback, test alert, command report, and controller routes', async () => {
    const prisma = createPm25Prisma();
    const discord = createMockDiscord();
    const air4thai = new Air4ThaiClient();
    const openMeteo = new OpenMeteoAirClient();

    air4thai.fetchImpl = async () => ({
        ok: true,
        status: 200,
        async json() {
            return SAMPLE_AIR4THAI_RESPONSE;
        },
    });
    openMeteo.fetchImpl = async (url) => {
        if (String(url).includes('geocoding-api')) {
            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        results: [{ name: 'เชียงใหม่', admin1: 'เชียงใหม่', country: 'Thailand', country_code: 'TH', latitude: 18.8406, longitude: 98.9696 }],
                    };
                },
            };
        }
        const now = Date.now();
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    current: { pm2_5: 41.2, pm10: 61.0, us_aqi: 112, time: new Date(now).toISOString() },
                    hourly: {
                        time: [new Date(now + 3600_000).toISOString(), new Date(now + 7200_000).toISOString()],
                        pm2_5: [41.2, 46.8],
                        pm10: [61, 65],
                    },
                };
            },
        };
    };

    const service = new Pm25Service(prisma, discord, air4thai, openMeteo);
    service.lookupImpl = async (host) => (host === 'internal.local' ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]);
    service.fetchImpl = async () => ({ ok: true, status: 200 });

    // SSRF guard blocks private/loopback webhook URLs
    await assert.rejects(
        () =>
            service.create(GUILD_A, {
                name: 'Blocked',
                lat: 13.75,
                lon: 100.5,
                source: 'auto',
                threshold: 37.5,
                intervalMinutes: 30,
                channelId: CHANNEL_A,
                webhookUrl: 'http://internal.local/hook',
                enabled: true,
            }),
        /127\.0\.0\.1|private|ไม่อนุญาต|local/i,
    );

    const controller = new Pm25Controller(service);
    const audit = {};
    const created = await controller.create(
        GUILD_A,
        {
            name: 'เชียงใหม่ OpenMeteo',
            lat: 18.8406,
            lon: 98.9696,
            source: 'openmeteo',
            threshold: 37.5,
            intervalMinutes: 30,
            channelId: CHANNEL_A,
            webhookUrl: 'https://hooks.example.com/pm25',
            enabled: true,
        },
        audit,
    );
    assert.equal(audit.targetId, created.id);
    assert.equal(created.lastSource, 'openmeteo');

    const overview = await controller.list(GUILD_A);
    assert.equal(overview.summary.totalMonitors, 1);
    assert.equal(overview.thailand.stationCount, 2);

    const stations = await controller.stations();
    assert.equal(stations.stations.length, 3);

    const matches = await controller.search('เชียงใหม่');
    assert.ok(matches.length >= 1);

    const updated = await controller.update(GUILD_A, String(created.id), { name: 'เชียงใหม่ อัปเดต', threshold: 50 }, {});
    assert.equal(updated.name, 'เชียงใหม่ อัปเดต');
    assert.equal(updated.threshold, 50);

    const updatedPost = await controller.updatePost(GUILD_A, String(created.id), { enabled: false }, {});
    assert.equal(updatedPost.enabled, false);

    const checked = await controller.checkNow(GUILD_A, String(created.id), {});
    assert.equal(checked.id, created.id);

    const testRes = await controller.testAlert(GUILD_A, String(created.id), {});
    assert.equal(testRes.discordSent, true);
    assert.equal(testRes.webhookSent, true);

    const headers = {};
    let sentPng = null;
    await controller.chart(GUILD_A, String(created.id), {
        setHeader(k, v) {
            headers[k] = v;
        },
        send(buf) {
            sentPng = buf;
        },
    });
    assert.equal(headers['Content-Type'], 'image/png');
    assert.ok(Buffer.isBuffer(sentPng));

    // Command report (with query and fallback)
    const report = await service.buildCommandReport(GUILD_A, 'เชียงใหม่', USER_A);
    assert.ok(report);
    assert.equal(report.embeds.length, 1);
    assert.equal(report.components.length, 1);

    const defaultReport = await service.buildCommandReport(GUILD_A, null, USER_A);
    assert.ok(defaultReport);

    // Prune old reading logs
    prisma.logs.push({
        id: 999,
        monitorId: created.id,
        pm25: 25,
        pm10: null,
        aqi: null,
        source: 'openmeteo',
        stationName: null,
        checkedAt: new Date(Date.now() - (PM25_LIMITS.retentionHours + 24) * 3600_000),
    });
    const pruned = await service.pruneOldLogs();
    assert.equal(pruned, 1);

    const delRes = await controller.remove(GUILD_A, String(created.id), {});
    assert.deepEqual(delRes, { success: true });
    await assert.rejects(() => controller.removePost(GUILD_A, String(created.id), {}));
});

test('Pm25Command and Pm25InteractionListener enforce plugin gate, cooldown, and DM subscription toggle', async () => {
    let reportResult = { embeds: [{ title: 'report' }], files: [], components: [] };
    const fakeService = {
        async buildCommandReport() {
            return reportResult;
        },
        async toggleUserSubscription(params) {
            return { subscribed: true, locationName: params.locationName, threshold: params.threshold };
        },
    };
    let installed = false;
    const fakePlugins = {
        async isInstalled() {
            return installed;
        },
    };

    const command = new Pm25Command(fakeService, fakePlugins);
    const replies = [];
    const edits = [];
    const makeInteraction = (location = null) => ({
        guildId: GUILD_A,
        user: { id: USER_A },
        options: { getString: () => location },
        async reply(payload) {
            replies.push(payload);
        },
        async deferReply() {},
        async editReply(payload) {
            edits.push(payload);
        },
    });

    // Plugin not installed -> ephemeral warning
    await command.execute(makeInteraction('กรุงเทพ'));
    assert.equal(replies.length, 1);

    // Installed -> returns report, then immediate second call hits cooldown
    installed = true;
    await command.execute(makeInteraction('กรุงเทพ'));
    assert.equal(edits.length, 1);
    assert.deepEqual(edits[0].embeds, reportResult.embeds);

    await command.execute(makeInteraction('กรุงเทพ'));
    assert.equal(replies.length, 2);
    assert.match(replies[1].content, /\/pm25/);

    // Missing location report
    const command2 = new Pm25Command(fakeService, fakePlugins);
    reportResult = null;
    await command2.execute(makeInteraction('ไม่มีสถานที่นี้'));
    assert.match(edits[1].content, /ไม่พบพื้นที่/);

    // Button interaction listener
    const listener = new Pm25InteractionListener(fakeService, fakePlugins);
    const btnReplies = [];
    const customId = buildPm25SubCustomId(13.7563, 100.5018, '02t', 37.5);
    await listener.onInteraction({
        isButton: () => true,
        customId,
        guildId: GUILD_A,
        user: { id: USER_A },
        message: { embeds: [{ title: '🟠 รายงานฝุ่น PM2.5 · ธนบุรี' }] },
        async reply(payload) {
            btnReplies.push(payload);
        },
    });
    assert.equal(btnReplies.length, 1);
    assert.match(btnReplies[0].content, /ธนบุรี/);

    // Non-button and non-pm25 interactions are ignored
    await listener.onInteraction({ isButton: () => false });
    await listener.onInteraction({ isButton: () => true, customId: 'other:id' });
    assert.equal(btnReplies.length, 1);

    // DM button interaction rejected
    await listener.onInteraction({
        isButton: () => true,
        customId,
        guildId: null,
        user: { id: USER_A },
        message: { embeds: [] },
        async reply(payload) {
            btnReplies.push(payload);
        },
    });
    assert.equal(btnReplies.length, 2);
    assert.match(btnReplies[1].content, /เฉพาะในเซิร์ฟเวอร์/);

    // Plugin disabled + toggle error paths on listener
    installed = false;
    await listener.onInteraction({
        isButton: () => true,
        customId,
        guildId: GUILD_A,
        user: { id: USER_A },
        message: { embeds: [] },
        async reply(payload) {
            btnReplies.push(payload);
        },
    });
    assert.equal(btnReplies.length, 3);

    installed = true;
    const failingListener = new Pm25InteractionListener(
        {
            async toggleUserSubscription() {
                throw new Error('limit reached');
            },
        },
        fakePlugins,
    );
    await failingListener.onInteraction({
        isButton: () => true,
        customId,
        guildId: GUILD_A,
        user: { id: USER_A },
        message: { embeds: [] },
        async reply(payload) {
            btnReplies.push(payload);
        },
    });
    assert.equal(btnReplies.length, 4);
    assert.match(btnReplies[3].content, /limit reached/);

    // Command error fallback path
    const errorCommand = new Pm25Command(
        {
            async buildCommandReport() {
                throw new Error('upstream boom');
            },
        },
        fakePlugins,
    );
    await errorCommand.execute(makeInteraction('กรุงเทพ'));
    assert.match(edits[2].content, /ไม่สำเร็จ/);
});

test('PM2.5 edge cases: chart empty fallback, Air4Thai TLS extra-CA loader, monitor limits, DM recovery & task errors', async () => {
    // Audit labels for PM2.5 actions
    assert.match(auditLabel('pm25.monitor_create'), /PM2\.5/);
    assert.match(auditLabel('pm25.unknown_action'), /PM2\.5/);

    // Chart renderer fallback with empty forecast points & no station name
    const emptyChart = renderPm25ForecastChart({
        locationName: 'พื้นที่ทดสอบ',
        stationName: null,
        currentPm25: null,
        threshold: 37.5,
        points: [],
    });
    assert.ok(Buffer.isBuffer(emptyChart) && emptyChart.length > 1_000);

    // Air4ThaiClient normalization edge cases & HTTPS extra-CA retry branch (rejects bogus PEMs by default; accepts verified intermediates)
    const a4tUntrusted = new Air4ThaiClient();
    a4tUntrusted.fetchImpl = async (url) => {
        const parsedUrl = url instanceof URL ? url : new URL(String(url));
        const host = parsedUrl.hostname;
        if (host === 'letsencrypt.org' || host.endsWith('.letsencrypt.org')) {
            return {
                ok: true,
                status: 200,
                async text() {
                    return '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
                },
            };
        }
        const err = new Error('TLS leaf error');
        err.cause = { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' };
        throw err;
    };
    const untrustedRes = await a4tUntrusted.getAllStations();
    assert.equal(untrustedRes.stations.length, 0);

    const a4t = new Air4ThaiClient();
    let extraCaCalledWith = null;
    a4t.verifyExtraCaPems = (pems) => pems;
    a4t.fetchWithExtraCa = async (url, extraCa) => {
        extraCaCalledWith = { url, count: extraCa.length };
        return {
            stations: [
                { stationID: '', lat: '13.7', long: '100.5' },
                { stationID: 'zero', lat: '0', long: '0' },
                {
                    stationID: 'ok1',
                    nameTH: 'ทดสอบ',
                    lat: '13.75',
                    long: '100.50',
                    AQILast: { date: 'bad-date', time: 'bad', PM25: { value: 'N/A' }, PM10: { value: '-' } },
                },
            ],
        };
    };
    a4t.fetchImpl = async (url) => {
        const parsedUrl = url instanceof URL ? url : new URL(String(url));
        const host = parsedUrl.hostname;
        if (host === 'letsencrypt.org' || host.endsWith('.letsencrypt.org')) {
            return {
                ok: true,
                status: 200,
                async text() {
                    return '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
                },
            };
        }
        const err = new Error('TLS leaf error');
        err.cause = { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' };
        throw err;
    };
    const tlsRes = await a4t.getAllStations();
    assert.equal(extraCaCalledWith?.count, 2);
    assert.equal(tlsRes.stations.length, 1);
    assert.equal(tlsRes.stations[0].pm25, null);
    assert.equal(tlsRes.stations[0].updatedAt, null);

    // Pm25Service edge cases: unsendable channel, max monitors, null reading, webhook failure, DM unsubscribe & recovery
    const prisma = createPm25Prisma();
    const discord = createMockDiscord();
    const air4thai = new Air4ThaiClient();
    const openMeteo = new OpenMeteoAirClient();
    air4thai.fetchImpl = async () => ({ ok: false, status: 503 });
    openMeteo.fetchImpl = async () => ({ ok: false, status: 503 });

    const service = new Pm25Service(prisma, discord, air4thai, openMeteo);
    service.lookupImpl = async () => [{ address: '93.184.216.34', family: 4 }];
    service.fetchImpl = async () => {
        throw new Error('webhook timeout');
    };

    // Invalid (unsendable) channel rejected on create
    discord.fetchGuildChannel = async () => ({ id: CHANNEL_A, isSendable: () => false });
    await assert.rejects(
        () =>
            service.create(GUILD_A, {
                name: 'NoSend',
                lat: 13.7,
                lon: 100.5,
                source: 'auto',
                threshold: 37.5,
                intervalMinutes: 30,
                channelId: CHANNEL_A,
                enabled: true,
            }),
        /ไม่พบห้องแจ้งเตือน|ไม่สามารถส่งข้อความ/,
    );

    // Restore sendable channel; create succeeds even when both upstream APIs fail (null reading)
    discord.fetchGuildChannel = async (guildId, channelId) => ({
        id: channelId,
        guildId,
        isSendable: () => true,
        async send(payload) {
            discord.sentMessages.push({ guildId, channelId, payload });
        },
    });
    const m1 = await service.create(GUILD_A, {
        name: 'Offline Test',
        lat: 13.7,
        lon: 100.5,
        source: 'auto',
        threshold: 37.5,
        intervalMinutes: 30,
        channelId: CHANNEL_A,
        webhookUrl: 'https://hooks.example.com/fail',
        enabled: true,
    });
    assert.equal(m1.lastPm25, null);

    // Test alert when webhook fails and discord is not ready
    discord.ready = false;
    const failedAlert = await service.sendTestAlert(GUILD_A, m1.id);
    assert.equal(failedAlert.discordSent, false);
    assert.equal(failedAlert.webhookSent, false);
    discord.ready = true;

    // Unknown location or upstream down returns null command report
    assert.equal(await service.buildCommandReport(GUILD_A, 'ไม่พบแน่นอน', USER_A), null);
    assert.equal(await service.buildCommandReport(GUILD_A, null, USER_A), null);

    // Max monitors per guild enforcement
    for (let i = 1; i < PM25_LIMITS.maxMonitorsPerGuild; i++) {
        await prisma.pm25Monitor.create({
            data: { guildId: GUILD_A, name: `M${i}`, lat: 13.7, lon: 100.5, channelId: CHANNEL_A },
        });
    }
    await assert.rejects(
        () =>
            service.create(GUILD_A, {
                name: 'Overflow',
                lat: 13.7,
                lon: 100.5,
                source: 'auto',
                threshold: 37.5,
                intervalMinutes: 30,
                channelId: CHANNEL_A,
                enabled: true,
            }),
        /สูงสุด/,
    );

    // Personal DM subscriptions: max 5 limit, unsubscribe toggle, and recovery DM
    for (let i = 0; i < 5; i++) {
        const res = await service.toggleUserSubscription({
            guildId: GUILD_A,
            userId: USER_A,
            locationName: `จุดที่ ${i}`,
            stationId: null,
            lat: 13.0 + i * 0.1,
            lon: 100.0 + i * 0.1,
            threshold: 37.5,
        });
        assert.equal(res.subscribed, true);
    }
    await assert.rejects(
        () =>
            service.toggleUserSubscription({
                guildId: GUILD_A,
                userId: USER_A,
                locationName: 'จุดที่ 6',
                stationId: null,
                lat: 14.0,
                lon: 101.0,
                threshold: 37.5,
            }),
        /สูงสุด 5 พื้นที่/,
    );
    const unsub = await service.toggleUserSubscription({
        guildId: GUILD_A,
        userId: USER_A,
        locationName: 'จุดที่ 0',
        stationId: null,
        lat: 13.0,
        lon: 100.0,
        threshold: 37.5,
    });
    assert.equal(unsub.subscribed, false);

    // Recovery DM when alert state drops back to NORMAL
    const sub = prisma.subs[0];
    sub.lastAlertState = 'ALERT';
    openMeteo.fetchImpl = async () => ({
        ok: true,
        status: 200,
        async json() {
            return { current: { pm2_5: 18.0, pm10: 30, us_aqi: 45, time: '2026-12-06T17:00' }, hourly: { time: [], pm2_5: [], pm10: [] } };
        },
    });
    openMeteo.clearCache();
    await service.evaluateUserSubscription(sub);
    assert.equal(discord.sentDms.length, 1);
    // Re-evaluating at same NORMAL value sends no duplicate DM
    await service.evaluateUserSubscription({ ...sub, lastAlertState: 'NORMAL' });
    assert.equal(discord.sentDms.length, 1);

    // Pm25MonitorTask handles errors in executeCheck & evaluateUserSubscription gracefully
    const errPrisma = createPm25Prisma();
    const past = new Date(Date.now() - 60_000);
    await errPrisma.pm25Monitor.create({
        data: { guildId: GUILD_A, name: 'ErrM', lat: 13.7, lon: 100.5, channelId: CHANNEL_A, nextCheckAt: past },
    });
    errPrisma.subs.push({
        id: 1,
        guildId: GUILD_A,
        userId: USER_A,
        locationName: 'ErrSub',
        stationId: null,
        lat: 13.7,
        lon: 100.5,
        threshold: 37.5,
        lastAlertState: 'NORMAL',
        enabled: true,
    });
    let subEvaluated = 0;
    const errTask = new Pm25MonitorTask(errPrisma, {
        async executeCheck() {
            throw new Error('check failed');
        },
        async evaluateUserSubscription() {
            subEvaluated++;
            throw new Error('sub failed');
        },
        async pruneOldLogs() {
            return 0;
        },
    });
    await errTask.tick();
    assert.equal(subEvaluated, 1);
});

test('PM2.5 v5.0 hardening: rejects empty coords, prevents worker starvation, coalesces concurrent checks, resets alert state on move, auto-disables 50007 DM', async () => {
    // 1) Empty string / null / boolean lat & lon must not coerce to Null Island (0, 0)
    assert.equal(
        pm25MonitorInputSchema.safeParse({ name: 'Bad', lat: '', lon: '100.5', channelId: CHANNEL_A }).success,
        false,
    );
    assert.equal(
        pm25MonitorInputSchema.safeParse({ name: 'Bad', lat: null, lon: false, channelId: CHANNEL_A }).success,
        false,
    );

    // 2) Worker starvation prevention: 60 overdue monitors in uninstalled guild must not starve active guild
    const starvPrisma = createPm25Prisma();
    const veryOld = new Date(Date.now() - 3600_000);
    const recentDue = new Date(Date.now() - 10_000);
    for (let i = 0; i < 60; i++) {
        await starvPrisma.pm25Monitor.create({
            data: { guildId: GUILD_B, name: `Uninstalled ${i}`, lat: 13.7, lon: 100.5, channelId: CHANNEL_A, nextCheckAt: veryOld },
        });
    }
    await starvPrisma.pm25Monitor.create({
        data: { guildId: GUILD_A, name: 'Active Guild', lat: 13.75, lon: 100.5, channelId: CHANNEL_A, nextCheckAt: recentDue },
    });
    const checkedIds = [];
    const starvTask = new Pm25MonitorTask(
        starvPrisma,
        {
            async executeCheck(m) {
                checkedIds.push(m.guildId);
            },
            async evaluateUserSubscription() {},
            async pruneOldLogs() {
                return 0;
            },
        },
        {
            async getInstalledGuildIds() {
                return [GUILD_A];
            },
            async isInstalled(gid) {
                return gid === GUILD_A;
            },
        },
    );
    await starvTask.tick();
    assert.deepEqual(checkedIds, [GUILD_A]);

    // 3) Concurrent executeCheck coalesces into one reading log and one alert
    const prisma = createPm25Prisma();
    const discord = createMockDiscord();
    const air4thai = new Air4ThaiClient();
    const openMeteo = new OpenMeteoAirClient();
    air4thai.fetchImpl = async () => ({
        ok: true,
        status: 200,
        async json() {
            await new Promise((r) => setTimeout(r, 20));
            return {
                stations: [
                    {
                        stationID: 's1',
                        nameTH: 'สถานีทดสอบ',
                        lat: '13.75',
                        long: '100.50',
                        AQILast: { date: '2026-12-06', time: '17:00', PM25: { value: '55.0' }, AQI: { aqi: '120' } },
                    },
                ],
            };
        },
    });
    openMeteo.fetchImpl = async () => ({ ok: false, status: 503 });
    const service = new Pm25Service(prisma, discord, air4thai, openMeteo);
    const m = await prisma.pm25Monitor.create({
        data: { guildId: GUILD_A, name: 'RaceTest', lat: 13.75, lon: 100.5, threshold: 37.5, channelId: CHANNEL_A },
    });
    await Promise.all([service.executeCheck(m), service.executeCheck(m)]);
    assert.equal(prisma.logs.length, 1);
    assert.equal(discord.sentMessages.length, 1);

    // 4) update() moving location resets stale lastAlertState & lastPm25
    const moved = await service.update(GUILD_A, m.id, { lat: 18.7883, lon: 98.9853 });
    assert.equal(moved.lastAlertState, 'NORMAL');
    assert.equal(moved.lastPm25, null);

    // 5) evaluateUserSubscription auto-disables subscription on Discord code 50007
    const sub = await prisma.pm25UserSubscription.upsert({
        where: { guildId_userId_locationName: { guildId: GUILD_A, userId: USER_A, locationName: 'BlockedDM' } },
        create: { guildId: GUILD_A, userId: USER_A, locationName: 'BlockedDM', stationId: 's1', lat: 13.75, lon: 100.5, threshold: 37.5, enabled: true },
        update: {},
    });
    discord.client.users.fetch = async () => ({
        async send() {
            const err = new Error('Cannot send messages to this user');
            err.code = 50007;
            throw err;
        },
    });
    await service.evaluateUserSubscription(sub);
    assert.equal(prisma.subs.find((s) => s.id === sub.id).enabled, false);
});

test('Air4ThaiClient TLS extra-CA verification, fetchWithExtraCa error paths, and failure backoff', async (t) => {
    const tls = require('node:tls');
    const https = require('node:https');
    const { EventEmitter } = require('node:events');
    const { X509Certificate } = require('node:crypto');

    // 1) filterTrustedIntermediatePems: accepts valid CA chaining to trusted root, rejects garbage/oversized/untrusted/expired
    const nowMs = Date.now();
    const validRoots = tls.rootCertificates.filter((pem) => {
        try {
            const c = new X509Certificate(pem);
            return c.ca && Date.parse(c.validFrom) <= nowMs && Date.parse(c.validTo) > nowMs + 86_400_000;
        } catch {
            return false;
        }
    });
    const firstRootPem = validRoots[0];
    const firstRootCert = new X509Certificate(firstRootPem);
    const secondRootPem = validRoots[1];
    assert.deepEqual(filterTrustedIntermediatePems([firstRootPem], [firstRootCert]), [firstRootPem]);
    assert.deepEqual(filterTrustedIntermediatePems([firstRootPem]), [firstRootPem]); // exercises getSystemRootCerts() + cache
    assert.deepEqual(
        filterTrustedIntermediatePems([
            'not-a-cert',
            'x'.repeat(20_000),
            secondRootPem,
        ], [firstRootCert]),
        [],
    );

    // 2) TLS error fallback -> loadExtraCaPems -> fetchWithExtraCa (success, HTTP 500, invalid JSON, oversize, timeout)
    const makeFakeHttpsGet = (behavior) =>
        t.mock.method(https, 'get', (_url, _opts, cb) => {
            const req = new EventEmitter();
            req.destroy = (err) => {
                if (err) queueMicrotask(() => req.emit('error', err));
            };
            queueMicrotask(() => {
                if (behavior === 'timeout') {
                    req.emit('timeout');
                    return;
                }
                const res = new EventEmitter();
                res.statusCode = behavior === 'http500' ? 500 : 200;
                res.resume = () => {};
                res.destroy = (err) => {
                    if (err) queueMicrotask(() => res.emit('error', err));
                };
                cb(res);
                if (behavior === 'http500') return;
                if (behavior === 'oversize') {
                    res.emit('data', Buffer.alloc(10 * 1024 * 1024 + 10));
                    return;
                }
                if (behavior === 'badjson') {
                    res.emit('data', Buffer.from('{bad-json'));
                    res.emit('end');
                    return;
                }
                res.emit('data', Buffer.from(JSON.stringify(SAMPLE_AIR4THAI_RESPONSE)));
                res.emit('end');
            });
            return req;
        });

    const client = new Air4ThaiClient();
    client.verifyExtraCaPems = (pems) => pems;
    let pemCalls = 0;
    const tlsErr = Object.assign(new Error('unable to verify leaf'), { cause: { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' } });
    client.fetchImpl = async (url) => {
        if (new URL(String(url)).hostname === 'letsencrypt.org') {
            pemCalls++;
            if (pemCalls === 1) return { ok: false, status: 404, text: async () => '' };
            return { ok: true, status: 200, text: async () => firstRootPem };
        }
        throw tlsErr;
    };

    const okMock = makeFakeHttpsGet('ok');
    const first = await client.getAllStations(true);
    assert.equal(first.stations.length, 3);
    assert.equal(okMock.mock.callCount(), 1);
    okMock.mock.restore();

    // Cached extraCaPems reused on subsequent fallback, and error paths fall back to stale cache + trigger backoff
    for (const mode of ['http500', 'badjson', 'oversize', 'timeout']) {
        const m = makeFakeHttpsGet(mode);
        const res = await client.getAllStations(true);
        assert.equal(res.stations.length, 3); // stale-while-error
        m.mock.restore();
    }

    // Backoff prevents refetching immediately when cached entry is expired
    client.cached.fetchedAt = Date.now() - 20 * 60 * 1000;
    let fetchCountDuringBackoff = 0;
    client.fetchImpl = async () => {
        fetchCountDuringBackoff++;
        throw new Error('should not be called');
    };
    const duringBackoff = await client.getAllStations(false);
    assert.equal(duringBackoff.stations.length, 3);
    assert.equal(fetchCountDuringBackoff, 0);
});

test('Pm25Service channel permission validation, long chart labels, OpenMeteo LRU cap, and Pm25MonitorTask onGuildLeave', async () => {
    // 1) assertValidAlertChannel rejects missing required Discord permissions & voice channels
    const prisma = createPm25Prisma();
    const air4thai = new Air4ThaiClient();
    const openMeteo = new OpenMeteoAirClient();
    air4thai.fetchImpl = async () => ({ ok: true, status: 200, json: async () => SAMPLE_AIR4THAI_RESPONSE });
    openMeteo.fetchImpl = async () => ({ ok: false, status: 503 });

    const missingPermDiscord = {
        ready: true,
        async fetchGuildChannel() {
            return {
                id: CHANNEL_A,
                isSendable: () => true,
                isVoiceBased: () => false,
                guild: { members: { me: { id: 'bot' } } },
                permissionsFor: () => ({ has: () => false }),
            };
        },
    };
    const svcMissingPerm = new Pm25Service(prisma, missingPermDiscord, air4thai, openMeteo);
    await assert.rejects(
        () =>
            svcMissingPerm.create(GUILD_A, {
                name: 'NoPerm',
                lat: 13.75,
                lon: 100.5,
                channelId: CHANNEL_A,
                threshold: 37.5,
                intervalMinutes: 30,
                source: 'auto',
            }),
        (err) => err.getStatus?.() === 400,
    );

    // 2) Chart renderer truncates very long location & station names cleanly
    const now = Date.now();
    const points = Array.from({ length: 6 }, (_, i) => ({
        time: new Date(now + i * 3600_000).toISOString(),
        pm25: 30 + i * 5,
        pm10: 50,
    }));
    const buf = renderPm25ForecastChart({
        locationName: 'สถานีตรวจวัดคุณภาพอากาศชื่อยาวมากกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกกก',
        stationName: 'มหาวิทยาลัยเทคโนโลยีและการตรวจวัดคุณภาพอากาศแห่งประเทศไทย เขตพื้นที่พิเศษกรุงเทพมหานครและปริมณฑล',
        currentPm25: 55.2,
        threshold: 37.5,
        points,
    });
    assert.ok(Buffer.isBuffer(buf) && buf[0] === 0x89);

    // 3) Pm25MonitorTask onGuildLeave disables monitors & user subscriptions for departed guild
    const leavePrisma = createPm25Prisma();
    await leavePrisma.pm25Monitor.create({
        data: { guildId: GUILD_A, name: 'M1', lat: 13.75, lon: 100.5, channelId: CHANNEL_A, enabled: true },
    });
    await leavePrisma.pm25UserSubscription.upsert({
        where: { guildId_userId_locationName: { guildId: GUILD_A, userId: USER_A, locationName: 'Loc' } },
        create: { guildId: GUILD_A, userId: USER_A, locationName: 'Loc', lat: 13.75, lon: 100.5, threshold: 37.5, enabled: true },
        update: {},
    });
    const leaveSvc = new Pm25Service(leavePrisma, createMockDiscord(), air4thai, openMeteo);
    const leaveTask = new Pm25MonitorTask(leavePrisma, leaveSvc);
    await leaveTask.onGuildLeave({ id: GUILD_A, available: false });
    assert.equal(leavePrisma.monitors[0].enabled, true);
    await leaveTask.onGuildLeave({ id: GUILD_A, available: true });
    assert.equal(leavePrisma.monitors[0].enabled, false);
    assert.equal(leavePrisma.subs[0].enabled, false);
});
