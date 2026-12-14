const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getFreePort, REPO_ROOT, sleep } = require('../helpers/system-server.cjs');

const RUN_ID = crypto.randomBytes(4).toString('hex');
const EXTERNAL_IMAGE = process.env.CONTAINER_TEST_IMAGE;
const IMAGE_TAG = EXTERNAL_IMAGE || `notstack-bot:ct-${RUN_ID}`;
const NETWORK_NAME = `notstack-ct-net-${RUN_ID}`;
const PG_CONTAINER = `notstack-ct-pg-${RUN_ID}`;
const APP_CONTAINER = `notstack-ct-app-${RUN_ID}`;

function docker(args, options = {}) {
    const out = execFileSync('docker', args, {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        stdio: options.stdio ?? 'pipe',
        timeout: options.timeout ?? 300_000,
    });
    return typeof out === 'string' ? out.trim() : '';
}

function removeForce(kind, names) {
    for (const name of names) {
        try {
            if (kind === 'container') docker(['rm', '-f', '-v', name]);
            else if (kind === 'network') docker(['network', 'rm', name]);
            else if (kind === 'image') docker(['rmi', '-f', name]);
        } catch {
            // Best-effort cleanup
        }
    }
}

async function waitForContainerHealth(containerName, timeoutMs = 45_000) {
    const deadline = Date.now() + timeoutMs;
    let lastStatus = 'unknown';
    while (Date.now() < deadline) {
        try {
            lastStatus = docker(['inspect', '--format', '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}', containerName]);
            if (lastStatus === 'healthy') return;
            if (lastStatus === 'exited' || lastStatus === 'dead') {
                const logs = docker(['logs', containerName]);
                throw new Error(`Container ${containerName} exited unexpectedly:\n${logs}`);
            }
        } catch (err) {
            if (err.message.includes('exited unexpectedly')) throw err;
        }
        await sleep(500);
    }
    const logs = docker(['logs', containerName]);
    throw new Error(`Timed out waiting for ${containerName} to become healthy (last=${lastStatus}):\n${logs}`);
}

before(() => {
    const version = docker(['info', '--format', '{{.ServerVersion}}']);
    assert.ok(version.length > 0, 'Docker daemon must be reachable for container tests');
});

after(() => {
    removeForce('container', [APP_CONTAINER, PG_CONTAINER]);
    removeForce('network', [NETWORK_NAME]);
    if (!EXTERNAL_IMAGE) {
        removeForce('image', [IMAGE_TAG]);
    }
});

test('Container [1/5]: Dockerfile, .dockerignore, and Compose manifests satisfy security and schema contracts', () => {
    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
    const dockerignore = fs.readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8');

    // Multi-stage build, non-root runtime user, PID 1 init (tini), and native HEALTHCHECK
    assert.match(dockerfile, /^FROM\s+node:24-alpine\s+AS\s+base$/m);
    assert.match(dockerfile, /^FROM\s+base\s+AS\s+builder$/m);
    assert.match(dockerfile, /^FROM\s+base\s+AS\s+prod-deps$/m);
    assert.match(dockerfile, /^FROM\s+node:24-alpine\s+AS\s+runtime$/m);
    assert.match(dockerfile, /^USER\s+node$/m);
    assert.match(dockerfile, /^HEALTHCHECK\s+/m);
    assert.match(dockerfile, /^ENTRYPOINT\s+\["\/sbin\/tini",\s*"--"\]$/m);

    // Secrets, VCS history, and host build caches must be excluded from Docker build context
    for (const pattern of ['.env', '.env.*', '.git', 'node_modules', 'logs', 'coverage', 'test-results']) {
        assert.ok(
            dockerignore
                .split(/\r?\n/)
                .map((l) => l.trim())
                .includes(pattern),
            `expected "${pattern}" in .dockerignore`,
        );
    }

    // Validate docker-compose.yaml (both default dev DB profile and full app profile)
    docker(['compose', '-f', 'docker-compose.yaml', 'config', '--quiet']);
    docker(['compose', '-f', 'docker-compose.yaml', '--profile', 'full', 'config', '--quiet']);
    docker(['compose', '-f', 'monitoring/compose.yml', 'config', '--quiet']);
});

test('Container [2/5]: builds production image, runs as non-root uid!=0, excludes secrets, and loads native Linux addons', () => {
    if (!EXTERNAL_IMAGE) {
        docker(['build', '-t', IMAGE_TAG, '.'], { stdio: 'inherit', timeout: 600_000 });
    }

    // Inspect image config: User must be 'node', ExposedPorts must include 3035/tcp, Healthcheck configured
    const inspectJson = JSON.parse(docker(['image', 'inspect', IMAGE_TAG]))[0];
    assert.equal(inspectJson.Config.User, 'node');
    assert.ok(inspectJson.Config.ExposedPorts?.['3035/tcp'], 'expected port 3035/tcp exposed');
    assert.ok(Array.isArray(inspectJson.Config.Healthcheck?.Test), 'expected image HEALTHCHECK');

    // Run one-shot audit inside the Linux container: verify UID != 0, no leaked .env/.git/src, and test sharp + @napi-rs/canvas
    const probeScript = `
        const assert = require('node:assert/strict');
        const fs = require('node:fs');
        assert.notEqual(process.getuid(), 0, 'container must not run as root');
        for (const forbidden of ['/app/.env', '/app/.env.local', '/app/.git', '/app/apps/backend/src']) {
            assert.equal(fs.existsSync(forbidden), false, 'forbidden path leaked into image: ' + forbidden);
        }
        for (const required of ['/app/apps/backend/dist/main.js', '/app/apps/frontend/dist/index.html', '/app/packages/shared/dist/index.js']) {
            assert.equal(fs.existsSync(required), true, 'missing build artifact in image: ' + required);
        }
        (async () => {
            const sharp = require('sharp');
            const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: '#2a45ff' } }).png().toBuffer();
            assert.ok(png.length > 20);
            const { createCanvas } = require('@napi-rs/canvas');
            const canvas = createCanvas(32, 16);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, 32, 16);
            const rendered = canvas.toBuffer('image/png');
            assert.ok(rendered.length > 20);
            console.log(JSON.stringify({ uid: process.getuid(), sharpBytes: png.length, canvasBytes: rendered.length }));
        })().catch((err) => { console.error(err); process.exit(1); });
    `;

    const probeOutput = JSON.parse(docker(['run', '--rm', IMAGE_TAG, 'node', '-e', probeScript]));
    assert.ok(probeOutput.uid > 0);
    assert.ok(probeOutput.sharpBytes > 20);
    assert.ok(probeOutput.canvasBytes > 20);
});

test('Container [3/5]: enforces fail-closed production env validation and applies Prisma migrations over Docker network', async () => {
    // Missing JWT_SECRET / HTTPS DASHBOARD_URL in production must fail fast with non-zero exit
    let failedAsExpected = false;
    try {
        docker(['run', '--rm', '-e', 'DATABASE_URL=postgresql://unused:unused@127.0.0.1:5432/unused', IMAGE_TAG]);
    } catch {
        failedAsExpected = true;
    }
    assert.equal(failedAsExpected, true, 'production container without JWT_SECRET / DASHBOARD_URL must refuse to boot');

    // Create isolated bridge network and PostgreSQL 18 container
    docker(['network', 'create', NETWORK_NAME]);
    docker([
        'run',
        '-d',
        '--name',
        PG_CONTAINER,
        '--network',
        NETWORK_NAME,
        '--network-alias',
        'postgres',
        '-e',
        'POSTGRES_USER=ct_user',
        '-e',
        'POSTGRES_PASSWORD=ct_password',
        '-e',
        'POSTGRES_DB=notstack_container_test',
        '--health-cmd',
        'pg_isready -U ct_user -d notstack_container_test',
        '--health-interval',
        '2s',
        '--health-timeout',
        '3s',
        '--health-retries',
        '15',
        'postgres:18',
    ]);
    await waitForContainerHealth(PG_CONTAINER, 45_000);

    // Run Prisma migrations from inside an ephemeral app container over the Docker network
    const containerDbUrl = 'postgresql://ct_user:ct_password@postgres:5432/notstack_container_test';
    const migrateOut = docker([
        'run',
        '--rm',
        '--network',
        NETWORK_NAME,
        '-e',
        `DATABASE_URL=${containerDbUrl}`,
        IMAGE_TAG,
        './node_modules/.bin/prisma',
        'migrate',
        'deploy',
    ]);
    assert.match(migrateOut, /All migrations have been successfully applied/);
});

test('Container [4/5]: boots live app container to Docker healthy state and serves API, Auth cookies, Metrics, and SPA', async () => {
    const hostPort = await getFreePort();
    const containerDbUrl = 'postgresql://ct_user:ct_password@postgres:5432/notstack_container_test';
    const jwtSecret = 'container-prod-jwt-secret-with-at-least-48-characters';
    const metricsToken = 'container-prod-metrics-bearer-token-at-least-32-chars';
    const adminUser = 'container_admin';
    const adminPass = 'ContainerAdmin#2026';
    const prodOrigin = 'https://dashboard.notstack.test';

    docker([
        'run',
        '-d',
        '--name',
        APP_CONTAINER,
        '--network',
        NETWORK_NAME,
        '-p',
        `127.0.0.1:${hostPort}:3035`,
        '-e',
        'IGNORE_ENV_FILE=true',
        '-e',
        'NODE_ENV=production',
        '-e',
        `DATABASE_URL=${containerDbUrl}`,
        '-e',
        `JWT_SECRET=${jwtSecret}`,
        '-e',
        `METRICS_TOKEN=${metricsToken}`,
        '-e',
        `DASHBOARD_URL=${prodOrigin}`,
        '-e',
        `CORS_ORIGINS=${prodOrigin}`,
        '-e',
        `ADMIN_USERNAME=${adminUser}`,
        '-e',
        `ADMIN_PASSWORD=${adminPass}`,
        IMAGE_TAG,
    ]);

    // Wait for Docker's own HEALTHCHECK to transition to `healthy`
    await waitForContainerHealth(APP_CONTAINER, 45_000);

    const baseUrl = `http://127.0.0.1:${hostPort}`;
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

    // 1) Health & Version
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.database, true);

    const verRes = await fetch(`${baseUrl}/api/version`);
    assert.equal(verRes.status, 200);
    assert.equal((await verRes.json()).version, pkg.version);

    // 2) Built SPA served from /app/apps/frontend/dist inside container
    const spaRes = await fetch(`${baseUrl}/`);
    assert.equal(spaRes.status, 200);
    assert.match(spaRes.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await spaRes.text(), /<div id="root">/);

    // 3) Wait briefly if bcrypt admin seeding is still finishing, then verify production login & __Host- / __Secure- cookies
    let loginRes;
    for (let attempt = 0; attempt < 15; attempt++) {
        loginRes = await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: prodOrigin,
            },
            body: JSON.stringify({ username: adminUser, password: adminPass }),
        });
        if (loginRes.status === 200) break;
        await sleep(200);
    }
    assert.equal(loginRes.status, 200);
    const setCookies = loginRes.headers.getSetCookie();
    assert.ok(setCookies.some((c) => c.startsWith('__Host-ns_at=') && /HttpOnly/i.test(c) && /Secure/i.test(c)));
    assert.ok(setCookies.some((c) => c.startsWith('__Secure-ns_rt=') && /HttpOnly/i.test(c) && /Secure/i.test(c)));

    // 4) Prometheus metrics scrape
    const metricsRes = await fetch(`${baseUrl}/api/metrics`, {
        headers: { Authorization: `Bearer ${metricsToken}` },
    });
    assert.equal(metricsRes.status, 200);
    const metricsText = await metricsRes.text();
    assert.match(metricsText, /notstack_database_up 1/);
});

test('Container [5/5]: handles docker stop SIGTERM gracefully via tini PID 1 without hitting kill timeout', () => {
    const startMs = Date.now();
    docker(['stop', '-t', '15', APP_CONTAINER]);
    const elapsedMs = Date.now() - startMs;
    const exitCode = Number(docker(['inspect', '--format', '{{.State.ExitCode}}', APP_CONTAINER]));

    assert.ok(elapsedMs < 12_000, `expected fast graceful SIGTERM shutdown (<12s), took ${elapsedMs}ms`);
    assert.ok(exitCode === 0 || exitCode === 143, `expected clean exit code 0 or 143 (SIGTERM), got ${exitCode}`);
});
