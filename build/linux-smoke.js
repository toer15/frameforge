// Smoke test for a packaged FrameForge on Linux: a DevTools target alone is not proof. This asks the
// page itself, through the Chrome DevTools Protocol, for its title, its sidebar entries and the version
// in the footer. Used by .github/workflows/release.yml for the AppImage and for the installed .deb.
//
//   node build/linux-smoke.js <remote-debugging-port> [expected-version]
const fs = require('fs');
const os = require('os');
const path = require('path');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const port = Number(process.argv[2] || 9222);
const expected = String(process.argv[3] || require('../package.json').version);
let nextId = 0;

async function targets() {
  const r = await fetch(`http://127.0.0.1:${port}/json`);
  if (!r.ok) throw new Error(`DevTools answered ${r.status}`);
  return r.json();
}

async function pageInfo(ws) {
  return new Promise((resolve, reject) => {
    const my = ++nextId;
    const onMessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.id !== my) return;
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      if (m.error) return reject(new Error(m.error.message));
      if (m.result && m.result.exceptionDetails) return reject(new Error('the page threw while answering'));
      const value = m.result && m.result.result && m.result.result.value;
      if (typeof value !== 'string') return reject(new Error('the page did not return its state yet'));
      try {
        resolve(JSON.parse(value));
      } catch {
        reject(new Error('the page returned invalid state'));
      }
    };
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMessage);
      reject(new Error('DevTools evaluate timed out'));
    }, 5000);
    ws.addEventListener('message', onMessage);
    ws.send(
      JSON.stringify({
        id: my,
        method: 'Runtime.evaluate',
        params: {
          returnByValue: true,
          expression: `JSON.stringify({
            title: document.title,
            version: (document.querySelector('#sideVersion') || {}).textContent || '',
            nav: document.querySelectorAll('.nav-item').length,
            linux: document.body.classList.contains('linux'),
            linuxView: (() => { const v = document.querySelector('#view-linux'); return !!v && !v.classList.contains('hidden'); })(),
            linuxNav: (() => { const v = document.querySelector('.nav-item[data-view="linux"]'); return !!v && getComputedStyle(v).display !== 'none'; })(),
            windowsHidden: (() => { const v = document.querySelector('#view-home'); return !v || getComputedStyle(v).display === 'none'; })(),
            tweaks: document.querySelectorAll('#lxTweaks .lx-tweak').length,
            checks: document.querySelectorAll('#lxChecks .lx-check').length,
            tools: document.querySelectorAll('#lxTools .lx-tool').length,
            restart: !!document.querySelector('#lxRestart'),
            restartHidden: (() => { const b = document.querySelector('#lxRestart'); return !!b && b.classList.contains('hidden'); })(),
            text: (document.body.innerText || '').trim().length
          })`,
        },
      })
    );
  });
}

async function main() {
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await targets();
      target = list.find((t) => t.type === 'page' && String(t.url || '').includes('renderer/index.html'));
    } catch {}
    if (!target) await sleep(250);
  }
  if (!target) throw new Error('the main window never opened');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevTools connection timed out')), 5000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('DevTools connection failed'));
    });
  });

  let info = null;
  for (let i = 0; i < 80; i++) {
    try {
      info = await pageInfo(ws);
    } catch {
      info = null; // the page is still navigating
    }
    if (info && info.version.includes(expected) && info.linux && info.linuxView && info.tweaks >= 20 && info.restart && info.text > 200) break;
    await sleep(250);
  }
  if (!info) throw new Error('the page never answered');
  ws.close();

  console.log('Linux app window:', JSON.stringify(info));
  if (info.title !== 'FrameForge') throw new Error(`unexpected window title "${info.title}"`);
  if (!info.version.includes(expected)) throw new Error(`sidebar version "${info.version}" does not include ${expected}`);
  if (info.nav < 8) throw new Error(`sidebar has ${info.nav} entries, expected 8 (the Linux page included)`);
  if (!info.linux) throw new Error('the app did not start in Linux mode');
  if (!info.linuxView) throw new Error('the Linux page is not the one on screen');
  if (!info.linuxNav) throw new Error('the Linux entry is missing from the sidebar');
  if (!info.windowsHidden) throw new Error('a Windows-only page is visible on Linux');
  if (info.tweaks < 20) throw new Error(`the Linux page listed only ${info.tweaks} tweaks`);
  if (!info.restart) throw new Error('the Restart PC action is missing from the Linux page');
  if (!info.restartHidden) throw new Error('the Restart PC action is visible before Auto Mode has run');
  if (info.text <= 200) throw new Error(`the page is nearly blank (${info.text} characters of text)`);
  // A fresh install has Auto Mode off, so it must not leave a hidden sign-in entry behind.
  const autostart = path.join(os.homedir(), '.config/autostart/frameforge.desktop');
  if (fs.existsSync(autostart)) throw new Error('Auto Mode is off but the hidden sign-in entry still exists');
  console.log('LINUX_SMOKE_OK');
}

main().catch((e) => {
  console.error('LINUX_SMOKE_FAILED: ' + (e && e.message ? e.message : e));
  process.exit(1);
});
