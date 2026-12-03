// Static checks for the renderer: every element the UI reaches for must exist, every nav entry must have a
// page, and the Linux and Windows halves must not leak into each other. These run everywhere and catch the
// kind of typo that only shows up when a page is opened for the first time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'renderer/app.js'), 'utf8');
const mainRestart = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'renderer/styles.css'), 'utf8');

const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

// Looked up defensively (`const badge = $('#scanBadge'); if (badge) ...`): some builds do not draw the badge.
const OPTIONAL_IDS = new Set(['scanBadge']);

test('every #id the renderer looks up exists in index.html', () => {
  const used = new Set([...app.matchAll(/\$\('#([A-Za-z0-9_-]+)'\)/g)].map((m) => m[1]));
  const missing = [...used].filter((id) => !ids.has(id) && !OPTIONAL_IDS.has(id)).sort();
  assert.deepEqual(missing, [], `missing elements: ${missing.join(', ')}`);
});

test('every sidebar entry opens a page that exists', () => {
  const views = [...html.matchAll(/data-view="([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(views.length >= 8);
  for (const v of views) assert.ok(ids.has(`view-${v}`), `no #view-${v} for the ${v} tab`);
});

test('the Linux page has everything the Linux code drives', () => {
  const needed = [
    'view-linux', 'lxActive', 'lxState', 'lxOptimize', 'lxUndo', 'lxRefresh', 'lxLog', 'lxRigList', 'lxSession',
    'lxCpuT', 'lxGpuT', 'lxCpuL', 'lxGpuL', 'lxRam', 'lxRamBar', 'lxCpuBar', 'lxGpuBar', 'lxCpuLBar', 'lxGpuLBar',
    'lxCpuSrc', 'lxGpuSrc', 'lxBoostLine', 'lxBooster', 'lxBoosterState', 'lxBoosterSwitch', 'lxTweakCount',
    'lxTweaks', 'lxChecks', 'lxCachePanel', 'lxCaches', 'lxScanCaches', 'lxCleanCaches', 'lxTools', 'lxSmooth',
    'lxChanges', 'lxChangesEmpty', 'lxUndoAll', 'lxShowCaches', 'lxRescan', 'lxGameNames', 'lxGameNamesSave',
    'lxRestart',
  ];
  const missing = needed.filter((id) => !ids.has(id));
  assert.deepEqual(missing, [], `missing Linux elements: ${missing.join(', ')}`);
});

test('Windows-only pages are hidden on Linux and the Linux page is hidden on Windows', () => {
  // Every page that only makes sense on one platform carries the matching class.
  const section = (id) => {
    const at = html.indexOf(`id="${id}"`);
    assert.ok(at > 0, `${id} exists`);
    const start = html.lastIndexOf('<section', at);
    return html.slice(start, at);
  };
  for (const id of ['view-home', 'view-tweaks', 'view-fix', 'view-scan', 'view-clean', 'view-limiter']) {
    assert.match(section(id), /win-only/, `${id} is marked Windows-only`);
  }
  assert.match(section('view-linux'), /linux-only/);
  assert.match(css, /body\.linux \.win-only\s*\{\s*display:\s*none/);
  assert.match(css, /body:not\(\.linux\) \.linux-only\s*\{\s*display:\s*none/);
});

test('Linux has a Restart PC action that is hidden until Auto Mode has applied the tuning', () => {
  assert.match(html, /<button class="primary heat hidden" id="lxRestart">Restart PC<\/button>/);
  assert.match(app, /\$\('#lxRestart'\)\.onclick = \(\) => \{[\s\S]*?ff\.restartPc\(\);/);
  assert.match(app, /r\.blocked/);
  assert.match(app, /ff\.fix\.forceRestart\(\)/);
  assert.match(app, /Force restart/);
  assert.match(app, /restart\.classList\.toggle\('hidden', !done\)/);
  assert.match(app, /restart\.disabled = lxBusy/);
  assert.match(mainRestart, /systemctl.*reboot/);
});

test('the Linux page is reachable from the sidebar and is not the Windows Home', () => {
  const nav = html.slice(html.indexOf('<nav>'), html.indexOf('</nav>'));
  assert.match(nav, /class="nav-item linux-only" data-view="linux"/);
  assert.match(html, /<section class="view hidden linux-only" id="view-linux">/);
});
