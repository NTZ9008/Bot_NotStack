const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { PrismaService } = require('../apps/backend/dist/prisma/prisma.service');
const { UsersService } = require('../apps/backend/dist/users/users.service');
const { AuditService } = require('../apps/backend/dist/audit/audit.service');
const { GuildsService } = require('../apps/backend/dist/guilds/guilds.service');
const { GuildAccessService } = require('../apps/backend/dist/guilds/guild-access.service');
const { PluginsService } = require('../apps/backend/dist/plugins/plugins.service');
const { BotConfigService } = require('../apps/backend/dist/bot-config/bot-config.service');
const { AUTH } = require('../apps/backend/dist/auth/auth.constants');

const url = process.env.XP_TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== '/notstack_xp_test') throw new Error('Use pnpm test:integration');

const HOME_GUILD = '910000000000000001';
const GUILD_A = '910000000000000002';
const GUILD_B = '910000000000000003';
const ALL_TEST_GUILDS = [HOME_GUILD, GUILD_A, GUILD_B];

const prisma = new PrismaService({ get: () => url });

function makeUsersService(adminSeed = {}, adminIds = new Set()) {
    const svc = new UsersService(prisma, {
        adminSeed,
        discord: { adminIds },
    });
    svc.logger = { log() {}, warn() {}, error() {} };
    return svc;
}

function makeAuditService(retentionDays = 180) {
    const svc = new AuditService(prisma, { get: () => retentionDays });
    svc.logger = { log() {}, warn() {}, error() {} };
    return svc;
}

before(async () => prisma.$connect());

beforeEach(async () => {
    await prisma.auditLog.deleteMany({ where: { OR: [{ guildId: { in: ALL_TEST_GUILDS } }, { action: { startsWith: 'platform_test.' } }] } });
    await prisma.user.deleteMany({
        where: {
            OR: [{ username: { startsWith: 'plat_' } }, { discordId: { startsWith: 'plat_discord_' } }],
        },
    });
    await prisma.guildPlugin.deleteMany({ where: { guildId: { in: ALL_TEST_GUILDS } } });
    await prisma.config.deleteMany({ where: { guildId: { in: ALL_TEST_GUILDS } } });
    await prisma.uptimeTarget.deleteMany({ where: { guildId: { in: ALL_TEST_GUILDS } } });
    await prisma.reactionRolePanel.deleteMany({ where: { guildId: { in: ALL_TEST_GUILDS } } });
    await prisma.pm25Monitor.deleteMany({ where: { guildId: { in: ALL_TEST_GUILDS } } });
    await prisma.ticket.deleteMany({ where: { guildId: { in: ALL_TEST_GUILDS } } });
    await prisma.guild.deleteMany({ where: { id: { in: ALL_TEST_GUILDS } } });
});

after(async () => prisma.$disconnect());

test('UsersService verifies passwords, locks after MAX_FAILED_LOGINS, respects disabled status, and seeds initial ADMIN once', async () => {
    await prisma.user.deleteMany({ where: { role: 'ADMIN' } });
    const seededUsers = makeUsersService({ username: 'plat_seed_admin', password: 'SeedPassword#2026' });
    await seededUsers.seedAdminFromEnv();
    const admin = await prisma.user.findUnique({ where: { username: 'plat_seed_admin' } });
    assert.ok(admin);
    assert.equal(admin.role, 'ADMIN');

    // Second seed call is a no-op once an ADMIN exists
    const secondSeed = makeUsersService({ username: 'plat_seed_admin_2', password: 'SeedPassword#2026' });
    await secondSeed.seedAdminFromEnv();
    assert.equal(await prisma.user.findUnique({ where: { username: 'plat_seed_admin_2' } }), null);

    // Valid password login updates lastLoginAt and clears failedLogins
    const member = await seededUsers.createPasswordUser({
        username: 'plat_member',
        password: 'CorrectPassword#1',
        role: 'USER',
        displayName: 'Platform Member',
    });
    const okLogin = await seededUsers.verifyPasswordLogin('PLAT_MEMBER', 'CorrectPassword#1');
    assert.equal(okLogin.ok, true);
    assert.ok(okLogin.user.lastLoginAt instanceof Date);

    // Repeated wrong passwords trigger account lockout at AUTH.MAX_FAILED_LOGINS
    for (let i = 1; i < AUTH.MAX_FAILED_LOGINS; i++) {
        const wrong = await seededUsers.verifyPasswordLogin('plat_member', 'WrongPassword!');
        assert.equal(wrong.ok, false);
        assert.equal(wrong.reason, 'invalid');
    }
    const lockTrigger = await seededUsers.verifyPasswordLogin('plat_member', 'WrongPassword!');
    assert.equal(lockTrigger.ok, false);
    assert.equal(lockTrigger.reason, 'locked');
    assert.equal(lockTrigger.justLocked, true);

    // Even with the right password, a locked account cannot log in until unlocked
    const blockedWhileLocked = await seededUsers.verifyPasswordLogin('plat_member', 'CorrectPassword#1');
    assert.equal(blockedWhileLocked.ok, false);
    assert.equal(blockedWhileLocked.reason, 'locked');

    // Unlocking and disabling account exposes 'disabled' only on valid password
    await seededUsers.update(member.id, { lockedUntil: null, failedLogins: 0, isActive: false });
    assert.equal((await seededUsers.verifyPasswordLogin('plat_member', 'WrongPassword!')).reason, 'invalid');
    assert.equal((await seededUsers.verifyPasswordLogin('plat_member', 'CorrectPassword#1')).reason, 'disabled');

    // Concurrent createDiscordUser calls resolve uniquely without throwing P2002
    const discordUsers = makeUsersService({}, new Set(['plat_discord_admin']));
    const [d1, d2] = await Promise.all([
        discordUsers.createDiscordUser({ id: 'plat_discord_owner', username: 'owner_dc', globalName: 'Owner DC', avatarUrl: null }, true),
        discordUsers.createDiscordUser({ id: 'plat_discord_owner', username: 'owner_dc', globalName: 'Owner DC', avatarUrl: null }, true),
    ]);
    assert.equal(d1.id, d2.id);
    assert.equal(d1.role, 'OWNER');

    const dcAdmin = await discordUsers.createDiscordUser({ id: 'plat_discord_admin', username: 'root_dc', globalName: null, avatarUrl: null }, false);
    assert.equal(dcAdmin.role, 'ADMIN');
});

test('AuditService persists redacted entries, filters by prefix/guild/query/cursor, and prunes expired records', async () => {
    const audit = makeAuditService(30);
    const users = makeUsersService();
    const actor = await users.createPasswordUser({
        username: 'plat_auditor',
        password: 'AuditPassword#123',
        role: 'ADMIN',
        displayName: 'Auditor',
    });

    const fakeReq = {
        user: actor,
        ip: '203.0.113.42',
        audit: { guildId: GUILD_A },
        get: (header) => (header === 'user-agent' ? 'NotStack-IntegrationTest/1.0' : undefined),
    };

    await audit.audit(fakeReq, {
        action: 'platform_test.config.save',
        targetType: 'config',
        targetId: 'LOG_CHANNEL_ID',
        metadata: { before: null, after: '123456789012345678', apiToken: 'must-not-persist' },
    });
    await audit.audit(fakeReq, {
        action: 'platform_test.plugin.install',
        guildId: GUILD_A,
        targetType: 'plugin',
        targetId: 'github-pr',
        success: true,
    });
    await audit.audit(fakeReq, {
        action: 'platform_test.auth.failed',
        guildId: GUILD_B,
        targetType: 'user',
        targetId: actor.id,
        success: false,
    });

    const guildAPage1 = await audit.query({ action: 'platform_test.', limit: 1 }, GUILD_A);
    assert.equal(guildAPage1.items.length, 1);
    assert.ok(guildAPage1.nextCursor !== null);
    assert.equal(guildAPage1.items[0].action, 'platform_test.plugin.install');

    const guildAPage2 = await audit.query({ action: 'platform_test.', limit: 5, cursor: guildAPage1.nextCursor }, GUILD_A);
    assert.equal(guildAPage2.items.length, 1);
    assert.equal(guildAPage2.nextCursor, null);
    assert.equal(guildAPage2.items[0].metadata.apiToken, '[REDACTED]');
    assert.equal(guildAPage2.items[0].actorName, 'plat_auditor');

    const failedOnly = await audit.query({ action: 'platform_test.', success: false, q: '203.0.113.42', limit: 10 });
    assert.equal(failedOnly.items.length, 1);
    assert.equal(failedOnly.items[0].guildId, GUILD_B);

    const actionsInGuildA = await audit.listActions(GUILD_A);
    assert.deepEqual(actionsInGuildA, ['platform_test.config.save', 'platform_test.plugin.install']);

    // Age one audit row past 30-day retention and verify deleteOld removes only old rows
    await prisma.auditLog.update({
        where: { id: failedOnly.items[0].id },
        data: { createdAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) },
    });
    const deleted = await audit.deleteOld();
    assert.ok(deleted.count >= 1);
    assert.equal(await prisma.auditLog.findUnique({ where: { id: failedOnly.items[0].id } }), null);
});

test('GuildsService, PluginsService, and BotConfigService coordinate multi-guild state and owner promotion in Postgres', async () => {
    const discordOffline = {
        ready: null,
        homeGuildId: HOME_GUILD,
        isHome: (id) => id === HOME_GUILD,
        guild: () => null,
        inviteUrl: () => null,
        fetchGuildChannel: async () => null,
    };
    const users = makeUsersService();
    const plugins = new PluginsService(prisma, discordOffline, { get: () => undefined });
    const access = new GuildAccessService(discordOffline, prisma);
    const guilds = new GuildsService(prisma, discordOffline, access, users, plugins);
    guilds.logger = { log() {}, warn() {}, error() {} };
    const botConfig = new BotConfigService(prisma, discordOffline);

    const makeDiscordGuild = (id, name, ownerId) => ({
        id,
        name,
        ownerId,
        memberCount: 25,
        iconURL: () => `https://cdn.discordapp.com/icons/${id}/icon.png`,
    });

    // 1) Sync active guilds, then sync with GUILD_B removed -> marks GUILD_B leftAt
    await guilds.syncAll([
        makeDiscordGuild(HOME_GUILD, 'NotStack Home', 'plat_discord_home'),
        makeDiscordGuild(GUILD_A, 'Alpha Guild', 'plat_discord_alpha'),
        makeDiscordGuild(GUILD_B, 'Beta Guild', 'plat_discord_beta'),
    ]);
    await guilds.syncAll([makeDiscordGuild(HOME_GUILD, 'NotStack Home', 'plat_discord_home'), makeDiscordGuild(GUILD_A, 'Alpha Guild', 'plat_discord_alpha')]);

    const betaRow = await prisma.guild.findUnique({ where: { id: GUILD_B } });
    assert.ok(betaRow.leftAt instanceof Date);

    // Offline ADMIN sees active guilds (HOME_GUILD first, then Alpha Guild) and excludes left GUILD_B
    const adminUser = await users.createPasswordUser({ username: 'plat_sysadmin', password: 'AdminPassword#1', role: 'ADMIN', displayName: 'SysAdmin' });
    const listed = await guilds.listForUser(adminUser);
    assert.equal(listed.botOnline, false);
    const visibleTestGuilds = listed.guilds.filter((g) => ALL_TEST_GUILDS.includes(g.id));
    assert.deepEqual(
        visibleTestGuilds.map((g) => [g.id, g.isHome, g.access]),
        [
            [HOME_GUILD, true, 'manage'],
            [GUILD_A, false, 'manage'],
        ],
    );

    // 2) promoteGuildOwnerIfEligible promotes USER -> OWNER unless manually changed by admin
    const eligibleOwner = await users.createDiscordUser({ id: 'plat_discord_alpha', username: 'alpha_owner', globalName: null, avatarUrl: null }, false);
    assert.equal(eligibleOwner.role, 'USER');
    await guilds.promoteGuildOwnerIfEligible('plat_discord_alpha');
    assert.equal((await users.findById(eligibleOwner.id)).role, 'OWNER');

    const demotedOwner = await users.createDiscordUser({ id: 'plat_discord_demoted', username: 'demoted', globalName: null, avatarUrl: null }, false);
    await prisma.auditLog.create({
        data: { action: 'user.update', targetType: 'user', targetId: String(demotedOwner.id), success: true },
    });
    await guilds.promoteGuildOwnerIfEligible('plat_discord_demoted');
    assert.equal((await users.findById(demotedOwner.id)).role, 'USER');

    // 3) Plugins install/uninstall persists in guild_plugins and enriches guilds.detail()
    await plugins.install(GUILD_A, 'github-pr', 'SysAdmin');
    await plugins.install(GUILD_A, 'uptime-monitor', 'SysAdmin');
    const detailBeforeUninstall = await guilds.detail(adminUser, GUILD_A);
    assert.deepEqual(detailBeforeUninstall.installedPlugins.sort(), ['github-pr', 'uptime-monitor']);

    await plugins.uninstall(GUILD_A, 'uptime-monitor');
    const uninstalledRow = await prisma.guildPlugin.findUnique({
        where: { guildId_pluginId: { guildId: GUILD_A, pluginId: 'uptime-monitor' } },
    });
    assert.equal(uninstalledRow.enabled, false);
    assert.deepEqual((await guilds.detail(adminUser, GUILD_A)).installedPlugins, ['github-pr']);

    // 4) BotConfigService isolates settings per guild and invalidates cache on update/remove
    await botConfig.update(GUILD_A, 'LOG_CHANNEL_ID', '123456789012345678');
    assert.equal(await botConfig.get(GUILD_A, 'LOG_CHANNEL_ID'), '123456789012345678');
    assert.equal(await botConfig.get(GUILD_B, 'LOG_CHANNEL_ID'), null);

    const rowsA = await botConfig.list(GUILD_A);
    assert.equal(rowsA.find((r) => r.key === 'LOG_CHANNEL_ID').value, '123456789012345678');
    await botConfig.remove(GUILD_A, 'LOG_CHANNEL_ID');
    assert.equal(await botConfig.get(GUILD_A, 'LOG_CHANNEL_ID'), null);
});

test('PostgreSQL cascade deletes and unique constraints hold across Uptime, ReactionRoles, PM2.5, and Tickets', async () => {
    // 1) UptimeTarget -> UptimeCheckLog cascade delete
    const target = await prisma.uptimeTarget.create({
        data: {
            guildId: GUILD_A,
            name: 'Main API',
            url: 'https://api.example.com/health',
            intervalMinutes: 5,
            channelId: '123456789012345678',
            logs: {
                create: [
                    { status: 'UP', statusCode: 200, latencyMs: 42 },
                    { status: 'DOWN', statusCode: 503, latencyMs: 1200, error: 'Service Unavailable' },
                ],
            },
        },
    });
    assert.equal(await prisma.uptimeCheckLog.count({ where: { targetId: target.id } }), 2);
    await prisma.uptimeTarget.delete({ where: { id: target.id } });
    assert.equal(await prisma.uptimeCheckLog.count({ where: { targetId: target.id } }), 0);

    // 2) ReactionRolePanel -> ReactionRoleItem cascade delete
    const panel = await prisma.reactionRolePanel.create({
        data: {
            guildId: GUILD_A,
            channelId: '123456789012345678',
            title: 'Select Roles',
            items: {
                create: [
                    { roleId: '222222222222222221', label: 'Developer', sortOrder: 0 },
                    { roleId: '222222222222222222', label: 'Designer', sortOrder: 1 },
                ],
            },
        },
    });
    assert.equal(await prisma.reactionRoleItem.count({ where: { panelId: panel.id } }), 2);
    await prisma.reactionRolePanel.delete({ where: { id: panel.id } });
    assert.equal(await prisma.reactionRoleItem.count({ where: { panelId: panel.id } }), 0);

    // 3) Pm25Monitor -> Pm25ReadingLog cascade delete
    const monitor = await prisma.pm25Monitor.create({
        data: {
            guildId: GUILD_A,
            name: 'Bangkok Central',
            lat: 13.7563,
            lon: 100.5018,
            channelId: '123456789012345678',
            logs: { create: [{ pm25: 28.4, pm10: 45.1, aqi: 72, source: 'air4thai' }] },
        },
    });
    assert.equal(await prisma.pm25ReadingLog.count({ where: { monitorId: monitor.id } }), 1);
    await prisma.pm25Monitor.delete({ where: { id: monitor.id } });
    assert.equal(await prisma.pm25ReadingLog.count({ where: { monitorId: monitor.id } }), 0);

    // 4) Ticket unique constraint (guildId, ticketNumber) isolates numbering per guild
    await prisma.ticket.create({ data: { guildId: GUILD_A, ticketNumber: 1, openerId: '333333333333333333', subject: 'Billing' } });
    await prisma.ticket.create({ data: { guildId: GUILD_B, ticketNumber: 1, openerId: '333333333333333333', subject: 'Other guild #1' } });
    await assert.rejects(
        () => prisma.ticket.create({ data: { guildId: GUILD_A, ticketNumber: 1, openerId: '444444444444444444' } }),
        (err) => err.code === 'P2002',
    );
});
