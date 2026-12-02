import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let timer;
let running = false;
let pending = false;
function check() {
  if (running) { pending = true; return; }
  running = true;
  const child = spawn(process.execPath, ['scripts/check-vsa.mjs'], { cwd: root, stdio: 'inherit' });
  child.on('exit', () => {
    running = false;
    if (pending) { pending = false; check(); }
  });
}
const watcher = fs.watch(root, { recursive: true }, (_event, name) => {
  if (!name || /(?:^|[\\/])(?:node_modules|\.git|\.cache|coverage|dist|build)(?:[\\/]|$)/.test(name)) return;
  clearTimeout(timer);
  timer = setTimeout(check, 300);
});
process.on('SIGINT', () => { watcher.close(); clearTimeout(timer); process.exit(0); });
console.log('Vigilando cambios en peysec. Ctrl+C para terminar.');
check();
