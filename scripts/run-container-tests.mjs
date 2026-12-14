// Run production Docker image & multi-container runtime tests (`tests/container/*.container.test.cjs`).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './lib/postgres-harness.mjs';

const containerTests = readdirSync(join(REPO_ROOT, 'tests', 'container'))
    .filter((file) => file.endsWith('.container.test.cjs'))
    .sort((a, b) => a.localeCompare(b))
    .map((file) => `tests/container/${file}`);

const result = spawnSync(process.execPath, ['--test', ...containerTests], {
    cwd: REPO_ROOT,
    env: process.env,
    stdio: 'inherit',
});
process.exitCode = result.status ?? 1;
