import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
if (existsSync('.env')) process.loadEnvFile('.env');
const children = [spawn(process.execPath, ['src/app/server/index.mjs'], { stdio: 'inherit', env: process.env }), spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))], { stdio: 'inherit', env: process.env })];
let stopping = false;
function stop(code = 0) { if (stopping) return; stopping = true; for (const child of children) child.kill(); process.exitCode = code; }
for (const child of children) { child.on('error', () => stop(1)); child.on('exit', (code) => stop(code ?? 1)); }
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
