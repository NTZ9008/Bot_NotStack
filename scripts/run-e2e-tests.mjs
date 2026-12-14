// Run headless Chromium E2E browser tests (`tests/e2e/*.e2e.test.cjs`) against the built SPA + NestJS API + PostgreSQL.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ensureWorkspaceBuilt, REPO_ROOT, withTestPostgres } from './lib/postgres-harness.mjs';

ensureWorkspaceBuilt();

await withTestPostgres(async ({ databaseUrl }) => {
    const e2eTests = readdirSync(join(REPO_ROOT, 'tests', 'e2e'))
        .filter((file) => file.endsWith('.e2e.test.cjs'))
        .sort((a, b) => a.localeCompare(b))
        .map((file) => `tests/e2e/${file}`);

    const result = spawnSync(process.execPath, ['--test', ...e2eTests], {
        cwd: REPO_ROOT,
        env: {
            ...process.env,
            DATABASE_URL: databaseUrl,
            XP_TEST_DATABASE_URL: databaseUrl,
            IGNORE_ENV_FILE: 'true',
        },
        stdio: 'inherit',
    });
    process.exitCode = result.status ?? 1;
});
