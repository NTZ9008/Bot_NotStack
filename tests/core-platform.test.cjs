const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
require('./ts-loader.cjs');

const req = createRequire(require('node:path').resolve('apps/backend/package.json'));
req('reflect-metadata');
const { HttpException, HttpStatus } = req('@nestjs/common');
const { z } = req('zod');

const { AUTH_ERROR_CODES, DEFAULT_LOG_APPEARANCE, formatLogEmbed, logAppearanceSchema } = require('../packages/shared/dist');
const { createZodDto, isZodDto } = require('../apps/backend/dist/common/dto/create-zod-dto');
const { ZodValidationPipe } = require('../apps/backend/dist/common/pipes/zod-validation.pipe');
const { HttpExceptionFilter } = require('../apps/backend/dist/common/filters/http-exception.filter');
const { ApiException, badRequest, conflict, notFound } = require('../apps/backend/dist/common/exceptions/api.exception');
const { bangkokDay, parseId, requireId, sleep, thaiTimestamp } = require('../apps/backend/dist/common/utils/parse.util');
const { mapConcurrent } = require('../apps/backend/dist/common/utils/map-concurrent');
const { AuditService, sanitize } = require('../apps/backend/dist/audit/audit.service');
const { AuthConfig } = require('../apps/backend/dist/auth/auth.config');
const { AppController } = require('../apps/backend/dist/app.controller');
const { HealthController } = require('../apps/backend/dist/health/health.controller');
const { PAGE_GUIDES } = require('../apps/frontend/src/lib/page-guides.ts');
const { loadLang, setLang } = require('../apps/frontend/src/lib/i18n.ts');

test('shared AUTH_ERROR_CODES, logAppearanceSchema, and formatLogEmbed enforce formatting and Discord size limits', () => {
    assert.deepEqual(AUTH_ERROR_CODES, {
        unauthenticated: 'UNAUTHENTICATED',
        forbidden: 'FORBIDDEN',
        noSession: 'NO_SESSION',
        tokenRotated: 'TOKEN_ROTATED',
        sessionRevoked: 'SESSION_REVOKED',
        badOrigin: 'BAD_ORIGIN',
    });

    assert.equal(logAppearanceSchema.safeParse(DEFAULT_LOG_APPEARANCE).success, true);
    assert.equal(logAppearanceSchema.safeParse({ ...DEFAULT_LOG_APPEARANCE, maxContentLength: 999 }).success, false);
    assert.equal(logAppearanceSchema.safeParse({ ...DEFAULT_LOG_APPEARANCE, footerText: 'x'.repeat(101) }).success, false);

    const ts = '2026-12-14T12:00:00.000Z';
    const compact = formatLogEmbed(
        'messageDelete',
        {
            title: '  ลบข้อความ  ',
            description: 'รายละเอียดการลบข้อความ',
            thumbnail: 'https://cdn.discordapp.com/avatars/1/a.png',
            footer: 'ห้อง #general',
            fields: [
                { name: '👤 สมาชิก', value: 'boat', inline: true },
                { name: '🆔 User ID', value: '123456789012345678', inline: true },
                { name: '📝 ข้อความ', value: 'บรรทัด 1\nบรรทัด 2', inline: true },
                null,
                { name: 'ว่าง', value: '   ' },
            ],
        },
        DEFAULT_LOG_APPEARANCE,
        '#ff5500',
        ts,
    );

    assert.equal(compact.title, 'ลบข้อความ');
    assert.equal(compact.color, 0xff5500);
    assert.equal(compact.timestamp, ts);
    assert.deepEqual(compact.thumbnail, { url: 'https://cdn.discordapp.com/avatars/1/a.png' });
    assert.equal(compact.footer.text, 'NotStack • บันทึกเหตุการณ์ • ห้อง #general');
    // Default showIds=false hides ID fields; showFieldIcons=false strips leading emoji; multi-line value disables inline
    assert.deepEqual(compact.fields, [
        { name: 'สมาชิก', value: 'boat', inline: true },
        { name: 'ข้อความ', value: 'บรรทัด 1\nบรรทัด 2', inline: false },
    ]);

    // Huge payload stays within Discord's 6000-char embed budget and appends omitted-fields notice
    const manyFields = Array.from({ length: 20 }, (_, i) => ({
        name: `🔑 ช่องข้อมูล ${i + 1} ID`,
        value: 'ก'.repeat(600),
    }));
    const fullAppearance = {
        layout: 'comfortable',
        showFieldIcons: true,
        showIds: true,
        showThumbnail: false,
        showTimestamp: false,
        footerText: '',
        maxContentLength: 1024,
    };
    const huge = formatLogEmbed(
        'unknownEvent',
        { description: 'ข'.repeat(2000), thumbnail: 'https://x.test/a.png', fields: manyFields },
        fullAppearance,
        'invalid-hex',
    );
    assert.equal(huge.color, 0x5865f2);
    assert.equal(huge.timestamp, undefined);
    assert.equal(huge.thumbnail, undefined);
    assert.ok(huge.fields.every((f) => f.inline === false));
    assert.ok(huge.fields.length < 20);
    assert.match(huge.description, /มีรายละเอียดอีก \d+ ช่องที่เกินขนาด embed/);
    const totalChars =
        huge.title.length +
        (huge.description?.length ?? 0) +
        (huge.footer?.text.length ?? 0) +
        huge.fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0);
    assert.ok(totalChars <= 5600, `expected embed char count <= 5600, got ${totalChars}`);
});

test('frontend PAGE_GUIDES provides complete Thai and English guides for all dashboard pages', async (t) => {
    const classes = new Set();
    globalThis.document = {
        documentElement: { lang: 'th', classList: { contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } },
    };
    t.after(() => {
        delete globalThis.document;
    });

    await loadLang('en');
    await setLang('th');
    const thGuides = PAGE_GUIDES();
    const keys = Object.keys(thGuides);
    assert.ok(keys.length >= 25);

    for (const [key, guide] of Object.entries(thGuides)) {
        assert.ok(guide.title.length > 0, `missing Thai title for ${key}`);
        assert.ok(guide.summary.length > 0, `missing Thai summary for ${key}`);
        assert.ok(Array.isArray(guide.steps) && guide.steps.length >= 3, `expected >= 3 steps for ${key}`);
        assert.ok(guide.saving.length > 0, `missing Thai saving note for ${key}`);
    }

    await setLang('en');
    const enGuides = PAGE_GUIDES();
    assert.deepEqual(Object.keys(enGuides), keys);
    assert.notEqual(enGuides.servers.title, thGuides.servers.title);
    for (const [key, guide] of Object.entries(enGuides)) {
        assert.ok(guide.title.length > 0, `missing English title for ${key}`);
        assert.doesNotMatch(guide.title, /^common\./, `untranslated title key in ${key}`);
    }
    await setLang('th');
});

test('ZodValidationPipe validates createZodDto payloads and passes non-Zod parameters untouched', () => {
    const SampleDto = createZodDto(
        z.object({
            name: z.string().trim().min(2, 'ชื่อสั้นเกินไป'),
            limit: z.coerce.number().int().positive('จำกัดต้องเป็นเลขบวก').default(10),
        }),
    );
    assert.equal(isZodDto(SampleDto), true);
    assert.equal(isZodDto(String), false);

    const pipe = new ZodValidationPipe();
    const customInput = { ignored: true };
    assert.equal(pipe.transform('raw-param', { type: 'param', metatype: String }), 'raw-param');
    assert.equal(pipe.transform(customInput, { type: 'custom', metatype: SampleDto }), customInput);

    const parsed = pipe.transform({ name: '  NotStack  ', limit: '25' }, { type: 'body', metatype: SampleDto });
    assert.deepEqual(parsed, { name: 'NotStack', limit: 25 });

    assert.throws(
        () => pipe.transform({ name: 'a' }, { type: 'body', metatype: SampleDto }),
        (err) => err instanceof ApiException && err.getStatus() === HttpStatus.BAD_REQUEST && err.message === 'ชื่อสั้นเกินไป',
    );
});

test('HttpExceptionFilter formats ApiException, standard Nest HttpException, and masks unexpected 500 errors', () => {
    const filter = new HttpExceptionFilter();
    filter.logger = { error() {} };

    const capture = (headersSent = false) => {
        const state = { statusCode: 200, payload: null, headersSent };
        const res = {
            get headersSent() {
                return state.headersSent;
            },
            status(code) {
                state.statusCode = code;
                return this;
            },
            json(body) {
                state.payload = body;
                return this;
            },
        };
        const host = {
            switchToHttp: () => ({
                getResponse: () => res,
                getRequest: () => ({ method: 'POST', originalUrl: '/api/test' }),
            }),
        };
        return { state, host };
    };

    // 1) ApiException keeps structured { error, code }
    const c1 = capture();
    filter.catch(new ApiException(HttpStatus.FORBIDDEN, 'ห้ามเข้า', 'FORBIDDEN'), c1.host);
    assert.equal(c1.state.statusCode, 403);
    assert.deepEqual(c1.state.payload, { error: 'ห้ามเข้า', code: 'FORBIDDEN' });

    // 2) Helpers badRequest / notFound / conflict
    assert.equal(badRequest('ข้อมูลผิด').getStatus(), 400);
    assert.equal(notFound('ไม่เจอ').getStatus(), 404);
    assert.equal(conflict('ซ้ำ').getStatus(), 409);

    // 3) Standard Nest HttpException with string or array message
    const c2 = capture();
    filter.catch(new HttpException({ statusCode: 400, message: ['first error', 'second'], error: 'Bad Request' }, 400), c2.host);
    assert.equal(c2.state.statusCode, 400);
    assert.deepEqual(c2.state.payload, { error: 'first error' });

    const c3 = capture();
    filter.catch(new HttpException('Plain failure', 422), c3.host);
    assert.equal(c3.state.statusCode, 422);
    assert.deepEqual(c3.state.payload, { error: 'Plain failure' });

    // 4) Unhandled Error never leaks stack trace or internal message
    const c4 = capture();
    filter.catch(new Error('SELECT * FROM secret_table failed'), c4.host);
    assert.equal(c4.state.statusCode, 500);
    assert.deepEqual(c4.state.payload, { error: 'Internal Server Error' });

    // 5) Already-sent headers are left untouched
    const c5 = capture(true);
    filter.catch(new Error('late error'), c5.host);
    assert.equal(c5.state.payload, null);
});

test('parse.util and mapConcurrent enforce ID bounds, Bangkok day rollover, and bounded concurrency ordering', async () => {
    assert.equal(parseId('42'), 42);
    assert.equal(parseId(1), 1);
    for (const invalid of ['0', '-5', '1.5', 'abc', '', null, undefined, NaN, Infinity]) {
        assert.equal(parseId(invalid), null);
    }
    assert.equal(requireId('7', 'ไม่พบรายการ'), 7);
    assert.throws(
        () => requireId('0', 'ไม่พบรายการ'),
        (err) => err.getStatus() === 404,
    );

    // 17:00 UTC on 2026-12-14 is 00:00 on 2026-12-15 in Asia/Bangkok (+07:00)
    assert.equal(bangkokDay(new Date('2026-12-14T16:59:59.000Z')), '2026-12-14');
    assert.equal(bangkokDay(new Date('2026-12-14T17:00:00.000Z')), '2026-12-15');
    assert.ok(thaiTimestamp(new Date('2026-12-14T12:00:00.000Z')).length > 0);
    await sleep(1);

    await assert.rejects(() => mapConcurrent([1, 2], 0, async (x) => x), RangeError);

    let active = 0;
    let maxActive = 0;
    const delays = [25, 5, 15, 1, 10];
    const out = await mapConcurrent(delays, 2, async (ms, idx) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await sleep(ms);
        active -= 1;
        return `item-${idx}`;
    });
    assert.equal(maxActive, 2);
    assert.deepEqual(out, ['item-0', 'item-1', 'item-2', 'item-3', 'item-4']);
});

test('AuditService.sanitize redacts sensitive keys recursively, caps depth/length, and audit() swallows DB failures', async () => {
    const cleaned = sanitize({
        username: 'admin',
        password: 'super-secret-password',
        nested: {
            jwtToken: 'eyJ...',
            api_key: 'AIza...',
            Authorization: 'Bearer xyz',
            cookieHeader: 'ns_rt=abc',
            webhookSecret: 'whsec_123',
            safeNote: 'x'.repeat(520),
            at: new Date('2026-12-14T00:00:00.000Z'),
            deep: { l3: { l4: { tooDeep: true } } },
        },
        list: Array.from({ length: 60 }, (_, i) => i),
    });

    assert.equal(cleaned.username, 'admin');
    assert.equal(cleaned.password, '[REDACTED]');
    assert.equal(cleaned.nested.jwtToken, '[REDACTED]');
    assert.equal(cleaned.nested.api_key, '[REDACTED]');
    assert.equal(cleaned.nested.Authorization, '[REDACTED]');
    assert.equal(cleaned.nested.cookieHeader, '[REDACTED]');
    assert.equal(cleaned.nested.webhookSecret, '[REDACTED]');
    assert.equal(cleaned.nested.safeNote.length, 501);
    assert.equal(cleaned.nested.at, '2026-12-14T00:00:00.000Z');
    assert.equal(cleaned.nested.deep.l3.l4, '[…]');
    assert.equal(cleaned.list.length, 50);

    // Audit DB failure must never throw into caller
    const failingAudit = new AuditService(
        {
            auditLog: {
                create: async () => {
                    throw new Error('disk full');
                },
            },
        },
        { get: () => 180 },
    );
    failingAudit.logger = { error() {} };
    await failingAudit.audit(null, { action: 'auth.login', metadata: { password: 'hidden' } });
});

test('AuthConfig, AppController, and HealthController handle dev/prod secrets, bot metadata, and DB probe deduplication', async () => {
    const makeCfg = (overrides) => {
        const map = {
            NODE_ENV: 'test',
            JWT_SECRET: undefined,
            SESSION_SECRET: undefined,
            DASHBOARD_URL: undefined,
            CORS_ORIGINS: [],
            ADMIN_USERNAME: 'admin',
            ADMIN_PASSWORD: 'password123',
            DISCORD_CLIENT_ID: '1403007938343211099',
            DISCORD_CLIENT_SECRET: undefined,
            DISCORD_REDIRECT_URI: undefined,
            ADMIN_DISCORD_IDS: ['999'],
            ...overrides,
        };
        return new AuthConfig({ get: (k) => map[k] });
    };

    const devCfg = makeCfg({});
    devCfg.logger = { warn() {} };
    assert.equal(devCfg.isProduction, false);
    assert.ok(devCfg.jwtSecret.length >= 32);
    assert.equal(devCfg.cookie.access, 'ns_at');
    assert.equal(devCfg.allowsOrigin('http://localhost:5173'), true);
    assert.equal(devCfg.dashboardPath('/login'), '/login');

    assert.throws(() => makeCfg({ NODE_ENV: 'production', JWT_SECRET: 'too-short' }), /JWT_SECRET/);
    const prodCfg = makeCfg({
        NODE_ENV: 'production',
        JWT_SECRET: 'p'.repeat(48),
        DASHBOARD_URL: 'https://dash.example.com',
        DISCORD_CLIENT_SECRET: 'sec',
        DISCORD_REDIRECT_URI: 'https://api.example.com/api/auth/discord/callback',
    });
    assert.equal(prodCfg.isProduction, true);
    assert.equal(prodCfg.cookie.access, '__Host-ns_at');
    assert.equal(prodCfg.discord.enabled, true);
    assert.equal(prodCfg.dashboardPath('/servers'), 'https://dash.example.com/servers');
    assert.equal(prodCfg.allowsOrigin('https://dash.example.com'), true);
    assert.equal(prodCfg.allowsOrigin('http://localhost:5173'), false);

    // AppController returns version and null bot when offline, or bot summary when online
    const offlineApp = new AppController({ ready: null, inviteUrl: () => null });
    assert.equal(offlineApp.info().bot, null);
    assert.match(offlineApp.info().version, /^\d+\.\d+\.\d+/);

    const onlineApp = new AppController({
        ready: { user: { displayName: 'NotStack Bot', username: 'notstack', displayAvatarURL: () => 'https://cdn.discordapp.com/a.png' } },
        inviteUrl: () => 'https://discord.com/oauth2/authorize?client_id=1',
    });
    assert.deepEqual(onlineApp.info().bot, { name: 'NotStack Bot', avatar: 'https://cdn.discordapp.com/a.png' });

    // HealthController deduplicates concurrent DB probes and sets HTTP 200 / 503 + Cache-Control: no-store
    let txCalls = 0;
    const health = new HealthController(
        {
            $transaction: async (fn) => {
                txCalls += 1;
                await sleep(15);
                return fn({ $executeRaw: async () => 0, $queryRaw: async () => [{ '?column?': 1 }] });
            },
        },
        { ready: null },
    );
    const makeRes = () => ({
        code: 0,
        headers: {},
        status(c) {
            this.code = c;
        },
        setHeader(k, v) {
            this.headers[k] = v;
        },
    });
    const [r1, r2] = [makeRes(), makeRes()];
    const [b1, b2] = await Promise.all([health.check(r1), health.check(r2)]);
    assert.equal(txCalls, 1);
    assert.equal(r1.code, 200);
    assert.equal(r2.code, 200);
    assert.equal(r1.headers['Cache-Control'], 'no-store');
    assert.equal(b1.status, 'ok');
    assert.equal(b1.database, true);
    assert.equal(b2.discord, false);
});
