// Shared PostgreSQL test harness for integration, system, and E2E test suites.
// Uses an explicit test database URL when provided (e.g. CI service container),
// or creates a disposable temporary PostgreSQL cluster via initdb/pg_ctl locally.
// Never reads the application's production DATABASE_URL.
import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants as fsConstants, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BACKEND_DIR = join(REPO_ROOT, 'apps', 'backend');
const PRISMA_CLI = join(BACKEND_DIR, 'node_modules', 'prisma', 'build', 'index.js');
const TURBO_BIN = join(REPO_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'turbo.cmd' : 'turbo');

function isExecutable(filePath) {
    try {
        accessSync(filePath, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
        return true;
    } catch {
        return false;
    }
}

function collectPostgresDirs() {
    const dirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];
    for (const root of ['/usr/lib/postgresql', '/Library/PostgreSQL', '/opt/homebrew/opt']) {
        if (!existsSync(root)) continue;
        try {
            for (const entry of readdirSync(root, { withFileTypes: true })) {
                if (!entry.isDirectory()) continue;
                if (root === '/opt/homebrew/opt' && !entry.name.startsWith('postgresql')) continue;
                dirs.push(join(root, entry.name, 'bin'));
            }
        } catch {
            // Ignore unreadable directories
        }
    }
    const pathEnv = process.env.PATH ?? '';
    for (const dir of pathEnv.split(delimiter)) {
        if (dir && isAbsolute(dir) && !dirs.includes(dir)) dirs.push(dir);
    }
    return dirs;
}

function resolvePostgresBinary(name) {
    const binName = process.platform === 'win32' ? `${name}.exe` : name;
    for (const dir of collectPostgresDirs()) {
        const candidate = join(dir, binName);
        if (isAbsolute(candidate) && isExecutable(candidate)) return candidate;
    }
    throw new Error(`Could not locate PostgreSQL binary "${name}" in system directories or PATH`);
}

export function ensureWorkspaceBuilt() {
    if (existsSync(join(REPO_ROOT, 'apps/backend/dist/main.js')) && existsSync(join(REPO_ROOT, 'apps/frontend/dist/index.html'))) {
        return;
    }
    const npmExec = process.env.npm_execpath;
    const result =
        npmExec && isAbsolute(npmExec) && existsSync(npmExec)
            ? spawnSync(process.execPath, [npmExec, 'build'], { cwd: REPO_ROOT, stdio: 'inherit' })
            : spawnSync(TURBO_BIN, ['run', 'build'], { cwd: REPO_ROOT, stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status ?? 1);
}

export async function getFreePort() {
    const server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    return port;
}

function assertSafeTestDatabaseUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error(`Invalid test database URL: ${rawUrl}`);
    }
    const dbName = parsed.pathname.replace(/^\//, '');
    if (!dbName || !dbName.endsWith('_test')) {
        throw new Error(`Refusing to run destructive tests against non-test database "${dbName}" (must end with "_test")`);
    }
    return rawUrl;
}

export function applyPrismaMigrations(databaseUrl, { verifyDrift = false } = {}) {
    const env = { ...process.env, DATABASE_URL: databaseUrl, IGNORE_ENV_FILE: 'true' };
    execFileSync(process.execPath, [PRISMA_CLI, 'migrate', 'deploy'], {
        cwd: BACKEND_DIR,
        env,
        stdio: 'inherit',
    });
    if (verifyDrift) {
        execFileSync(process.execPath, [PRISMA_CLI, 'migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code'], {
            cwd: BACKEND_DIR,
            env,
            stdio: 'inherit',
        });
    }
}

export async function withTestPostgres(run, { dbName = 'notstack_xp_test', verifyDrift = false } = {}) {
    const externalUrl = process.env.XP_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
    if (externalUrl) {
        const databaseUrl = assertSafeTestDatabaseUrl(externalUrl);
        applyPrismaMigrations(databaseUrl, { verifyDrift });
        return await run({ databaseUrl, ephemeral: false });
    }

    const initdbBin = resolvePostgresBinary('initdb');
    const pgCtlBin = resolvePostgresBinary('pg_ctl');
    const createdbBin = resolvePostgresBinary('createdb');

    const dir = mkdtempSync(join(tmpdir(), 'notstack-pg-test-'));
    const port = await getFreePort();
    const databaseUrl = `postgresql://xp_test@127.0.0.1:${port}/${dbName}`;
    let started = false;

    try {
        execFileSync(initdbBin, ['-D', `${dir}/data`, '-U', 'xp_test', '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'pipe' });
        execFileSync(pgCtlBin, ['-D', `${dir}/data`, '-l', `${dir}/postgres.log`, '-o', `-p ${port} -h 127.0.0.1 -k ${dir}`, '-w', 'start'], {
            stdio: 'pipe',
        });
        started = true;
        execFileSync(createdbBin, ['-h', '127.0.0.1', '-p', String(port), '-U', 'xp_test', dbName]);
        applyPrismaMigrations(databaseUrl, { verifyDrift });
        return await run({ databaseUrl, ephemeral: true });
    } finally {
        if (started) {
            try {
                execFileSync(pgCtlBin, ['-D', `${dir}/data`, '-m', 'immediate', '-w', 'stop'], { stdio: 'pipe' });
            } catch {
                // Ignore shutdown errors on cleanup
            }
        }
        rmSync(dir, { recursive: true, force: true });
    }
}
