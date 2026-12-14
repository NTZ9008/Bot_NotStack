// Run full-stack HTTP system tests (`tests/system/*.system.test.cjs`) against a live compiled backend + SPA + PostgreSQL.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ensureWorkspaceBuilt, REPO_ROOT, withTestPostgres } from './lib/postgres-harness.mjs';

ensureWorkspaceBuilt();

await withTestPostgres(async ({ databaseUrl }) => {
    const systemTests = readdirSync(join(REPO_ROOT, 'tests', 'system'))
        .filter((file) => file.endsWith('.system.test.cjs'))
        .sort((a, b) => a.localeCompare(b))
        .map((file) => `tests/system/${file}`);

    const result = spawnSync(process.execPath, ['--test', ...systemTests], {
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
