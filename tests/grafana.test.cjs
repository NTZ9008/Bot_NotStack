const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');

const { GrafanaModule } = require('../apps/backend/dist/grafana/grafana.module');
const { UpdateGrafanaSettingsDto, GrafanaStatsQueryDto } = require('../apps/backend/dist/grafana/dto/grafana-settings.dto');
const { GrafanaSettingsController } = require('../apps/backend/dist/grafana/grafana-settings.controller');
const { GrafanaWebhookController } = require('../apps/backend/dist/grafana/grafana-webhook.controller');
const { GrafanaService } = require('../apps/backend/dist/grafana/grafana.service');

function makeConfig(values = {}) {
    return {
        get: (key) => values[key],
    };
}

function mockRes() {
    const out = { statusCode: 200, body: undefined };
    return {
        out,
        sendStatus(code) {
            out.statusCode = code;
            return this;
        },
        status(code) {
            out.statusCode = code;
            return this;
        },
        json(payload) {
            out.body = payload;
            return this;
        },
    };
}

test('GrafanaModule and DTOs validate settings and stats query', () => {
    assert.ok(GrafanaModule);
    assert.ok(UpdateGrafanaSettingsDto.schema);
    assert.ok(GrafanaStatsQueryDto.schema);

    assert.equal(GrafanaStatsQueryDto.schema.parse({}).days, 7);
    assert.equal(GrafanaStatsQueryDto.schema.parse({ days: '14' }).days, 14);
    assert.equal(GrafanaStatsQueryDto.schema.safeParse({ days: 99 }).success, false);
    assert.equal(
        UpdateGrafanaSettingsDto.schema.safeParse({ defaultChannelId: '12345678901234567', labelChannels: { 'env:prod': '12345678901234567' } }).success,
        true,
    );
});

test('GrafanaService auth verification, settings read/update/rotate, alert routing, stats, and health', async () => {
    const store = new Map();
    const sent = [];
    const recordedStats = [];
    const botConfig = {
        get: async (gid, key) => store.get(`${gid}:${key}`) ?? null,
        set: async (gid, key, val) => store.set(`${gid}:${key}`, val),
    };
    const discord = {
        ready: true,
        homeGuildId: '100000000000000001',
        fetchGuildChannel: async (_gid, cid) => {
            if (cid === 'ch-default' || cid === 'ch-prod' || cid === 'ch-crit') {
                return {
                    id: cid,
                    name: cid,
                    isSendable: () => true,
                    send: async (payload) => sent.push({ cid, payload }),
                };
            }
            return null;
        },
    };
    const prisma = {
        prNotification: {
            createMany: async ({ data }) => recordedStats.push(...data),
        },
        $queryRaw: async () => [
            { day: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }), kind: 'grafana_firing', total: 3n },
            { day: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }), kind: 'grafana_resolved', total: 1n },
            { day: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }), kind: 'grafana_sent', total: 4n },
        ],
    };

    const service = new GrafanaService(
        makeConfig({
            GRAFANA_API_URL: 'https://grafana.example.com/',
            GRAFANA_API_TOKEN: 'api-tok',
            GRAFANA_WEBHOOK_SECRET: 'legacy-secret',
            GRAFANA_DISCORD_CHANNEL_ID: 'ch-default',
        }),
        discord,
        botConfig,
        prisma,
    );

    assert.equal(service.homeGuildId, '100000000000000001');

    // Home guild falls back to legacy webhook secret; other guild does not
    assert.equal(await service.verifyWebhookAuthorization('100000000000000001', 'Bearer legacy-secret'), true);
    assert.equal(await service.verifyWebhookAuthorization('100000000000000001', 'Bearer wrong-secret!'), false);
    assert.equal(await service.verifyWebhookAuthorization('200000000000000002', 'Bearer legacy-secret'), false);

    // readSettings auto-rotates secret on new guild
    const initial = await service.readSettings('200000000000000002');
    assert.equal(initial.webhookSecret.length, 64);
    assert.equal(await service.verifyWebhookAuthorization('200000000000000002', `Bearer ${initial.webhookSecret}`), true);

    // updateSettings validates label keys & guild channels
    await assert.rejects(
        service.updateSettings('200000000000000002', { defaultChannelId: 'ch-default', labelChannels: { badkey: 'ch-prod' } }),
        /Invalid Grafana label mapping key/,
    );
    await assert.rejects(
        service.updateSettings('200000000000000002', { defaultChannelId: 'unknown-ch', labelChannels: {} }),
        /Default channel does not belong to this guild/,
    );

    const updated = await service.updateSettings('200000000000000002', {
        defaultChannelId: 'ch-default',
        labelChannels: { 'env:prod': 'ch-prod', 'severity:critical': 'ch-crit' },
    });
    assert.equal(updated.defaultChannelId, 'ch-default');
    assert.deepEqual(updated.labelChannels, { 'env:prod': 'ch-prod', 'severity:critical': 'ch-crit' });

    // Alert routing: env takes priority over severity, then default
    await service.sendAlert('200000000000000002', {
        status: 'firing',
        externalURL: 'javascript:alert(1)',
        alerts: Array.from({ length: 7 }, (_, i) => ({
            status: 'firing',
            labels: { alertname: `Alert ${i}`, env: 'prod', severity: 'critical' },
            annotations: { summary: `Summary ${i}` },
            dashboardURL: 'https://grafana.example.com/d/1',
        })),
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].cid, 'ch-prod');
    const embedJson = sent[0].payload.embeds[0].toJSON();
    assert.equal(embedJson.url, undefined, 'unsafe javascript: URL must be stripped');
    assert.match(embedJson.footer.text, /2 additional alerts omitted/);
    assert.equal(recordedStats.length, 2);

    // sendTest delivers resolved test embed to default channel
    await service.sendTest('200000000000000002');
    assert.equal(sent.length, 2);
    assert.equal(sent[1].cid, 'ch-default');

    // readStats aggregates bigint counts into daily buckets
    const stats = await service.readStats('200000000000000002', 7);
    assert.equal(stats.totals.sent, 4);
    assert.equal(stats.totals.firing, 3);
    assert.equal(stats.totals.resolved, 1);

    // getHealth mocks fetch
    const origFetch = globalThis.fetch;
    try {
        globalThis.fetch = async () =>
            new Response(JSON.stringify({ version: '11.2.0', commit: 'abc123' }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            });
        const health = await service.getHealth();
        assert.deepEqual(health, { status: 'ok', version: '11.2.0', commit: 'abc123' });
    } finally {
        globalThis.fetch = origFetch;
    }

    // Settings controller delegation
    const settingsCtrl = new GrafanaSettingsController(service);
    assert.equal((await settingsCtrl.readSettings('200000000000000002')).defaultChannelId, 'ch-default');
    assert.equal((await settingsCtrl.rotateSecret('200000000000000002')).success, true);
    assert.equal((await settingsCtrl.readStats('200000000000000002', { days: 7 })).totals.sent, 4);
    assert.equal((await settingsCtrl.sendTest('200000000000000002')).success, true);
});

test('GrafanaWebhookController validates guildId, auth, JSON body, Alertmanager shape, and delivery errors', async () => {
    let authorized = true;
    let shouldFailDelivery = false;
    const delivered = [];
    const loggedErrors = [];

    const ctrl = new GrafanaWebhookController(
        {
            homeGuildId: '100000000000000001',
            verifyWebhookAuthorization: async () => authorized,
            sendAlert: async (gid, payload) => {
                if (shouldFailDelivery) throw new Error('discord offline');
                delivered.push({ gid, payload });
            },
            logDeliveryError: (err) => loggedErrors.push(err),
        },
        { isInstalled: async () => true },
    );

    // Invalid guild snowflake -> 404
    const r404 = mockRes();
    await ctrl.guild('bad-id', Buffer.from('{}'), 'Bearer x', r404);
    assert.equal(r404.out.statusCode, 404);

    // Unauthorized -> 401
    authorized = false;
    const r401 = mockRes();
    await ctrl.guild('100000000000000001', Buffer.from('{}'), 'Bearer bad', r401);
    assert.equal(r401.out.statusCode, 401);
    authorized = true;

    // Non-buffer rawBody -> 400
    const rNoBuf = mockRes();
    await ctrl.guild('100000000000000001', undefined, 'Bearer ok', rNoBuf);
    assert.equal(rNoBuf.out.statusCode, 400);

    // Invalid JSON -> 400
    const rBadJson = mockRes();
    await ctrl.guild('100000000000000001', Buffer.from('{broken'), 'Bearer ok', rBadJson);
    assert.equal(rBadJson.out.statusCode, 400);

    // Invalid Alertmanager payload -> 400
    const rBadShape = mockRes();
    await ctrl.guild('100000000000000001', Buffer.from(JSON.stringify({ status: 'weird', alerts: 'no' })), 'Bearer ok', rBadShape);
    assert.equal(rBadShape.out.statusCode, 400);

    // Valid legacy route -> 202
    const rOk = mockRes();
    await ctrl.legacy(Buffer.from(JSON.stringify({ status: 'firing', alerts: [] })), 'Bearer ok', rOk);
    assert.equal(rOk.out.statusCode, 202);
    assert.equal(delivered.length, 1);

    // Delivery error -> 503
    shouldFailDelivery = true;
    const r503 = mockRes();
    await ctrl.guild('100000000000000001', Buffer.from(JSON.stringify({ status: 'resolved', alerts: [] })), 'Bearer ok', r503);
    assert.equal(r503.out.statusCode, 503);
    assert.equal(loggedErrors.length, 1);
});
