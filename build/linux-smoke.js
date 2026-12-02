// Smoke test for a packaged FrameForge on Linux: a DevTools target alone is not proof. This asks the
// page itself, through the Chrome DevTools Protocol, for its title, its sidebar entries and the version
// in the footer. Used by .github/workflows/release.yml for the AppImage and for the installed .deb.
//
//   node build/linux-smoke.js <remote-debugging-port> [expected-version]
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
    if (info && info.version.includes(expected) && info.nav >= 8 && info.text > 200) break;
    await sleep(250);
  }
  if (!info) throw new Error('the page never answered');
  ws.close();

  console.log('Linux app window:', JSON.stringify(info));
  if (info.title !== 'FrameForge') throw new Error(`unexpected window title "${info.title}"`);
  if (!info.version.includes(expected)) throw new Error(`sidebar version "${info.version}" does not include ${expected}`);
  if (info.nav < 8) throw new Error(`sidebar has ${info.nav} entries, expected 8`);
  if (info.text <= 200) throw new Error(`the page is nearly blank (${info.text} characters of text)`);
  console.log('LINUX_SMOKE_OK');
}

main().catch((e) => {
  console.error('LINUX_SMOKE_FAILED: ' + (e && e.message ? e.message : e));
  process.exit(1);
});
