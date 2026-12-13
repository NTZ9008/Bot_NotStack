const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = createRequire(require('node:path').resolve('apps/backend/package.json'));
req('reflect-metadata');
const { uptimeTargetInputSchema, updateUptimeTargetSchema, UPTIME_LIMITS } = req('@notstack/shared');

const { isForbiddenIp, assertSafeExternalUrl, fetchSafeExternalUrl, probeExternalUrl, SsrfBlockedError } = require('../apps/backend/dist/common/utils/ssrf-guard');
const { ResultCache } = require('../apps/backend/dist/common/utils/result-cache');
const { UptimeService } = require('../apps/backend/dist/uptime/uptime.service');
const { UptimeController } = require('../apps/backend/dist/uptime/uptime.controller');
const { CreateUptimeTargetDto, UpdateUptimeTargetDto } = require('../apps/backend/dist/uptime/dto/uptime-target.dto');
const { UptimeModule } = require('../apps/backend/dist/uptime/uptime.module');
const { UptimeMonitorTask } = require('../apps/backend/dist/uptime/tasks/uptime-monitor.task');

const GUILD_A = '11111111111111111';
const GUILD_B = '22222222222222222';
const CHANNEL_A = '33333333333333333';
const ROLE_A = '44444444444444444';

function createUptimePrisma() {
    let nextId = 1;
    let nextLogId = 1;
    const targets = [];
    const logs = [];

    return {
        targets,
        logs,
        $transaction: async (ops) => Promise.all(ops),
        uptimeTarget: {
            async findMany({ where, orderBy, take } = {}) {
                let items = targets.filter((t) => {
                    if (where?.guildId && t.guildId !== where.guildId) return false;
                    if (where?.enabled !== undefined && t.enabled !== where.enabled) return false;
                    if (where?.nextCheckAt?.lte && t.nextCheckAt.getTime() > where.nextCheckAt.lte.getTime()) return false;
                    return true;
                });
                if (orderBy) {
                    items = [...items].sort((a, b) => a.id - b.id);
                }
                if (take) items = items.slice(0, take);
                return items.map((t) => ({ ...t }));
            },
            async findFirst({ where }) {
                const found = targets.find((t) => (!where?.id || t.id === where.id) && (!where?.guildId || t.guildId === where.guildId));
                return found ? { ...found } : null;
            },
            async count({ where }) {
                return targets.filter((t) => (!where?.guildId || t.guildId === where.guildId)).length;
            },
            async create({ data }) {
                const now = new Date();
                const row = {
                    id: nextId++,
                    guildId: data.guildId,
                    name: data.name,
                    url: data.url,
                    method: data.method ?? 'GET',
                    headers: data.headers ?? {},
                    expectedStatusCode: data.expectedStatusCode ?? null,
                    keyword: data.keyword ?? null,
                    failureThreshold: data.failureThreshold ?? 1,
                    consecutiveFailures: data.consecutiveFailures ?? 0,
                    sslExpiryWarnDays: data.sslExpiryWarnDays ?? null,
                    sslExpiresAt: data.sslExpiresAt ?? null,
                    sslAlertedAt: data.sslAlertedAt ?? null,
                    intervalMinutes: data.intervalMinutes,
                    channelId: data.channelId,
                    mentionRoleId: data.mentionRoleId ?? null,
                    enabled: data.enabled ?? true,
                    lastStatus: data.lastStatus ?? 'UNKNOWN',
                    lastStatusCode: data.lastStatusCode ?? null,
                    lastLatencyMs: data.lastLatencyMs ?? null,
                    lastCheckedAt: data.lastCheckedAt ?? null,
                    nextCheckAt: data.nextCheckAt ?? now,
                    createdAt: now,
                    updatedAt: now,
                };
                targets.push(row);
                return { ...row };
            },
            async update({ where, data }) {
                const row = targets.find((t) => t.id === where.id);
                if (!row) throw new Error('Not found');
                Object.assign(row, data, { updatedAt: new Date() });
                return { ...row };
            },
            async delete({ where }) {
                const idx = targets.findIndex((t) => t.id === where.id);
                if (idx >= 0) targets.splice(idx, 1);
                for (let i = logs.length - 1; i >= 0; i--) {
                    if (logs[i].targetId === where.id) logs.splice(i, 1);
                }
                return {};
            },
        },
        uptimeCheckLog: {
            async create({ data }) {
                const row = {
                    id: nextLogId++,
                    targetId: data.targetId,
                    status: data.status,
                    statusCode: data.statusCode ?? null,
                    latencyMs: data.latencyMs ?? null,
                    error: data.error ?? null,
                    checkedAt: data.checkedAt ?? new Date(),
                };
                logs.push(row);
                return { ...row };
            },
            async findMany({ where } = {}) {
                return logs
                    .filter((l) => {
                        if (where?.targetId?.in && !where.targetId.in.includes(l.targetId)) return false;
                        if (typeof where?.targetId === 'number' && l.targetId !== where.targetId) return false;
                        if (where?.checkedAt?.gte && l.checkedAt.getTime() < where.checkedAt.gte.getTime()) return false;
                        return true;
                    })
                    .sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime())
                    .map((l) => ({ ...l }));
            },
            async deleteMany({ where }) {
                const cutoff = where?.checkedAt?.lt?.getTime();
                let count = 0;
                for (let i = logs.length - 1; i >= 0; i--) {
                    if (cutoff === undefined || logs[i].checkedAt.getTime() < cutoff) {
                        logs.splice(i, 1);
                        count += 1;
                    }
                }
                return { count };
            },
        },
    };
}

test('SSRF guard blocks localhost, loopback, link-local, private IPv4/IPv6, mapped IPv6, and rebinding DNS targets', async () => {
    const blockedIps = [
        '127.0.0.1',
        '127.0.1.1',
        '0.0.0.0',
        '10.0.0.1',
        '100.64.0.1',
        '169.254.169.254',
        '172.16.0.1',
        '172.31.255.254',
        '192.168.1.1',
        '224.0.0.1',
        '255.255.255.255',
        '::',
        '::1',
        'fe80::1',
        'fe80::1%eth0',
        'fc00::1',
        'fd12:3456::1',
        'ff02::1',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:10.0.0.5',
    ];
    for (const ip of blockedIps) {
        assert.equal(isForbiddenIp(ip), true, `Expected IP ${ip} to be forbidden`);
    }

    assert.equal(isForbiddenIp('8.8.8.8'), false);
    assert.equal(isForbiddenIp('1.1.1.1'), false);
    assert.equal(isForbiddenIp('2606:4700:4700::1111'), false);

    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    await assert.rejects(() => assertSafeExternalUrl('http://localhost:3000/health', publicLookup), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('http://api.localhost/health', publicLookup), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('http://127.0.0.1:8080', publicLookup), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('http://169.254.169.254/latest/meta-data/', publicLookup), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('http://[::1]/', publicLookup), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('file:///etc/passwd', publicLookup), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('https://user:pass@example.com/', publicLookup), SsrfBlockedError);

    // Domain whose DNS resolves to a private IP must be blocked without invoking fetch
    let fetchInvoked = false;
    const rebindResult = await probeExternalUrl('https://rebind.example.com/health', {
        lookupImpl: async () => [{ address: '10.0.0.42', family: 4 }],
        fetchImpl: async () => {
            fetchInvoked = true;
            return new Response('ok', { status: 200 });
        },
    });
    assert.equal(fetchInvoked, false);
    assert.equal(rebindResult.status, 'DOWN');
    assert.equal(rebindResult.statusCode, null);

    // Public target passes SSRF check and calls fetch with redirect: 'manual'
    let receivedInit;
    const okResult = await probeExternalUrl('https://example.com/health', {
        lookupImpl: publicLookup,
        fetchImpl: async (_url, init) => {
            receivedInit = init;
            return new Response(null, { status: 204 });
        },
    });
    assert.equal(receivedInit.redirect, 'manual');
    assert.equal(okResult.status, 'UP');
    assert.equal(okResult.statusCode, 204);
    assert.equal(okResult.error, null);
});

test('shared uptime Zod schemas validate intervals, URLs, channels, and mentionRoleId normalization', () => {
    const valid = uptimeTargetInputSchema.parse({
        name: ' Main API ',
        url: 'https://api.example.com/health',
        intervalMinutes: 5,
        channelId: CHANNEL_A,
        mentionRoleId: '',
    });
    assert.equal(valid.name, 'Main API');
    assert.equal(valid.mentionRoleId, null);

    assert.equal(uptimeTargetInputSchema.safeParse({ name: 'X', url: 'ftp://example.com', intervalMinutes: 5, channelId: CHANNEL_A }).success, false);
    assert.equal(uptimeTargetInputSchema.safeParse({ name: 'X', url: 'https://example.com', intervalMinutes: 3, channelId: CHANNEL_A }).success, false);
    assert.equal(updateUptimeTargetSchema.safeParse({}).success, false);
});

test('UptimeService enforces SSRF on create/update, sends Discord alerts only on status transitions, and prunes old logs', async () => {
    const prisma = createUptimePrisma();
    const sentMessages = [];
    const fakeChannel = {
        guildId: GUILD_A,
        isSendable: () => true,
        async send(payload) {
            sentMessages.push(payload);
        },
    };
    const discord = {
        ready: {},
        async fetchGuildChannel(guildId, channelId) {
            return guildId === GUILD_A && channelId === CHANNEL_A ? fakeChannel : null;
        },
    };

    const service = new UptimeService(prisma, discord);
    service.lookupImpl = async () => [{ address: '93.184.216.34', family: 4 }];

    await assert.rejects(
        () =>
            service.create(GUILD_A, {
                name: 'Internal DB',
                url: 'http://192.168.1.10/status',
                intervalMinutes: 1,
                channelId: CHANNEL_A,
                mentionRoleId: null,
            }),
        (err) => err.getStatus?.() === 400,
    );

    const target = await service.create(GUILD_A, {
        name: 'Public API',
        url: 'https://api.example.com/health',
        intervalMinutes: 5,
        channelId: CHANNEL_A,
        mentionRoleId: ROLE_A,
    });
    assert.equal(target.lastStatus, 'UNKNOWN');

    // Mock probe outcomes in sequence: UP -> UP -> DOWN -> DOWN -> UP
    const responses = [200, 200, 503, 500, 200];
    let idx = 0;
    service.fetchImpl = async () => new Response('body', { status: responses[idx++] });

    // UNKNOWN -> UP (initial): must NOT alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sentMessages.length, 0);

    // UP -> UP: must NOT alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sentMessages.length, 0);

    // UP -> DOWN: MUST alert with role mention
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].content, `<@&${ROLE_A}>`);
    assert.deepEqual(sentMessages[0].allowedMentions, { roles: [ROLE_A] });

    // DOWN -> DOWN: must NOT spam repeat alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sentMessages.length, 1);

    // DOWN -> UP (recovery): MUST alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sentMessages.length, 2);

    const overview = await service.list(GUILD_A);
    assert.equal(overview.summary.upCount, 1);
    assert.equal(overview.targets[0].checks24hCount, 5);
    assert.equal(overview.targets[0].up24hCount, 3);
    assert.equal(overview.targets[0].uptime24hPercent, 60);

    const detail = await service.detail(GUILD_A, target.id);
    assert.equal(detail.series24h.length, 5);

    // Old logs beyond retention window are deleted by pruneOldLogs
    prisma.logs[0].checkedAt = new Date(Date.now() - (UPTIME_LIMITS.retentionHours + 2) * 3600_000);
    const pruned = await service.pruneOldLogs();
    assert.equal(pruned, 1);
    assert.equal(prisma.logs.length, 4);
});

test('UptimeMonitorTask checks due targets concurrently only for guilds with uptime-monitor plugin installed', async () => {
    const prisma = createUptimePrisma();
    const past = new Date(Date.now() - 1000);
    await prisma.uptimeTarget.create({
        data: { guildId: GUILD_A, name: 'Enabled & Installed', url: 'https://a.example.com', intervalMinutes: 1, channelId: CHANNEL_A, nextCheckAt: past },
    });
    await prisma.uptimeTarget.create({
        data: { guildId: GUILD_B, name: 'Plugin Uninstalled', url: 'https://b.example.com', intervalMinutes: 1, channelId: CHANNEL_A, nextCheckAt: past },
    });
    await prisma.uptimeTarget.create({
        data: { guildId: GUILD_A, name: 'Future Target', url: 'https://c.example.com', intervalMinutes: 5, channelId: CHANNEL_A, nextCheckAt: new Date(Date.now() + 300_000) },
    });

    const checkedIds = [];
    const uptimeStub = {
        async executeCheck(target) {
            checkedIds.push(target.id);
        },
        async pruneOldLogs() {
            return 0;
        },
    };
    const pluginsStub = {
        async isInstalled(guildId, pluginId) {
            return guildId === GUILD_A && pluginId === 'uptime-monitor';
        },
    };

    const task = new UptimeMonitorTask(prisma, uptimeStub, pluginsStub);
    await task.tick();

    assert.deepEqual(checkedIds, [1]);
});

test('UptimeController endpoints, DTOs, checkNow, update, and SSRF edge cases', async () => {
    assert.ok(UptimeModule);
    assert.ok(CreateUptimeTargetDto.schema);
    assert.ok(UpdateUptimeTargetDto.schema);

    // SSRF edge cases: trailing dots, bracketed IPv6, NAT64, 6to4, non-IP, DNS failure, TimeoutError
    assert.equal(isForbiddenIp('not-an-ip'), true);
    assert.equal(isForbiddenIp('[::1]'), true);
    assert.equal(isForbiddenIp('64:ff9b::127.0.0.1'), true);
    assert.equal(isForbiddenIp('2002:7f00:0001::1'), true);
    assert.equal(isForbiddenIp('[2606:4700:4700::1111]'), false);

    const safeTrailingDots = await assertSafeExternalUrl('https://Example.COM.../', async () => [{ address: '93.184.216.34', family: 4 }]);
    assert.equal(safeTrailingDots.protocol, 'https:');
    const safePublicIpv6 = await assertSafeExternalUrl('https://[2606:4700:4700::1111]/health');
    assert.equal(safePublicIpv6.pathname, '/health');

    await assert.rejects(() => assertSafeExternalUrl('not a url'), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('https://broken.example.com', async () => { throw new Error('ENOTFOUND'); }), SsrfBlockedError);
    await assert.rejects(() => assertSafeExternalUrl('https://empty.example.com', async () => []), SsrfBlockedError);

    const timeoutProbe = await probeExternalUrl('https://93.184.216.34/slow', {
        timeoutMs: 2000,
        fetchImpl: async () => {
            const err = new Error('aborted');
            err.name = 'TimeoutError';
            throw err;
        },
    });
    assert.equal(timeoutProbe.status, 'DOWN');
    assert.match(timeoutProbe.error, /หมดเวลาเชื่อมต่อ/);

    // UptimeService + UptimeController full roundtrip
    const prisma = createUptimePrisma();
    const discord = {
        ready: true,
        async fetchGuildChannel() {
            return { isSendable: () => true, send: async () => ({ id: 'msg-1' }) };
        },
    };
    const service = new UptimeService(prisma, discord);
    service.lookupImpl = async () => [{ address: '93.184.216.34', family: 4 }];
    service.fetchImpl = async () => new Response('ok', { status: 200 });
    const controller = new UptimeController(service);

    const createAudit = {};
    const created = await controller.create(
        GUILD_A,
        CreateUptimeTargetDto.schema.parse({
            name: 'Main API',
            url: 'https://93.184.216.34/health',
            intervalMinutes: 5,
            channelId: CHANNEL_A,
            mentionRoleId: '',
        }),
        createAudit,
    );
    assert.equal(createAudit.targetId, created.id);
    assert.equal(createAudit.extra.name, 'Main API');

    const listed = await controller.list(GUILD_A);
    assert.equal(listed.targets.length, 1);

    const checkAudit = {};
    const checked = await controller.checkNow(GUILD_A, String(created.id), checkAudit);
    assert.equal(checkAudit.targetId, created.id);
    assert.equal(checked.lastStatus, 'UP');

    const detail = await controller.detail(GUILD_A, String(created.id));
    assert.equal(detail.target.id, created.id);

    const updateAudit = {};
    const updated = await controller.update(
        GUILD_A,
        String(created.id),
        UpdateUptimeTargetDto.schema.parse({ name: 'Renamed API', intervalMinutes: 15, enabled: false }),
        updateAudit,
    );
    assert.equal(updateAudit.targetId, created.id);
    assert.equal(updated.name, 'Renamed API');
    assert.equal(updated.enabled, false);

    const deleteAudit = {};
    const delRes = await controller.remove(GUILD_A, String(created.id), deleteAudit);
    assert.deepEqual(delRes, { success: true });
    assert.equal(deleteAudit.targetId, created.id);

    const second = await controller.create(
        GUILD_A,
        CreateUptimeTargetDto.schema.parse({
            name: 'Temp API',
            url: 'https://93.184.216.34/ping',
            intervalMinutes: 1,
            channelId: CHANNEL_A,
        }),
        {},
    );
    const delPostAudit = {};
    const delPostRes = await controller.removePost(GUILD_A, String(second.id), delPostAudit);
    assert.deepEqual(delPostRes, { success: true });
    assert.equal(delPostAudit.targetId, second.id);
});

test('fetchSafeExternalUrl pins validated DNS addresses for http/https requests, handles body, timeout, and errors', async (t) => {
    const http = require('node:http');
    const https = require('node:https');
    const { EventEmitter } = require('node:events');

    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

    const mockTransport = (mod, { statusCode = 200, mode = 'ok' } = {}) => {
        const captured = { headers: null, written: [], lookupSingle: null, lookupAll: null };
        const spy = t.mock.method(mod, 'request', (_url, opts, cb) => {
            captured.headers = opts.headers;
            // Exercise both branches of pinnedLookup
            opts.lookup('example.com', { all: false }, (_err, addr, fam) => {
                captured.lookupSingle = { addr, fam };
            });
            opts.lookup('example.com', { all: true }, (_err, list) => {
                captured.lookupAll = list;
            });
            const req = new EventEmitter();
            req.write = (chunk) => captured.written.push(Buffer.from(chunk).toString('utf8'));
            req.destroy = (err) => {
                if (err) queueMicrotask(() => req.emit('error', err));
            };
            req.end = () => {
                queueMicrotask(() => {
                    if (mode === 'timeout') {
                        req.emit('timeout');
                        return;
                    }
                    if (mode === 'error') {
                        req.emit('error', new Error('ECONNRESET'));
                        return;
                    }
                    const res = new EventEmitter();
                    res.statusCode = statusCode;
                    res.resume = () => {};
                    cb(res);
                });
            };
            return req;
        });
        return { spy, captured };
    };

    // HTTPS POST with body sets Content-Length & pins DNS
    const httpsOk = mockTransport(https, { statusCode: 201 });
    const postRes = await fetchSafeExternalUrl(
        'https://example.com/webhook',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pm25":42}', timeoutMs: 2000 },
        { lookupImpl: publicLookup },
    );
    assert.deepEqual(postRes, { ok: true, status: 201 });
    assert.equal(httpsOk.captured.headers['Content-Length'], '11');
    assert.deepEqual(httpsOk.captured.written, ['{"pm25":42}']);
    assert.deepEqual(httpsOk.captured.lookupSingle, { addr: '93.184.216.34', fam: 4 });
    assert.equal(httpsOk.captured.lookupAll.length, 1);
    httpsOk.spy.mock.restore();

    // HTTP GET non-2xx
    const httpErr = mockTransport(http, { statusCode: 503 });
    const getRes = await fetchSafeExternalUrl('http://example.com/health', {}, { lookupImpl: publicLookup });
    assert.deepEqual(getRes, { ok: false, status: 503 });
    httpErr.spy.mock.restore();

    // Timeout triggers TimeoutError
    const httpsTimeout = mockTransport(https, { mode: 'timeout' });
    await assert.rejects(
        () => fetchSafeExternalUrl('https://example.com/slow', { timeoutMs: 500 }, { lookupImpl: publicLookup }),
        (err) => err.name === 'TimeoutError',
    );
    httpsTimeout.spy.mock.restore();

    // Network error rejects
    const httpsNetErr = mockTransport(https, { mode: 'error' });
    await assert.rejects(
        () => fetchSafeExternalUrl('https://example.com/fail', {}, { lookupImpl: publicLookup }),
        /ECONNRESET/,
    );
    httpsNetErr.spy.mock.restore();
});

test('ResultCache delete and deletePrefix invalidate cached entries and pending loads', async () => {
    const cache = new ResultCache(60_000, 16);
    let calls = 0;
    await cache.get('a:1', async () => ++calls);
    await cache.get('a:2', async () => ++calls);
    await cache.get('b:1', async () => ++calls);

    cache.delete('a:1');
    assert.equal(await cache.get('a:1', async () => ++calls), 4);

    let resolvePending;
    const pending = cache.get(
        'a:pending',
        () =>
            new Promise((resolve) => {
                resolvePending = resolve;
            }),
    );
    await new Promise((r) => setImmediate(r));
    cache.deletePrefix('a:');
    resolvePending(99);
    assert.equal(await pending, 99);
    // 'a:2' was removed, 'b:1' survived
    assert.equal(await cache.get('a:2', async () => ++calls), 5);
    assert.equal(await cache.get('b:1', async () => ++calls), 3);
});

test('UptimeMonitor supports consecutive failure thresholds, custom method/headers, expected status, keyword match, and SSL expiry alerts', async () => {
    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

    // Schema rejects forbidden headers (e.g. Host) and invalid thresholds
    assert.equal(
        uptimeTargetInputSchema.safeParse({
            name: 'Bad Header',
            url: 'https://example.com',
            intervalMinutes: 5,
            channelId: CHANNEL_A,
            headers: { Host: 'evil.com' },
        }).success,
        false,
    );
    assert.equal(
        uptimeTargetInputSchema.safeParse({
            name: 'Valid Advanced',
            url: 'https://example.com/health',
            method: 'POST',
            headers: { 'X-Token': 'abc' },
            expectedStatusCode: 201,
            keyword: '"ok":true',
            failureThreshold: 3,
            sslExpiryWarnDays: 14,
            intervalMinutes: 5,
            channelId: CHANNEL_A,
        }).success,
        true,
    );

    // Probe checks custom method, headers, expectedStatusCode, and keyword
    let captured;
    const okKeyword = await probeExternalUrl('https://example.com/health', {
        method: 'POST',
        headers: { 'X-Api-Key': 'secret' },
        expectedStatusCode: 201,
        keyword: '"healthy":true',
        lookupImpl: publicLookup,
        fetchImpl: async (_url, init) => {
            captured = init;
            return new Response('{"healthy":true}', { status: 201 });
        },
    });
    assert.equal(captured.method, 'POST');
    assert.equal(captured.headers['X-Api-Key'], 'secret');
    assert.equal(okKeyword.status, 'UP');

    const badKeyword = await probeExternalUrl('https://example.com/health', {
        expectedStatusCode: 200,
        keyword: '"healthy":true',
        lookupImpl: publicLookup,
        fetchImpl: async () => new Response('{"healthy":false}', { status: 200 }),
    });
    assert.equal(badKeyword.status, 'DOWN');
    assert.match(badKeyword.error, /ไม่พบข้อความ/);

    const wrongStatus = await probeExternalUrl('https://example.com/health', {
        expectedStatusCode: 200,
        lookupImpl: publicLookup,
        fetchImpl: async () => new Response(null, { status: 204 }),
    });
    assert.equal(wrongStatus.status, 'DOWN');
    assert.match(wrongStatus.error, /คาดหวัง 200/);

    // Consecutive failure threshold = 3 suppresses transient blips and alerts only on 3rd failure
    const prisma = createUptimePrisma();
    const sent = [];
    const discord = {
        ready: true,
        async fetchGuildChannel() {
            return { isSendable: () => true, send: async (payload) => sent.push(payload) };
        },
    };
    const service = new UptimeService(prisma, discord);
    service.lookupImpl = publicLookup;

    await service.create(GUILD_A, {
        name: 'Flaky API',
        url: 'https://api.example.com/health',
        failureThreshold: 3,
        sslExpiryWarnDays: 14,
        intervalMinutes: 5,
        channelId: CHANNEL_A,
    });

    const seq = [200, 503, 200, 503, 503, 503, 200];
    let i = 0;
    service.fetchImpl = async () => new Response('ok', { status: seq[i++] });

    // 200 -> UP (initial)
    await service.executeCheck(prisma.targets[0]);
    assert.equal(prisma.targets[0].lastStatus, 'UP');
    assert.equal(sent.length, 0);

    // 503 (1/3) -> stays UP, no alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(prisma.targets[0].lastStatus, 'UP');
    assert.equal(prisma.targets[0].consecutiveFailures, 1);
    assert.equal(sent.length, 0);

    // 200 -> resets streak to 0, still no alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(prisma.targets[0].consecutiveFailures, 0);
    assert.equal(sent.length, 0);

    // Three consecutive 503s -> alerts only on the 3rd
    await service.executeCheck(prisma.targets[0]);
    await service.executeCheck(prisma.targets[0]);
    assert.equal(prisma.targets[0].lastStatus, 'UP');
    assert.equal(sent.length, 0);

    await service.executeCheck(prisma.targets[0]);
    assert.equal(prisma.targets[0].lastStatus, 'DOWN');
    assert.equal(sent.length, 1);

    // Recovery -> UP alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(prisma.targets[0].lastStatus, 'UP');
    assert.equal(sent.length, 2);

    // SSL expiry alert fires once when cert expires within warning window, then cools down for 24h
    prisma.targets[0].sslExpiresAt = new Date(Date.now() + 5 * 86_400_000);
    service.fetchImpl = async () => new Response('ok', { status: 200 });
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sent.length, 3);
    assert.match(sent[2].embeds[0].data.title, /SSL/);
    // Second immediate check should NOT spam SSL alert
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sent.length, 3);

    // Expired cert alert path (daysLeft <= 0) after cooldown elapsed
    prisma.targets[0].sslExpiresAt = new Date(Date.now() - 86_400_000);
    prisma.targets[0].sslAlertedAt = new Date(Date.now() - 25 * 3600_000);
    await service.executeCheck(prisma.targets[0]);
    assert.equal(sent.length, 4);
    assert.match(sent[3].embeds[0].data.title, /หมดอายุแล้ว/);
});

test('uptimeHeadersSchema rejects oversized/malformed/CRLF headers and fetchSafeExternalUrl reads limited body and TLS peer cert', async (t) => {
    const https = require('node:https');
    const { EventEmitter } = require('node:events');
    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

    const tooManyHeaders = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`X-H-${i}`, '1']));
    assert.equal(
        uptimeTargetInputSchema.safeParse({ name: 'A', url: 'https://example.com', intervalMinutes: 5, channelId: CHANNEL_A, headers: tooManyHeaders }).success,
        false,
    );
    assert.equal(
        uptimeTargetInputSchema.safeParse({ name: 'A', url: 'https://example.com', intervalMinutes: 5, channelId: CHANNEL_A, headers: { 'Bad Header': '1' } }).success,
        false,
    );
    assert.equal(
        uptimeTargetInputSchema.safeParse({ name: 'A', url: 'https://example.com', intervalMinutes: 5, channelId: CHANNEL_A, headers: { 'X-Test': 'a\nb' } }).success,
        false,
    );

    // Pinned HTTPS request with inspectTls + readBodyMaxBytes truncation
    const validTo = new Date(Date.now() + 10 * 86_400_000).toUTCString();
    const spy = t.mock.method(https, 'request', (_url, _opts, cb) => {
        const req = new EventEmitter();
        req.destroy = () => {};
        req.end = () => {
            queueMicrotask(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.socket = { getPeerCertificate: () => ({ valid_to: validTo }) };
                res.destroy = () => {};
                cb(res);
                queueMicrotask(() => {
                    res.emit('data', Buffer.from('hello '));
                    res.emit('data', Buffer.from('world-overflow-bytes'));
                });
            });
        };
        return req;
    });

    const res = await fetchSafeExternalUrl(
        'https://example.com/health',
        { method: 'GET', readBodyMaxBytes: 10, inspectTls: true, timeoutMs: 2000 },
        { lookupImpl: publicLookup },
    );
    assert.equal(res.status, 200);
    assert.equal(res.bodyText, 'hello worl');
    assert.ok(res.sslExpiresAt instanceof Date);
    spy.mock.restore();
});
