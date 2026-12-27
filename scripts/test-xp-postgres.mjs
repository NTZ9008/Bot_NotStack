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

        // ทุกไฟล์ใช้ฐานข้อมูลเดียวกันและล้าง activity_events รันพร้อมกันแล้วข้อมูลหายกลางเทสต์
        const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...dbTests], {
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
