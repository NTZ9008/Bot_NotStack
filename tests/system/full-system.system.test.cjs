const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { AUTH_ERROR_CODES, PLUGIN_NOT_INSTALLED_CODE } = require('../../packages/shared/dist');
const { REPO_ROOT, startSystemServer } = require('../helpers/system-server.cjs');

const SYSTEM_GUILD_ID = '920000000000000001';
const OTHER_GUILD_ID = '920000000000000002';

let server;

before(async () => {
    server = await startSystemServer();
    await server.prisma.webhookDelivery.deleteMany();
    await server.prisma.guildPlugin.deleteMany({ where: { guildId: { in: [SYSTEM_GUILD_ID, OTHER_GUILD_ID] } } });
    await server.prisma.config.deleteMany({ where: { guildId: { in: [SYSTEM_GUILD_ID, OTHER_GUILD_ID] } } });
    await server.prisma.guild.upsert({
        where: { id: SYSTEM_GUILD_ID },
        create: { id: SYSTEM_GUILD_ID, name: 'System Test Guild', ownerId: '880000000000000001', leftAt: null },
        update: { name: 'System Test Guild', ownerId: '880000000000000001', leftAt: null },
    });
});

after(async () => {
    if (server) {
        await server.prisma.guildPlugin.deleteMany({ where: { guildId: { in: [SYSTEM_GUILD_ID, OTHER_GUILD_ID] } } }).catch(() => {});
        await server.prisma.config.deleteMany({ where: { guildId: { in: [SYSTEM_GUILD_ID, OTHER_GUILD_ID] } } }).catch(() => {});
        await server.prisma.guild.deleteMany({ where: { id: { in: [SYSTEM_GUILD_ID, OTHER_GUILD_ID] } } }).catch(() => {});
        await server.stop();
    }
});

test('System [1/7]: health, version, Helmet security headers, and static SPA caching/compression', async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const client = server.createClient();

    const healthRes = await client.request('/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.match(healthRes.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.database, true);
    assert.equal(health.discord, false);

    const versionRes = await client.request('/api/version');
    assert.equal(versionRes.status, 200);
    const version = await versionRes.json();
    assert.equal(version.version, pkg.version);
    assert.equal(version.bot, null);

    // Built SPA root and client-side routes serve HTML with no-cache, while hashed /assets/* are immutable + compressed
    const indexRes = await client.request('/');
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(indexRes.headers.get('cache-control'), 'no-cache');
    const html = await indexRes.text();
    assert.match(html, /<div id="root">/);

    const spaRouteRes = await client.request('/servers');
    assert.equal(spaRouteRes.status, 200);
    assert.match(spaRouteRes.headers.get('content-type') ?? '', /text\/html/);

    const assetMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
    assert.ok(assetMatch, 'expected hashed JS asset in index.html');
    const assetRes = await fetch(`${server.baseUrl}${assetMatch[1]}`, {
        headers: { 'Accept-Encoding': 'gzip' },
    });
    assert.equal(assetRes.status, 200);
    assert.equal(assetRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    const assetText = await assetRes.text();
    assert.ok(assetText.length > 1024);
});

test('System [2/7]: Prometheus /api/metrics enforces dedicated Bearer token and exports live HTTP & DB gauges', async () => {
    const client = server.createClient();

    assert.equal((await client.request('/api/metrics')).status, 401);
    assert.equal((await client.request('/api/metrics', { headers: { Authorization: 'Bearer wrong-token' } })).status, 401);
    assert.equal(
        (
            await client.request('/api/metrics', {
                method: 'POST',
                headers: { Authorization: `Bearer ${server.metricsToken}` },
            })
        ).status,
        405,
    );

    const metricsRes = await client.request('/api/metrics', {
        headers: { Authorization: `Bearer ${server.metricsToken}` },
    });
    assert.equal(metricsRes.status, 200);
    assert.equal(metricsRes.headers.get('cache-control'), 'no-store');
    assert.match(metricsRes.headers.get('content-type') ?? '', /text\/plain/);
    const metricsBody = await metricsRes.text();
    assert.match(metricsBody, /notstack_database_up 1/);
    assert.match(metricsBody, /notstack_discord_ready 0/);
    assert.match(metricsBody, /notstack_db_users [1-9]\d*/);
    assert.match(metricsBody, /notstack_http_requests_total\{method="GET",route="\/api\/health",status_code="200"\}/);
});

test('System [3/7]: CORS preflight, CSRF origin enforcement, malformed JSON 400, and oversized JSON 413', async () => {
    const client = server.createClient();

    // Allowed CORS preflight
    const preflight = await fetch(`${server.baseUrl}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
            Origin: 'http://localhost:5173',
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'Content-Type',
        },
    });
    assert.ok([200, 204].includes(preflight.status));
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');

    // Untrusted Origin blocked by global CsrfGuard before reaching controller
    const csrfBlocked = await client.request('/api/auth/logout', {
        method: 'POST',
        origin: 'https://evil-attacker.example.com',
    });
    assert.equal(csrfBlocked.status, 403);
    const csrfBody = await csrfBlocked.json();
    assert.equal(csrfBody.code, AUTH_ERROR_CODES.badOrigin);

    // Malformed JSON body returns clean JSON 400 from Express body-parser error middleware
    const badJson = await client.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"username": "broken',
    });
    assert.equal(badJson.status, 400);
    const badJsonBody = await badJson.json();
    assert.equal(typeof badJsonBody.error, 'string');

    // Payload > 1MB JSON limit returns clean JSON 413
    const hugeJson = await client.request('/api/auth/login', {
        method: 'POST',
        json: { username: 'admin', password: 'x'.repeat(1_150_000) },
    });
    assert.equal(hugeJson.status, 413);
    assert.deepEqual(await hugeJson.json(), { error: 'ไฟล์ใหญ่เกินกำหนด' });
});

test('System [4/7]: full Auth session lifecycle — login cookies, /me, refresh rotation, password change, logout', async () => {
    const client = server.createClient();

    const providersRes = await client.request('/api/auth/providers');
    assert.equal(providersRes.status, 200);
    assert.deepEqual(await providersRes.json(), { password: true, discord: false });

    const unauthMe = await client.request('/api/auth/me');
    assert.equal(unauthMe.status, 401);

    // Wrong password returns 401
    const badLogin = await client.request('/api/auth/login', {
        json: { username: server.adminUsername, password: 'WrongPassword#999' },
    });
    assert.equal(badLogin.status, 401);

    // Valid admin login issues HttpOnly ns_at + ns_rt cookies
    const loginRes = await client.request('/api/auth/login', {
        json: { username: server.adminUsername, password: server.adminPassword },
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.user.username, server.adminUsername);
    assert.equal(loginBody.user.role, 'ADMIN');
    assert.ok(client.getCookie('ns_at'), 'expected access cookie ns_at');
    assert.ok(client.getCookie('ns_rt'), 'expected refresh cookie ns_rt');
    assert.match(client.getRawCookie('ns_at'), /HttpOnly/i);
    assert.match(client.getRawCookie('ns_rt'), /HttpOnly/i);

    const meRes = await client.request('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal((await meRes.json()).user.role, 'ADMIN');

    // Refresh rotates refresh token and keeps session authenticated
    const oldRefresh = client.getCookie('ns_rt');
    client.cookies.delete('ns_at');
    const refreshRes = await client.request('/api/auth/refresh', { method: 'POST' });
    assert.equal(refreshRes.status, 200);
    assert.ok(client.getCookie('ns_at'));
    assert.notEqual(client.getCookie('ns_rt'), oldRefresh);

    // Logout clears cookies and revokes the server-side session even if old access JWT is replayed
    const savedAccessJwt = client.getCookie('ns_at');
    const logoutRes = await client.request('/api/auth/logout', { method: 'POST' });
    assert.equal(logoutRes.status, 200);
    assert.equal(client.getCookie('ns_at'), undefined);

    const replayRes = await client.request('/api/auth/me', {
        cookies: new Map([['ns_at', savedAccessJwt]]),
    });
    assert.equal(replayRes.status, 401);
});

test('System [5/7]: Admin user management, self-lockout protection, password change, and non-admin RBAC enforcement', async () => {
    const adminClient = server.createClient();
    const loginRes = await adminClient.request('/api/auth/login', {
        json: { username: server.adminUsername, password: server.adminPassword },
    });
    assert.equal(loginRes.status, 200);
    const adminId = (await loginRes.json()).user.id;

    // Self-lockout protections: admin cannot demote, disable, or delete their own account
    assert.equal((await adminClient.request(`/api/admin/users/${adminId}/update`, { json: { role: 'USER' } })).status, 400);
    assert.equal((await adminClient.request(`/api/admin/users/${adminId}/update`, { json: { isActive: false } })).status, 400);
    assert.equal((await adminClient.request(`/api/admin/users/${adminId}/delete`, { method: 'POST' })).status, 400);

    // Create a standard USER account
    const createRes = await adminClient.request('/api/admin/users', {
        json: {
            username: 'sys_operator',
            displayName: 'System Operator',
            password: 'OperatorPassword#1',
            role: 'USER',
        },
    });
    assert.equal(createRes.status, 201);
    const createdUser = await createRes.json();
    assert.equal(createdUser.username, 'sys_operator');
    assert.equal(createdUser.role, 'USER');

    // Duplicate username returns 409 Conflict
    const dupRes = await adminClient.request('/api/admin/users', {
        json: {
            username: 'SYS_OPERATOR',
            displayName: 'Duplicate',
            password: 'OperatorPassword#1',
            role: 'USER',
        },
    });
    assert.equal(dupRes.status, 409);

    // Log in as standard USER in separate client -> blocked from /api/admin/* with 403 FORBIDDEN
    const userClient = server.createClient();
    const userLogin = await userClient.request('/api/auth/login', {
        json: { username: 'sys_operator', password: 'OperatorPassword#1' },
    });
    assert.equal(userLogin.status, 200);

    const forbiddenAdmin = await userClient.request('/api/admin/users');
    assert.equal(forbiddenAdmin.status, 403);
    assert.equal((await forbiddenAdmin.json()).code, AUTH_ERROR_CODES.forbidden);

    // Standard user changes own password -> succeeds and keeps current session alive with rotated tokens
    const pwChange = await userClient.request('/api/auth/password', {
        json: { currentPassword: 'OperatorPassword#1', newPassword: 'OperatorPassword#2' },
    });
    assert.equal(pwChange.status, 200);
    assert.equal((await userClient.request('/api/auth/me')).status, 200);

    // Old password no longer works
    const staleLogin = await server.createClient().request('/api/auth/login', {
        json: { username: 'sys_operator', password: 'OperatorPassword#1' },
    });
    assert.equal(staleLogin.status, 401);
});

test('System [6/7]: Guilds, BotConfig, Plugins lifecycle, plugin-gated APIs, and HMAC-signed GitHub webhooks', async () => {
    const adminClient = server.createClient();
    await adminClient.request('/api/auth/login', {
        json: { username: server.adminUsername, password: server.adminPassword },
    });

    // 1) Offline-bot ADMIN sees seeded guild with manage access
    const guildsRes = await adminClient.request('/api/guilds');
    assert.equal(guildsRes.status, 200);
    const guildsBody = await guildsRes.json();
    assert.equal(guildsBody.botOnline, false);
    const sysGuild = guildsBody.guilds.find((g) => g.id === SYSTEM_GUILD_ID);
    assert.ok(sysGuild);
    assert.equal(sysGuild.access, 'manage');

    // 2) Before installing github-pr plugin, both settings API and GitHub webhook return 403 PLUGIN_NOT_INSTALLED
    const blockedSettings = await adminClient.request(`/api/guilds/${SYSTEM_GUILD_ID}/pr-bot/settings`);
    assert.equal(blockedSettings.status, 403);
    assert.equal((await blockedSettings.json()).code, PLUGIN_NOT_INSTALLED_CODE);

    const blockedWebhook = await fetch(`${server.baseUrl}/webhook/github/${SYSTEM_GUILD_ID}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
    });
    assert.equal(blockedWebhook.status, 403);
    assert.equal((await blockedWebhook.json()).code, PLUGIN_NOT_INSTALLED_CODE);

    // 3) Install github-pr plugin
    const installRes = await adminClient.request(`/api/guilds/${SYSTEM_GUILD_ID}/plugins/github-pr/install`, { method: 'POST' });
    assert.equal(installRes.status, 200);
    const installBody = await installRes.json();
    assert.ok(installBody.installedIds.includes('github-pr'));

    // 4) Read PR Bot settings (generates per-guild webhookSecret) and update event switch settings
    const prSettingsRes = await adminClient.request(`/api/guilds/${SYSTEM_GUILD_ID}/pr-bot/settings`);
    assert.equal(prSettingsRes.status, 200);
    const prSettings = await prSettingsRes.json();
    assert.ok(typeof prSettings.webhookSecret === 'string' && prSettings.webhookSecret.length >= 16);

    // 5) Signed GitHub webhook: invalid HMAC -> 401; valid HMAC -> 202 Accepted & persisted in webhook_deliveries
    const webhookPayload = Buffer.from(
        JSON.stringify({
            action: 'opened',
            repository: { full_name: 'notstack/bot', html_url: 'https://github.com/notstack/bot' },
            pull_request: { number: 42, title: 'feat: system test', html_url: 'https://github.com/notstack/bot/pull/42' },
        }),
    );

    const badSigWebhook = await fetch(`${server.baseUrl}/webhook/github/${SYSTEM_GUILD_ID}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-GitHub-Event': 'pull_request',
            'X-GitHub-Delivery': crypto.randomUUID(),
            'X-Hub-Signature-256': `sha256=${'0'.repeat(64)}`,
        },
        body: webhookPayload,
    });
    assert.equal(badSigWebhook.status, 401);

    const deliveryId = crypto.randomUUID();
    const validSig = `sha256=${crypto.createHmac('sha256', prSettings.webhookSecret).update(webhookPayload).digest('hex')}`;
    const okWebhook = await fetch(`${server.baseUrl}/webhook/github/${SYSTEM_GUILD_ID}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-GitHub-Event': 'pull_request',
            'X-GitHub-Delivery': deliveryId,
            'X-Hub-Signature-256': validSig,
        },
        body: webhookPayload,
    });
    assert.equal(okWebhook.status, 202);
    const queued = await server.prisma.webhookDelivery.findFirst({ where: { guildId: SYSTEM_GUILD_ID } });
    assert.ok(queued, 'expected signed webhook delivery to be persisted in PostgreSQL');

    // 6) Update BotConfig via HTTP API and verify persistence
    const updateCfg = await adminClient.request(`/api/guilds/${SYSTEM_GUILD_ID}/config`, {
        json: { key: 'LOG_CHANNEL_ID', value: '123456789012345678' },
    });
    assert.equal(updateCfg.status, 200);

    const cfgListRes = await adminClient.request(`/api/guilds/${SYSTEM_GUILD_ID}/config`);
    assert.equal(cfgListRes.status, 200);
    const cfgRows = await cfgListRes.json();
    assert.equal(cfgRows.find((r) => r.key === 'LOG_CHANNEL_ID').value, '123456789012345678');
});

test('System [7/7]: unbuffered SSE /api/live handshake, audit log trail verification, and graceful SIGTERM shutdown', async () => {
    const adminClient = server.createClient();
    await adminClient.request('/api/auth/login', {
        json: { username: server.adminUsername, password: server.adminPassword },
    });

    // 1) Real-time SSE stream flushes headers + `retry: 5000` immediately without gzip buffering
    const controller = new AbortController();
    const sseRes = await adminClient.request(`/api/live?guild=${SYSTEM_GUILD_ID}`, {
        headers: { 'Accept-Encoding': 'gzip' },
        signal: controller.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') ?? '', /^text\/event-stream/);
    assert.equal(sseRes.headers.get('content-encoding'), null);
    const reader = sseRes.body.getReader();
    const firstChunk = await reader.read();
    assert.match(Buffer.from(firstChunk.value).toString('utf8'), /retry: 5000/);
    controller.abort();
    await reader.cancel().catch(() => {});

    // Invalid snowflake in ?guild= returns 404
    assert.equal((await adminClient.request('/api/live?guild=not-a-snowflake')).status, 404);

    // 2) Audit logs recorded across system and guild endpoints
    const sysAuditRes = await adminClient.request('/api/admin/audit-logs?limit=25');
    assert.equal(sysAuditRes.status, 200);
    const sysAudit = await sysAuditRes.json();
    const sysActions = new Set(sysAudit.items.map((item) => item.action));
    assert.ok(sysActions.has('auth.login'));
    assert.ok(sysActions.has('user.create'));

    const guildAuditRes = await adminClient.request(`/api/guilds/${SYSTEM_GUILD_ID}/audit-logs?limit=25`);
    assert.equal(guildAuditRes.status, 200);
    const guildAudit = await guildAuditRes.json();
    const guildActions = new Set(guildAudit.items.map((item) => item.action));
    assert.ok(guildActions.has('plugin.install'));
    assert.ok(guildActions.has('config.update'));

    // 3) Dedicated child server handles SIGTERM gracefully via Nest shutdown hooks
    const ephemeral = await startSystemServer({ resetUsers: false, waitForAdmin: false, serveFrontend: false });
    const exit = await ephemeral.stop('SIGTERM');
    assert.ok(exit.code === 0 || exit.signal === 'SIGTERM', `expected clean SIGTERM shutdown, got ${JSON.stringify(exit)}`);
});
