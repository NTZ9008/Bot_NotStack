const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

async function getFreePort() {
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    return port;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Minimal RFC-6265 cookie jar client around global fetch() for system tests.
 */
function createHttpClient(baseUrl, defaultOrigin = baseUrl) {
    const cookies = new Map();

    const absorbSetCookies = (headers) => {
        const rawList = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
        for (const raw of rawList) {
            const parts = raw.split(';').map((s) => s.trim());
            const [nameValue, ...attrs] = parts;
            const eq = nameValue.indexOf('=');
            if (eq <= 0) continue;
            const name = nameValue.slice(0, eq);
            const value = nameValue.slice(eq + 1);
            const expired =
                !value ||
                attrs.some((a) => /^max-age=0$/i.test(a)) ||
                attrs.some((a) => {
                    const m = /^expires=(.+)$/i.exec(a);
                    return m ? Date.parse(m[1]) <= Date.now() : false;
                });
            if (expired) cookies.delete(name);
            else cookies.set(name, { value, raw });
        }
    };

    const cookieHeader = (overrideMap) => {
        const source = overrideMap ?? cookies;
        const pairs = [];
        for (const [k, v] of source.entries()) {
            const val = typeof v === 'string' ? v : v.value;
            if (val) pairs.push(`${k}=${val}`);
        }
        return pairs.join('; ');
    };

    async function request(urlPath, options = {}) {
        const method = options.method ?? (options.json !== undefined || options.body !== undefined ? 'POST' : 'GET');
        const headers = { ...(options.headers ?? {}) };

        if (options.origin !== null && method !== 'GET' && method !== 'HEAD' && !('Origin' in headers) && !('origin' in headers)) {
            headers.Origin = options.origin ?? defaultOrigin;
        }

        const serializedCookies = options.cookies !== undefined ? cookieHeader(options.cookies) : cookieHeader();
        if (serializedCookies && !('Cookie' in headers) && !('cookie' in headers)) {
            headers.Cookie = serializedCookies;
        }

        let body = options.body;
        if (options.json !== undefined) {
            body = JSON.stringify(options.json);
            if (!('Content-Type' in headers) && !('content-type' in headers)) {
                headers['Content-Type'] = 'application/json';
            }
        }

        const response = await fetch(`${baseUrl}${urlPath}`, {
            method,
            headers,
            body,
            redirect: options.redirect ?? 'manual',
            signal: options.signal,
        });
        if (options.absorbCookies !== false) {
            absorbSetCookies(response.headers);
        }
        return response;
    }

    return {
        cookies,
        request,
        getCookie: (name) => cookies.get(name)?.value,
        getRawCookie: (name) => cookies.get(name)?.raw,
        clearCookies: () => cookies.clear(),
    };
}

/**
 * Boots the compiled NestJS backend (`apps/backend/dist/main.js`) in a real child process
 * connected to `databaseUrl`, optionally serving `apps/frontend/dist` as SPA (`FRONTEND_DIST`).
 */
async function startSystemServer(options = {}) {
    const databaseUrl = options.databaseUrl || process.env.XP_TEST_DATABASE_URL || process.env.DATABASE_URL;
    if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) {
        throw new Error('startSystemServer requires a *_test PostgreSQL DATABASE_URL');
    }

    const port = options.port ?? (await getFreePort());
    const baseUrl = `http://127.0.0.1:${port}`;
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notstack-sys-logs-'));
    const adminUsername = options.adminUsername ?? 'sysadmin';
    const adminPassword = options.adminPassword ?? 'SysAdminStrong#2026';
    const metricsToken = options.metricsToken ?? 'notstack-system-metrics-bearer-token-2026-secret';
    const jwtSecret = options.jwtSecret ?? 'notstack-system-jwt-secret-key-at-least-48-chars-long';
    const frontendDist = options.serveFrontend === false ? '' : path.join(REPO_ROOT, 'apps', 'frontend', 'dist');

    const { PrismaService } = require('../../apps/backend/dist/prisma/prisma.service');
    const prisma = new PrismaService({ get: () => databaseUrl });
    await prisma.$connect();

    // Ensure clean admin state if requested so seedAdminFromEnv deterministically seeds our admin credentials
    if (options.resetUsers !== false) {
        await prisma.refreshToken.deleteMany();
        await prisma.authSession.deleteMany();
        await prisma.user.deleteMany();
    }

    const logs = [];
    const env = {
        ...process.env,
        IGNORE_ENV_FILE: 'true',
        NODE_ENV: options.nodeEnv ?? 'test',
        HOST: '127.0.0.1',
        PORT: String(port),
        DATABASE_URL: databaseUrl,
        TOKEN: '',
        JWT_SECRET: jwtSecret,
        DATA_ENCRYPTION_KEY: 'notstack-system-data-encryption-key-48-characters',
        AI_KEY_ENCRYPTION_SECRET: 'notstack-system-ai-encryption-key-48-characters!',
        METRICS_TOKEN: metricsToken,
        ADMIN_USERNAME: adminUsername,
        ADMIN_PASSWORD: adminPassword,
        DASHBOARD_URL: options.dashboardUrl ?? baseUrl,
        CORS_ORIGINS: options.corsOrigins ?? `${baseUrl},http://localhost:5173`,
        LOG_DIR: logDir,
        ...(frontendDist ? { FRONTEND_DIST: frontendDist } : {}),
        ...(options.extraEnv ?? {}),
    };

    const child = spawn(process.execPath, [path.join(REPO_ROOT, 'apps', 'backend', 'dist', 'main.js')], {
        cwd: path.join(REPO_ROOT, 'apps', 'backend'),
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    const appendLog = (chunk) => {
        logs.push(chunk.toString('utf8'));
        if (logs.length > 300) logs.shift();
    };
    child.stdout.on('data', appendLog);
    child.stderr.on('data', appendLog);

    let exited = null;
    const exitPromise = new Promise((resolve) => {
        child.once('exit', (code, signal) => {
            exited = { code, signal };
            resolve(exited);
        });
    });

    // Wait for /api/health -> 200 and initial ADMIN seed completion
    const deadline = Date.now() + 25_000;
    let healthy = false;
    while (Date.now() < deadline) {
        if (exited) {
            await prisma.$disconnect().catch(() => {});
            fs.rmSync(logDir, { recursive: true, force: true });
            throw new Error(`Backend process exited prematurely (${JSON.stringify(exited)}):\n${logs.join('')}`);
        }
        try {
            const res = await fetch(`${baseUrl}/api/health`);
            if (res.status === 200) {
                const body = await res.json();
                if (body.status === 'ok' && body.database === true) {
                    const seeded = await prisma.user.findUnique({ where: { username: adminUsername } });
                    if (seeded || options.waitForAdmin === false) {
                        healthy = true;
                        break;
                    }
                }
            }
        } catch {
            // Server still binding
        }
        await sleep(80);
    }

    if (!healthy) {
        child.kill('SIGKILL');
        await prisma.$disconnect().catch(() => {});
        fs.rmSync(logDir, { recursive: true, force: true });
        throw new Error(`Timed out waiting for system server at ${baseUrl}:\n${logs.join('')}`);
    }

    async function stop(signal = 'SIGTERM') {
        let exitInfo = exited;
        if (!exitInfo) {
            child.kill(signal);
            const timeout = setTimeout(() => {
                if (!exited) child.kill('SIGKILL');
            }, 10_000);
            timeout.unref?.();
            exitInfo = await exitPromise;
            clearTimeout(timeout);
        }
        await prisma.$disconnect().catch(() => {});
        fs.rmSync(logDir, { recursive: true, force: true });
        return exitInfo;
    }

    return {
        port,
        baseUrl,
        adminUsername,
        adminPassword,
        metricsToken,
        jwtSecret,
        prisma,
        child,
        getLogs: () => logs.join(''),
        createClient: (origin) => createHttpClient(baseUrl, origin),
        stop,
    };
}

module.exports = {
    REPO_ROOT,
    getFreePort,
    sleep,
    createHttpClient,
    startSystemServer,
};
