import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const child = spawn(process.execPath, [
  fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url)),
  'dev', '--config', 'wrangler.demo.json', '--local',
  '--persist-to', '.wrangler/demo',
  ...process.argv.slice(2)
], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    WRANGLER_LOG_PATH: fileURLToPath(new URL('../.wrangler/demo/logs/', import.meta.url)),
    CLOUDFLARE_SEND_METRICS: 'false'
  }
});
child.on('error', err => { console.error(err.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
