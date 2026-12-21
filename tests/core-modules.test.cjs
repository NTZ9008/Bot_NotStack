const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');
const { ChannelType, Collection } = req('discord.js');

const { BotConfigModule } = require('../apps/backend/dist/bot-config/bot-config.module');
const { UpdateConfigDto } = require('../apps/backend/dist/bot-config/dto/update-config.dto');
const { BotConfigController } = require('../apps/backend/dist/bot-config/bot-config.controller');
const { BotConfigService } = require('../apps/backend/dist/bot-config/bot-config.service');

const { GuildsModule } = require('../apps/backend/dist/guilds/guilds.module');
const { GuildAccessGuard } = require('../apps/backend/dist/guilds/guards/guild-access.guard');
const { GuildAccessService } = require('../apps/backend/dist/guilds/guild-access.service');
const { GuildsService } = require('../apps/backend/dist/guilds/guilds.service');
const { GuildsListController, GuildsController } = require('../apps/backend/dist/guilds/guilds.controller');
const { GuildSyncListener } = require('../apps/backend/dist/guilds/listeners/guild-sync.listener');

const { UsersModule } = require('../apps/backend/dist/users/users.module');
const { CreateUserDto } = require('../apps/backend/dist/users/dto/create-user.dto');
const { UpdateUserDto } = require('../apps/backend/dist/users/dto/update-user.dto');
const { nameOf, publicUser } = require('../apps/backend/dist/users/user.mapper');
const { UsersService } = require('../apps/backend/dist/users/users.service');
const { UsersController } = require('../apps/backend/dist/users/users.controller');

const { HealthController } = require('../apps/backend/dist/health/health.controller');
const { LogFilesModule } = require('../apps/backend/dist/log-files/log-files.module');
const { LogFilesController } = require('../apps/backend/dist/log-files/log-files.controller');
const { LogFilesService } = require('../apps/backend/dist/log-files/log-files.service');

test('BotConfigService defaults, validation, concurrent coalescing, and BotConfigController audit before/after', async () => {
    assert.ok(BotConfigModule);
    assert.ok(UpdateConfigDto.schema);

    const rows = new Map();
    let findManyCalls = 0;
    const prisma = {
        config: {
            findMany: async () => {
                findManyCalls++;
                return [...rows.entries()].map(([key, value]) => ({ key, value }));
            },
            upsert: async ({ where, create, update }) => {
                rows.set(where.guildId_key.key, update.value ?? create.value);
            },
            deleteMany: async ({ where }) => {
                rows.delete(where.key);
            },
        },
    };
    const discord = {
        ready: true,
        isHome: (gid) => gid === 'home-g',
        fetchGuildChannel: async (_gid, cid) => (cid === '12345678901234567' ? { id: cid } : null),
    };

    const service = new BotConfigService(prisma, discord);
    assert.equal(await service.isEnabled('home-g', 'ANTI_SPAM_ENABLED'), true);
    assert.equal(await service.isEnabled('other-g', 'ANTI_SPAM_ENABLED'), false);

    // Concurrent calls share one DB query
    findManyCalls = 0;
    await Promise.all([service.get('g-co', 'ANTI_SPAM_ENABLED'), service.get('g-co', 'LOG_CHANNEL_ID')]);
    assert.equal(findManyCalls, 1);

    // Validation failures
    await assert.rejects(service.update('g-co', 'NO_SUCH_KEY', '1'), /ไม่รู้จัก config key/);
    await assert.rejects(service.update('g-co', 'LOG_CHANNEL_ID', 'bad'), /Channel ID ไม่ถูกต้อง/);
    await assert.rejects(service.update('g-co', 'LOG_CHANNEL_ID', '99999999999999999'), /ไม่พบห้องนี้ในเซิร์ฟเวอร์/);
    await assert.rejects(service.update('g-co', 'ANTI_SPAM_ENABLED', 'yes'), /true หรือ false/);

    // Valid updates & controller
    const ctrl = new BotConfigController(service);
    const audit = {};
    const res = await ctrl.update('g-co', { key: 'LOG_CHANNEL_ID', value: '12345678901234567' }, audit);
    assert.equal(res.success, true);
    assert.equal('before' in audit.extra, true);
    assert.equal(await service.get('g-co', 'LOG_CHANNEL_ID'), '12345678901234567');
    assert.ok((await ctrl.list('g-co')).length > 0);

    await service.remove('g-co', 'LOG_CHANNEL_ID');
    assert.equal(await service.get('g-co', 'LOG_CHANNEL_ID'), null);
});

test('GuildsModule, GuildAccessGuard, GuildAccessService offline, GuildsService, Controllers, and GuildSyncListener', async () => {
    assert.ok(GuildsModule);

    // GuildAccessGuard
    const makeCtx = (guildId, user) => {
        const reqObj = { params: { guildId }, user, audit: {} };
        return {
            reqObj,
            ctx: {
                getHandler: () => ({}),
                getClass: () => ({}),
                switchToHttp: () => ({ getRequest: () => reqObj }),
            },
        };
    };

    let resolvedLevel = 'view';
    let requiredLevel = undefined;
    const guard = new GuildAccessGuard(
        { getAllAndOverride: () => requiredLevel },
        { resolve: async () => resolvedLevel },
    );

    await assert.rejects(() => guard.canActivate(makeCtx('not-a-snowflake', { id: 1 }).ctx), /ไม่พบเซิร์ฟเวอร์นี้/);
    assert.equal(await guard.canActivate(makeCtx('12345678901234567', null).ctx), false);
    await assert.rejects(() => guard.canActivate(makeCtx('12345678901234567', { id: 1 }).ctx), /OWNER หรือ ADMIN/);

    requiredLevel = 'view';
    const ok = makeCtx('12345678901234567', { id: 1 });
    assert.equal(await guard.canActivate(ok.ctx), true);
    assert.equal(ok.reqObj.audit.guildId, '12345678901234567');

    // GuildAccessService offline
    const accessSvc = new GuildAccessService(
        { ready: null, guild: () => null },
        {
            guild: {
                findUnique: async ({ where }) => (where.id === '12345678901234567' ? { id: where.id, leftAt: null } : null),
                count: async () => 2,
            },
        },
    );
    assert.equal(await accessSvc.resolve({ role: 'ADMIN', discordId: null }, '12345678901234567'), 'manage');
    assert.equal(await accessSvc.resolve({ role: 'USER', discordId: null }, '12345678901234567'), null);
    await assert.rejects(() => accessSvc.resolve({ role: 'USER', discordId: '111' }, '12345678901234567'), /บอทยังไม่ออนไลน์/);
    assert.equal(await accessSvc.hasManagedGuild('111'), true);

    // GuildsService offline + promotion + controller endpoints
    let promotedRole = null;
    let auditDemotionCount = 0;
    const guildsSvc = new GuildsService(
        {
            guild: {
                findMany: async () => [{ id: '12345678901234567', name: 'Server A', icon: null, memberCount: 10, leftAt: null }],
                findUnique: async () => ({ id: '12345678901234567', name: 'Server A', icon: null, memberCount: 10, leftAt: null }),
                upsert: async () => {},
                updateMany: async () => {},
            },
            auditLog: { count: async () => auditDemotionCount },
        },
        {
            ready: null,
            homeGuildId: '12345678901234567',
            isHome: (id) => id === '12345678901234567',
            guild: () => null,
            inviteUrl: () => null,
        },
        { resolve: async () => 'manage' },
        {
            findByDiscordId: async () => ({ id: 5, role: 'USER' }),
            update: async (_id, data) => {
                promotedRole = data.role;
            },
        },
        { getInstalledIds: async () => ['savings-goal'] },
    );

    const listOffline = await guildsSvc.listForUser({ role: 'ADMIN', discordId: null });
    assert.equal(listOffline.botOnline, false);
    assert.equal(listOffline.guilds.length, 1);

    const detailOffline = await guildsSvc.detail({ role: 'ADMIN', discordId: null }, '12345678901234567');
    assert.deepEqual(detailOffline.installedPlugins, ['savings-goal']);

    await guildsSvc.promoteGuildOwnerIfEligible('owner-1');
    assert.equal(promotedRole, 'OWNER');

    promotedRole = null;
    auditDemotionCount = 1;
    await guildsSvc.promoteGuildOwnerIfEligible('owner-1');
    assert.equal(promotedRole, null, 'must respect admin demotion');

    const listCtrl = new GuildsListController(guildsSvc);
    assert.equal((await listCtrl.list({ role: 'ADMIN', discordId: null })).guilds.length, 1);

    // GuildsController channels/roles/voiceChannels/searchMembers
    const mockGuild = {
        id: '12345678901234567',
        channels: {
            cache: new Collection([
                ['c1', { id: 'c1', name: 'general', type: ChannelType.GuildText, parent: { name: 'Main' }, position: 1, isSendable: () => true }],
                ['v1', { id: 'v1', name: 'Lounge', type: ChannelType.GuildVoice, parent: null, position: 2, isSendable: () => true }],
            ]),
        },
        roles: {
            cache: new Collection([
                ['12345678901234567', { id: '12345678901234567', name: '@everyone', hexColor: '#000000', rawPosition: 0 }],
                ['r1', { id: 'r1', name: 'Mod', hexColor: '#ff0000', rawPosition: 5 }],
            ]),
        },
        members: {
            fetch: async () =>
                new Collection([
                    ['u1', { id: 'u1', displayName: 'Alice', nickname: null, user: { bot: false, globalName: 'Alice', username: 'alice', tag: 'alice', displayAvatarURL: () => 'av' } }],
                    ['b1', { id: 'b1', displayName: 'Bot', nickname: null, user: { bot: true, globalName: null, username: 'bot', tag: 'bot', displayAvatarURL: () => 'av' } }],
                ]),
        },
    };
    const guildsCtrl = new GuildsController(guildsSvc, { requireGuild: () => mockGuild });
    assert.equal(guildsCtrl.channels('12345678901234567').length, 2);
    assert.equal(guildsCtrl.roles('12345678901234567').length, 1);
    assert.equal(guildsCtrl.voiceChannels('12345678901234567').length, 1);
    assert.deepEqual(await guildsCtrl.searchMembers('12345678901234567', '   '), []);
    assert.equal((await guildsCtrl.searchMembers('12345678901234567', 'ali')).length, 1);

    // GuildSyncListener ignores unavailable guild outage
    let leftCalled = 0;
    const syncListener = new GuildSyncListener(
        {
            upsert: async () => {},
            promoteGuildOwnerIfEligible: async () => {},
            markLeft: async () => {
                leftCalled++;
            },
            syncAll: async () => {},
        },
        { forgetGuild() {}, forget() {} },
    );
    await syncListener.onLeave({ id: 'g1', available: false });
    assert.equal(leftCalled, 0);
    await syncListener.onLeave({ id: 'g1', available: true });
    assert.equal(leftCalled, 1);
});

test('Users mapper, UsersService, and UsersController enforce self-protection and P2002 conflicts', async () => {
    assert.ok(UsersModule);
    assert.ok(CreateUserDto.schema);
    assert.ok(UpdateUserDto.schema);

    assert.equal(nameOf({ id: 1, displayName: 'Disp', username: 'u', discordUsername: 'dc' }), 'Disp');
    assert.equal(nameOf({ id: 2, displayName: null, username: null, discordUsername: 'dc' }), 'dc');
    assert.equal(nameOf({ id: 3, displayName: null, username: null, discordUsername: null }), 'user#3');

    const pub = publicUser({
        id: 1,
        username: 'alice',
        displayName: 'Alice',
        role: 'ADMIN',
        isActive: true,
        passwordHash: 'hash',
        discordId: null,
        discordUsername: null,
        discordAvatar: null,
        lockedUntil: new Date(Date.now() + 60_000),
        lastLoginAt: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    assert.equal(pub.hasPassword, true);
    assert.ok(pub.lockedUntil);
    assert.equal('passwordHash' in pub, false);

    // UsersController self-guards & duplicate username conflict
    const targetUser = {
        id: 2,
        username: 'bob',
        displayName: 'Bob',
        role: 'USER',
        isActive: true,
        passwordHash: 'h',
        discordId: null,
        discordUsername: null,
        discordAvatar: null,
        lockedUntil: new Date(Date.now() + 60_000),
        lastLoginAt: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        tokenVersion: 1,
    };
    const audits = [];
    let revokedCount = 0;
    const ctrl = new UsersController(
        {
            user: {
                findMany: async () => [{ ...targetUser, _count: { sessions: 2 }, failedLogins: 1 }],
            },
        },
        {
            createPasswordUser: async () => {
                const e = new Error('dup');
                e.code = 'P2002';
                throw e;
            },
            findById: async (id) => (id === 1 ? { ...targetUser, id: 1, role: 'ADMIN' } : id === 2 ? targetUser : null),
            update: async (_id, data) => ({ ...targetUser, ...data }),
            bumpTokenVersion: async () => {},
            delete: async () => {},
        },
        {
            revokeAllForUser: async () => {
                revokedCount++;
                return 2;
            },
        },
        { audit: async (_req, entry) => audits.push(entry) },
    );

    const listed = await ctrl.list({ id: 2 });
    assert.equal(listed[0].isSelf, true);
    await assert.rejects(() => ctrl.create({ username: 'bob', password: 'Password123!', role: 'USER' }, {}), /ถูกใช้แล้ว/);
    await assert.rejects(() => ctrl.update('1', { role: 'USER' }, { id: 1 }, {}), /เปลี่ยน role ของตัวเอง/);
    await assert.rejects(() => ctrl.update('1', { isActive: false }, { id: 1 }, {}), /ปิดบัญชีของตัวเอง/);
    await assert.rejects(() => ctrl.remove('1', { id: 1 }, {}), /ลบบัญชีของตัวเอง/);

    // Unlock & deactivate revokes tokens
    await ctrl.update('2', { isActive: false, unlock: true }, { id: 1 }, {});
    assert.equal(revokedCount, 1);
    assert.equal(audits.at(-1).action, 'user.update');

    // No-op update writes nothing
    const beforeAuditCount = audits.length;
    await ctrl.update('2', {}, { id: 1 }, {});
    assert.equal(audits.length, beforeAuditCount);

    // UsersService createDiscordUser race fallback
    const svc = new UsersService(
        {
            user: {
                create: async () => {
                    const e = new Error('dup');
                    e.code = 'P2002';
                    throw e;
                },
                findUnique: async () => ({ id: 9, discordId: 'dc1', role: 'OWNER' }),
            },
        },
        { discord: { adminIds: new Set() }, adminSeed: {} },
    );
    const raced = await svc.createDiscordUser({ id: 'dc1', username: 'dc', globalName: null, avatarUrl: null }, true);
    assert.equal(raced.id, 9);
});

test('HealthController $transaction rejection and LogFilesController/Service traversal & missing-dir guards', async () => {
    assert.ok(LogFilesModule);

    // HealthController $transaction error -> 503 + Cache-Control: no-store
    const healthHeaders = {};
    let healthStatus = 200;
    const healthCtrl = new HealthController(
        {
            $transaction: async () => {
                throw new Error('timeout');
            },
        },
        { ready: null },
    );
    const body = await healthCtrl.check({
        setHeader: (k, v) => {
            healthHeaders[k] = v;
        },
        status: (code) => {
            healthStatus = code;
        },
    });
    assert.equal(healthStatus, 503);
    assert.equal(body.database, false);
    assert.equal(healthHeaders['Cache-Control'], 'no-store');

    // LogFilesService missing directory & path traversal rejection
    const tmpDir = path.join(os.tmpdir(), `notstack-logs-${Date.now()}`);
    const logSvc = new LogFilesService({ get: () => tmpDir });
    const logCtrl = new LogFilesController(logSvc);

    assert.deepEqual(await logCtrl.list(), []);
    await assert.rejects(async () => logCtrl.read('../secret.txt'), /Invalid file type/);
    await assert.rejects(async () => logCtrl.read('../../2026-01-01.log'), /Log file not found/);

    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '2026-12-20.log'), 'hello log\n');
    const logOut = await logCtrl.read('2026-12-20.log');
    assert.equal(typeof logOut === 'string' ? logOut : logOut.content, 'hello log\n');
    fs.rmSync(tmpDir, { recursive: true, force: true });
});
