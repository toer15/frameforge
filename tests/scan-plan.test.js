const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const scanner = require('../src/scanner');

test('quick check looks in the user program folder and both startup folders', () => {
  const home = path.join('C:', 'Users', 'Me');
  const env = {
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    SystemRoot: path.join('C:', 'Windows'),
    ProgramData: path.join('C:', 'ProgramData'),
    TEMP: path.join('C:', 'Temp'),
    PUBLIC: path.join('C:', 'Users', 'Public'),
  };
  const list = scanner.quickFolderCandidates(env, home).map((p) => p.toLowerCase());
  assert.ok(list.includes(path.join(env.LOCALAPPDATA, 'Programs').toLowerCase()), 'per-user programs');
  assert.ok(list.includes(path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'StartUp').toLowerCase()), 'user startup');
  assert.ok(list.includes(path.join(env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'StartUp').toLowerCase()), 'all-user startup');
  assert.ok(list.includes(path.join(home, 'Downloads').toLowerCase()), 'downloads');
});

test('the full check still plans every file, with few enough Defender starts', () => {
  const kids = Array.from({ length: 40 }, (_, i) => ({ p: `C:\\folder${i}`, total: 1000, files: 0, kids: [], names: [] }));
  const root = { p: 'C:\\', total: 40000, files: 0, kids, names: [] };
  const jobs = scanner.planScan([root], root.total, 48);
  assert.ok(jobs.length <= 48, `${jobs.length} jobs`);
  assert.equal(jobs.reduce((n, j) => n + j.count, 0), 40000, 'every counted file is in a scan job');
});

test('scan concurrency stays bounded for slow PCs and background scans', () => {
  const normal = scanner.scanWorkers(false);
  assert.ok(normal.folders >= 2 && normal.folders <= 4);
  assert.ok(normal.files >= 2 && normal.files <= 6);
  assert.deepEqual(scanner.scanWorkers(true), { files: 2, folders: 2 });
});
