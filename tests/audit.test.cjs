const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const path = require('node:path');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');

const { AuditModule } = require('../apps/backend/dist/audit/audit.module');
const { AuditLogQueryDto } = require('../apps/backend/dist/audit/dto/audit-log-query.dto');
const { AuditController, GuildAuditController } = require('../apps/backend/dist/audit/audit.controller');
const { AuditService, sanitize } = require('../apps/backend/dist/audit/audit.service');
const { AuditInterceptor } = require('../apps/backend/dist/audit/interceptors/audit.interceptor');
const { AuditRecorderMiddleware } = require('../apps/backend/dist/audit/middleware/audit-recorder.middleware');

test('AuditModule, DTO, and sanitize redact secrets, cap depth, slice arrays, and truncate strings', () => {
    assert.ok(AuditModule);
    assert.ok(AuditLogQueryDto.schema);

    const longStr = 'a'.repeat(600);
    const out = sanitize({
        password: 'secret',
        apiKey: 'k123',
        authorization: 'Bearer xyz',
        normal: longStr,
        when: new Date('2026-01-01T00:00:00.000Z'),
        list: Array.from({ length: 60 }, (_, i) => i),
        deep: { a: { b: { c: { d: { e: 'too-deep' } } } } },
    });

    assert.equal(out.password, '[REDACTED]');
    assert.equal(out.apiKey, '[REDACTED]');
    assert.equal(out.authorization, '[REDACTED]');
    assert.equal(out.normal.length, 501);
    assert.ok(out.normal.endsWith('…'));
    assert.equal(out.when, '2026-01-01T00:00:00.000Z');
    assert.equal(out.list.length, 50);
    assert.equal(out.deep.a.b.c, '[…]');
});

test('AuditService audit, query filters/cursor pagination, listActions, and deleteOld', async () => {
    const created = [];
    let queryArgs = null;
    let deletedWhere = null;
    let throwOnCreate = false;

    const now = new Date('2026-06-01T10:00:00.000Z');
    const prisma = {
        auditLog: {
            create: async ({ data }) => {
                if (throwOnCreate) throw new Error('db fail');
                created.push(data);
            },
            findMany: async (args) => {
                queryArgs = args;
                return [
                    { id: 10, guildId: 'g1', actorId: 1, actorName: 'admin', action: 'config.update', targetType: null, targetId: 'k', details: {}, ip: '1.2.3.4', userAgent: 'ua', success: true, createdAt: now },
                    { id: 9, guildId: 'g1', actorId: 1, actorName: 'admin', action: 'config.update', targetType: null, targetId: 'k2', details: {}, ip: '1.2.3.4', userAgent: 'ua', success: true, createdAt: now },
                    { id: 8, guildId: 'g1', actorId: 1, actorName: 'admin', action: 'config.update', targetType: null, targetId: 'k3', details: {}, ip: '1.2.3.4', userAgent: 'ua', success: true, createdAt: now },
                ];
            },
            groupBy: async () => [{ action: 'config.update' }, { action: 'fund.create' }],
            deleteMany: async ({ where }) => {
                deletedWhere = where;
            },
        },
    };

    const service = new AuditService(prisma, { get: () => 90 });
    const errors = [];
    service.logger = { error: (m) => errors.push(m) };

    // Actor fallback chain: username -> @discordUsername -> user#id -> null
    const getHeader = () => 'jest';
    await service.audit({ user: { id: 1, username: 'alice' }, ip: '127.0.0.1', get: getHeader, audit: { guildId: 'g1' } }, { action: 'test.one', targetId: 99 });
    await service.audit({ user: { id: 2, username: null, discordUsername: 'dc_bob' }, get: getHeader }, { action: 'test.two', guildId: 'g2' });
    await service.audit({ user: { id: 3, username: null, discordUsername: null }, get: getHeader }, { action: 'test.three' });
    await service.audit(null, { action: 'test.system', actor: null });

    assert.equal(created[0].actorName, 'alice');
    assert.equal(created[0].guildId, 'g1');
    assert.equal(created[0].targetId, '99');
    assert.equal(created[1].actorName, '@dc_bob');
    assert.equal(created[1].guildId, 'g2');
    assert.equal(created[2].actorName, 'user#3');
    assert.equal(created[3].actorId, null);

    // Swallows prisma error
    throwOnCreate = true;
    await service.audit(null, { action: 'test.fail' });
    assert.equal(errors.length, 1);

    // Query with prefix action, q, success, cursor, and limit pagination
    const page = await service.query({ action: 'config.', q: 'admin', success: true, cursor: 50, limit: 2 }, 'g1');
    assert.equal(page.items.length, 2);
    assert.equal(page.nextCursor, 9);
    assert.deepEqual(queryArgs.where.action, { startsWith: 'config.' });
    assert.equal(queryArgs.where.guildId, 'g1');
    assert.equal(queryArgs.where.success, true);

    assert.deepEqual(await service.listActions('g1'), ['config.update', 'fund.create']);

    await service.deleteOld();
    assert.ok(deletedWhere.createdAt.lt instanceof Date);

    // Controllers delegate cleanly
    const adminCtrl = new AuditController(service);
    const guildCtrl = new GuildAuditController(service);
    assert.equal((await adminCtrl.list({ limit: 2 })).items.length, 2);
    assert.deepEqual(await adminCtrl.actions(), ['config.update', 'fund.create']);
    assert.equal((await guildCtrl.list('g1', { limit: 2 })).items.length, 2);
    assert.deepEqual(await guildCtrl.actions('g1'), ['config.update', 'fund.create']);
});

test('AuditInterceptor and AuditRecorderMiddleware respect SkipAudit, Buffer bodies, and non-API skips', async () => {
    const reqObj = { audit: {} };
    let metaValue = false;
    const reflector = { getAllAndOverride: () => metaValue };
    const interceptor = new AuditInterceptor(reflector);
    const next = { handle: () => 'ok' };

    // Non-HTTP skipped
    assert.equal(interceptor.intercept({ getType: () => 'ws' }, next), 'ok');
    assert.equal(reqObj.audit.skip, undefined);

    // @SkipAudit sets skip = true
    const httpCtx = {
        getType: () => 'http',
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => reqObj }),
    };
    interceptor.intercept(httpCtx, next);
    assert.equal(reqObj.audit.skip, true);

    // @Audit('x.y') sets action when not already set
    const reqObj2 = { audit: {} };
    metaValue = 'custom.action';
    interceptor.intercept({ ...httpCtx, switchToHttp: () => ({ getRequest: () => reqObj2 }) }, next);
    assert.equal(reqObj2.audit.action, 'custom.action');

    // Middleware skips GET, /api/auth, /api/admin, and records normalized guild POST with Buffer body
    const recorded = [];
    const mw = new AuditRecorderMiddleware({ audit: async (_req, entry) => recorded.push(entry) });
    const runMw = (req, statusCode = 200) => {
        const res = new EventEmitter();
        res.statusCode = statusCode;
        let nextCalled = false;
        mw.use(req, res, () => {
            nextCalled = true;
        });
        assert.equal(nextCalled, true);
        res.emit('finish');
    };

    runMw({ method: 'GET', originalUrl: '/api/guilds/12345678901234567/config', user: { id: 1 } });
    runMw({ method: 'POST', originalUrl: '/api/auth/login', user: { id: 1 } });
    runMw({ method: 'POST', originalUrl: '/api/admin/users', user: { id: 1 } });
    assert.equal(recorded.length, 0);

    runMw(
        {
            method: 'POST',
            originalUrl: '/api/guilds/12345678901234567/settings',
            user: { id: 1, username: 'admin' },
            body: Buffer.from('raw-bytes'),
            audit: {},
        },
        400,
    );
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].action, 'api.post /api/guilds/:guildId/settings');
    assert.equal(recorded[0].success, false);
    assert.equal(recorded[0].details, undefined);
});
