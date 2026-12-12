// Static checks for the renderer: every element the UI reaches for must exist and every nav entry must have a
// page. These run everywhere and catch the kind of typo that only shows up when a page is opened for the first time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'renderer/app.js'), 'utf8');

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
