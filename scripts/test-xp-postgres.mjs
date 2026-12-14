// Run all PostgreSQL integration tests (`tests/*-database.test.cjs`) against an isolated test database.
// Reuses XP_TEST_DATABASE_URL / TEST_DATABASE_URL in CI, or creates a disposable local cluster via initdb/pg_ctl.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, withTestPostgres } from './lib/postgres-harness.mjs';

await withTestPostgres(
    async ({ databaseUrl }) => {
        const dbTests = readdirSync(join(REPO_ROOT, 'tests'))
            .filter((file) => file.endsWith('-database.test.cjs'))
            .sort((a, b) => a.localeCompare(b))
            .map((file) => `tests/${file}`);

        const result = spawnSync(process.execPath, ['--test', ...dbTests], {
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
    },
    { dbName: 'notstack_xp_test', verifyDrift: true },
);
