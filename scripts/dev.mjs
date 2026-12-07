/** One local command owns the frontend and, when needed, its Python inference service. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('../', import.meta.url));
const bimPort = process.env.BIM_PORT || '18765';
// Explicit allowlist: these values are inherited only by the local backend.
// Never expose an API key with a VITE_ prefix.
const envFile = path.join(root, '.env.local');
if (existsSync(envFile)) for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const match = line.match(/^\s*(ILMU_API_KEY|ILMU_MODEL)\s*=\s*(.*?)\s*$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
}
const children = [];
let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  const deadline = setTimeout(() => {
    for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
    process.exit(code);
  }, 4000);
  Promise.all(children.map(child => child.exitCode !== null || child.signalCode ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve))))
    .then(() => { clearTimeout(deadline); process.exit(code); });
}
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());

async function ready() {
  try {
    const response = await fetch(`http://127.0.0.1:${bimPort}/api/bim/health`, { signal: AbortSignal.timeout(1500) });
    const data = await response.json();
    return response.ok && data.ready && data.service === 'suara-tangan-bim';
  } catch { return false; }
}
function launch(command, args) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit' });
  children.push(child);
  child.on('error', error => { console.error(error.message); shutdown(1); });
  return child;
}
try {
  if (!await ready()) {
    const python = process.env.BIM_PYTHON || path.join(root, 'ml', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    if (!existsSync(python)) throw new Error('Python environment missing. Set up ml/.venv using ml/requirements.txt, or set BIM_PYTHON to its interpreter path.');
    const startupSeconds = Number(process.env.BIM_STARTUP_TIMEOUT_SECONDS ?? 300);
    if (!Number.isSafeInteger(startupSeconds) || startupSeconds < 1) {
      throw new Error('BIM_STARTUP_TIMEOUT_SECONDS must be a positive whole number.');
    }
    console.log('Starting BIM recognition models. This can take several minutes on the first run.');
    const backend = launch(python, ['-u', 'ml/web_api.py', '--port', bimPort]);
    const deadline = Date.now() + startupSeconds * 1000;
    while (!await ready()) {
      if (backend.exitCode !== null || backend.signalCode) throw new Error(`BIM service exited. Check the Python error above and whether port ${bimPort} is occupied.`);
      if (Date.now() >= deadline) throw new Error(`BIM service did not become ready within ${startupSeconds} seconds. Check the model logs above. If the models are still loading, increase BIM_STARTUP_TIMEOUT_SECONDS and retry.`);
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    backend.once('exit', code => { if (!closing) { console.error('BIM service stopped.'); shutdown(code || 1); } });
  } else console.log('Using the running BIM recognition service.');
  console.log('BIM recognition ready. Open http://127.0.0.1:5173/frontend-design-ILMU/ and select Translate BIM to text.');
  const preview = process.argv.includes('--preview');
  const open = process.argv.includes('--open');
  const frontend = launch(process.execPath, [
    path.join(root, 'node_modules/vite/bin/vite.js'),
    ...(preview ? ['preview'] : []),
    '--host', '127.0.0.1',
    ...(open ? ['--open', '/frontend-design-ILMU/'] : []),
  ]);
  frontend.once('exit', code => shutdown(code || 0));
} catch (error) {
  console.error(error.message);
  shutdown(1);
}
