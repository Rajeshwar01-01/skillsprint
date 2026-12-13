import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const options = { cwd: root, stdio: 'inherit', windowsHide: true };
const children = [
  spawn(process.execPath, ['--watch', '--import', 'tsx', 'server/dev.ts'], options),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], options)
];
let closing = false;
function stop(code = 0) { if (closing) return; closing = true; children.forEach(child => child.kill()); process.exit(code); }
children.forEach(child => child.on('exit', code => { if (!closing) stop(code || 0); }));
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
