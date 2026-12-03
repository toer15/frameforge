// A stale ~/.config/autostart entry must not leave FrameForge running invisibly after Auto Mode was turned
// off. This launches the packaged binary with --hidden, a fresh profile and a deliberately stale entry, then
// requires it to exit on its own and remove the entry. Run it under xvfb-run on CI:
//
//   xvfb-run -a node build/linux-hidden-smoke.js /tmp/squashfs-root/frameforge
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const binary = process.argv[2];
if (!binary) {
  console.error('usage: node build/linux-hidden-smoke.js <packaged-binary>');
  process.exit(2);
}

const entry = path.join(os.homedir(), '.config/autostart/frameforge.desktop');
const profile = '/tmp/ff-hidden-smoke';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  fs.rmSync(profile, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(
    entry,
    [
      '[Desktop Entry]',
      'Type=Application',
      'Name=FrameForge Auto Mode',
      'Exec="/tmp/stale/frameforge" --hidden',
      'Terminal=false',
      'X-FrameForge-Autostart=true',
      '',
    ].join('\n')
  );

  const child = spawn(binary, ['--hidden', '--no-sandbox', '--disable-gpu', '--in-process-gpu', '--disable-dev-shm-usage', `--user-data-dir=${profile}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  let output = '';
  child.stdout.on('data', (d) => (output += String(d)));
  child.stderr.on('data', (d) => (output += String(d)));

  const exited = await Promise.race([
    new Promise((resolve) => child.once('exit', (code) => resolve({ code }))),
    sleep(15000).then(() => null),
  ]);
  if (!exited) {
    child.kill('SIGKILL');
    throw new Error(`the hidden launch was still running after 15 s (stale entry was not cleaned up)\n${output.slice(-800)}`);
  }
  if (exited.code !== 0) throw new Error(`the hidden launch exited with ${exited.code}\n${output.slice(-800)}`);
  if (fs.existsSync(entry)) throw new Error('the hidden launch exited but the stale sign-in entry is still there');
  console.log('LINUX_HIDDEN_SMOKE_OK');
}

main().catch((e) => {
  console.error('LINUX_HIDDEN_SMOKE_FAILED: ' + (e && e.message ? e.message : e));
  process.exit(1);
});
