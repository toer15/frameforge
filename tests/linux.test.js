// Tests for FrameForge's Linux engine. They run on any Linux machine (and in CI on ubuntu-latest)
// because the engine reads a temporary "system" instead of the real /sys and /proc.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
  LinuxEngine,
  LinuxSensors,
  LinuxBoost,
  LinuxCleaner,
  CACHE_ITEMS,
  BACKGROUND,
  NOT_GAMES,
  choiceValue,
  safePath,
  safeValue,
  readProc,
  autoTweakIds,
  linuxAutostartWanted,
  linuxHiddenStartWanted,
  autostartDesktop,
  setLinuxAutostart,
  requestLinuxRestart,
} = require('../src/linux');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ff-linux-'));

function put(root, rel, text) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

function fakeStores() {
  const backups = new Map();
  const changeMap = new Map();
  return {
    backups,
    changeMap,
    backup: {
      get: (k) => backups.get(k) || null,
      put: (k, v) => backups.set(k, v),
      remove: (k) => backups.delete(k),
    },
    changes: {
      put: (k, v) => changeMap.set(k, v),
      remove: (k) => changeMap.delete(k),
    },
    settings: { get: () => ({ preset: 'performance', autoMode: false, linuxAuto: false }), set() {} },
  };
}

function fakeRunner() {
  return async () => ({ code: 1, stdout: '', stderr: '' });
}

/** A small but realistic Linux machine: two CPU policies, an NVMe drive, a hard disk and the kernel knobs. */
function fakeSystem() {
  const root = temp();
  const cpu = 'sys/devices/system/cpu';
  for (const n of ['policy0', 'policy1']) {
    put(root, `${cpu}/cpufreq/${n}/scaling_governor`, 'powersave\n');
    put(root, `${cpu}/cpufreq/${n}/scaling_available_governors`, 'conservative ondemand userspace powersave performance schedutil\n');
    put(root, `${cpu}/cpufreq/${n}/energy_performance_preference`, 'balance_performance\n');
    put(root, `${cpu}/cpufreq/${n}/energy_performance_available_preferences`, 'default performance balance_performance balance_power power\n');
  }
  put(root, `${cpu}/cpufreq/boost`, '1\n');
  put(root, 'sys/kernel/mm/transparent_hugepage/enabled', 'always [madvise] never\n');
  put(root, 'sys/kernel/mm/transparent_hugepage/defrag', 'always defer defer+madvise [madvise] never\n');
  put(root, 'sys/kernel/mm/ksm/run', '0\n');
  put(root, 'sys/block/nvme0n1/queue/scheduler', 'none [mq-deadline] kyber bfq\n');
  put(root, 'sys/block/nvme0n1/queue/rotational', '0\n');
  put(root, 'sys/block/nvme0n1/queue/add_random', '1\n');
  put(root, 'sys/block/nvme0n1/queue/iostats', '1\n');
  put(root, 'sys/block/nvme0n1/queue/nomerges', '0\n');
  put(root, 'sys/block/nvme0n1/queue/rq_affinity', '0\n');
  put(root, 'sys/block/sda/queue/scheduler', '[mq-deadline] none\n');
  put(root, 'sys/block/sda/queue/rotational', '1\n');
  put(root, 'sys/block/sda/queue/add_random', '1\n');
  put(root, 'sys/block/sda/queue/iostats', '1\n');
  put(root, 'sys/block/sda/queue/nomerges', '0\n');
  put(root, 'sys/block/sda/queue/rq_affinity', '0\n');
  put(root, 'sys/class/scsi_host/host0/link_power_management_policy', 'med_power_with_dipm\n');
  put(root, 'sys/bus/usb/devices/1-1/idVendor', '046d\n');
  put(root, 'sys/bus/usb/devices/1-1/power/control', 'auto\n');
  put(root, 'sys/block/loop0/queue/scheduler', 'none [mq-deadline]\n');
  put(root, 'sys/module/pcie_aspm/parameters/policy', '[default] performance powersave\n');
  put(root, 'proc/sys/vm/swappiness', '60\n');
  put(root, 'proc/sys/vm/max_map_count', '65530\n');
  put(root, 'proc/sys/vm/dirty_writeback_centisecs', '500\n');
  put(root, 'proc/sys/vm/dirty_expire_centisecs', '3000\n');
  put(root, 'proc/sys/vm/dirty_background_ratio', '10\n');
  put(root, 'proc/sys/vm/dirty_ratio', '20\n');
  put(root, 'proc/sys/vm/watermark_boost_factor', '15000\n');
  put(root, 'proc/sys/vm/compaction_proactiveness', '20\n');
  put(root, 'proc/sys/vm/stat_interval', '1\n');
  put(root, 'proc/sys/vm/vfs_cache_pressure', '100\n');
  put(root, 'proc/sys/kernel/numa_balancing', '1\n');
  put(root, 'proc/sys/kernel/nmi_watchdog', '1\n');
  put(root, 'proc/sys/kernel/osrelease', '6.8.0-test\n');
  put(root, 'proc/sys/net/ipv4/tcp_available_congestion_control', 'cubic bbr\n');
  put(root, 'proc/sys/net/ipv4/tcp_congestion_control', 'cubic\n');
  put(root, 'proc/sys/net/core/default_qdisc', 'fq_codel\n');
  put(root, 'proc/sys/net/core/netdev_max_backlog', '1000\n');
  put(root, 'proc/sys/net/ipv4/tcp_slow_start_after_idle', '1\n');
  put(root, 'proc/sys/net/ipv4/tcp_fastopen', '1\n');
  put(root, 'proc/meminfo', 'MemTotal:       32768000 kB\nMemFree: 1000 kB\n');
  put(root, 'proc/cpuinfo', 'processor : 0\nvendor_id : AuthenticAMD\nmodel name : AMD Ryzen 7 7800X3D 8-Core Processor\ncpu MHz : 4200.000\nphysical id : 0\ncore id : 0\nprocessor : 1\nphysical id : 0\ncore id : 1\n');
  return root;
}

function engineFor(system, extra = {}) {
  const stores = fakeStores();
  const elevated = [];
  const engine = new LinuxEngine({
    ...stores,
    runner: fakeRunner(),
    sandbox: system,
    onStep: () => {},
    elevate: async (script) => {
      elevated.push(script);
      try {
        const out = execFileSync('/bin/sh', ['-c', script], { stdio: 'pipe', encoding: 'utf8' });
        const failed = [...String(out).matchAll(/^FAIL (.+)$/gm)].map((m) => m[1].trim());
        const optionalFailed = [...String(out).matchAll(/^FAIL-OPT (.+)$/gm)].map((m) => m[1].trim());
        return { ok: !failed.length, message: failed.length ? 'refused' : '', failed, optionalFailed };
      } catch (e) {
        return { ok: false, message: String(e.message) };
      }
    },
    ...extra,
  });
  return { engine, stores, elevated };
}

test('sysfs choice lists and the write whitelist', () => {
  assert.equal(choiceValue('none [mq-deadline] kyber bfq'), 'mq-deadline');
  assert.equal(choiceValue('performance'), 'performance');
  assert.equal(choiceValue('always [madvise] never'), 'madvise');
  assert.equal(choiceValue(null), '');

  assert.equal(safePath('/sys/devices/system/cpu/cpufreq/policy0/scaling_governor'), '/sys/devices/system/cpu/cpufreq/policy0/scaling_governor');
  assert.equal(safePath('/proc/sys/vm/max_map_count'), '/proc/sys/vm/max_map_count');
  assert.equal(safePath('/etc/passwd'), null, 'system files are never writable');
  assert.equal(safePath('/sys/../../etc/shadow'), null, 'path traversal is refused');
  assert.equal(safePath('/sys/a b'), null, 'spaces are refused');
  assert.equal(safeValue('performance'), 'performance');
  assert.equal(safeValue('mq-deadline'), 'mq-deadline');
  assert.equal(safeValue('a\nb'), null);
  assert.equal(safeValue("'; rm -rf / #"), null);
  assert.equal(safeValue(''), null);

  const { engine } = engineFor(fakeSystem());
  assert.equal(engine.valueOk({ compare: 'lte', value: '10' }, null), false, 'an unreadable value is never already on');
  assert.equal(engine.valueOk({ compare: 'lte', value: '10' }, ''), false, 'an empty value is never already on');
});

test('Linux: reads the real state of every tweak from a machine', async () => {
  const system = fakeSystem();
  const { engine } = engineFor(system);
  const state = await engine.state();
  const by = Object.fromEntries(state.tweaks.map((t) => [t.id, t]));

  assert.equal(by.cpu_governor.available, true);
  assert.equal(by.cpu_governor.on, false);
  assert.equal(by.cpu_epp.available, true);
  assert.equal(by.cpu_epp.on, false);
  assert.equal(by.vm_max_map_count.available, true);
  assert.equal(by.vm_max_map_count.on, false);
  assert.equal(by.vm_swappiness.on, false, '60 is above 10');
  assert.equal(by.thp_madvise.on, true, 'madvise is already a good value');
  assert.equal(by.cpu_boost.on, true, 'boost is already on');
  assert.equal(by.kernel_nmi.on, false);
  assert.equal(by.ksm_off.on, true, 'the sandbox KSM scanner is already off');
  assert.deepEqual(by.cpu_governor.rows.map((r) => r.current).sort(), ['powersave', 'powersave']);
  assert.equal(state.active, 3, 'boost, transparent huge pages and the idle KSM scanner are already where they should be');
});

test('Linux: applying many tweaks uses one password prompt, writes every value, and undo restores the originals', async () => {
  const system = fakeSystem();
  const { engine, stores, elevated } = engineFor(system);

  const r = await engine.apply(['cpu_governor', 'cpu_epp', 'vm_max_map_count', 'vm_swappiness', 'io_scheduler', 'kernel_nmi']);
  assert.equal(r.ok, true, r.message);
  assert.equal(elevated.length, 1, 'one script, one password prompt');
  assert.match(elevated[0], /scaling_governor/);
  assert.match(elevated[0], /max_map_count/);

  assert.equal(fs.readFileSync(path.join(system, 'sys/devices/system/cpu/cpufreq/policy0/scaling_governor'), 'utf8').trim(), 'performance');
  assert.equal(fs.readFileSync(path.join(system, 'sys/devices/system/cpu/cpufreq/policy1/scaling_governor'), 'utf8').trim(), 'performance');
  assert.equal(fs.readFileSync(path.join(system, 'sys/devices/system/cpu/cpufreq/policy0/energy_performance_preference'), 'utf8').trim(), 'performance');
  assert.equal(fs.readFileSync(path.join(system, 'proc/sys/vm/max_map_count'), 'utf8').trim(), '2147483642');
  assert.equal(fs.readFileSync(path.join(system, 'proc/sys/vm/swappiness'), 'utf8').trim(), '10');
  assert.equal(fs.readFileSync(path.join(system, 'proc/sys/kernel/nmi_watchdog'), 'utf8').trim(), '0');
  assert.equal(fs.readFileSync(path.join(system, 'sys/block/nvme0n1/queue/scheduler'), 'utf8').trim(), 'none');
  assert.match(fs.readFileSync(path.join(system, 'sys/block/sda/queue/scheduler'), 'utf8'), /\[mq-deadline\]/, 'hard disks already on mq-deadline are not rewritten');

  for (const id of ['cpu_governor', 'cpu_epp', 'vm_max_map_count', 'vm_swappiness', 'io_scheduler', 'kernel_nmi']) {
    assert.ok(stores.backups.get(id), `${id} saved what it replaced`);
    assert.ok(stores.changeMap.get(id), `${id} appears in the change list`);
  }
  const saved = stores.backups.get('cpu_governor').entries.map((e) => e.prev);
  assert.deepEqual(saved.sort(), ['powersave', 'powersave']);

  // Applying again changes nothing and keeps the oldest saved values.
  const again = await engine.apply(['cpu_governor']);
  assert.equal(again.ok, true);
  assert.match(again.message, /Checked all 1 available Linux gaming settings .* already exactly right/);
  assert.equal(elevated.length, 1, 'no second prompt for an already-applied tweak');

  const undo = await engine.revert(['cpu_governor', 'cpu_epp', 'vm_max_map_count', 'vm_swappiness', 'io_scheduler', 'kernel_nmi']);
  assert.equal(undo.ok, true, undo.message);
  assert.equal(fs.readFileSync(path.join(system, 'sys/devices/system/cpu/cpufreq/policy0/scaling_governor'), 'utf8').trim(), 'powersave');
  assert.equal(fs.readFileSync(path.join(system, 'proc/sys/vm/max_map_count'), 'utf8').trim(), '65530');
  assert.equal(fs.readFileSync(path.join(system, 'sys/block/nvme0n1/queue/scheduler'), 'utf8').trim(), 'mq-deadline');
  assert.equal(stores.backups.size, 0);
  assert.equal(stores.changeMap.size, 0);
});

test('Linux: without administrator rights nothing is written and the exact commands are handed back', async () => {
  const system = fakeSystem();
  const runner = async () => ({ code: 1, stdout: '', stderr: '' }); // no pkexec, no sudo
  const stores = fakeStores();
  const engine = new LinuxEngine({ ...stores, runner, sandbox: system, onStep: () => {} });
  assert.equal(await engine.method(), 'none');
  const r = await engine.apply(['cpu_governor']);
  assert.equal(r.ok, false);
  assert.equal(r.noRights, true);
  assert.match(r.script, /scaling_governor/);
  assert.equal(fs.readFileSync(path.join(system, 'sys/devices/system/cpu/cpufreq/policy0/scaling_governor'), 'utf8').trim(), 'powersave', 'nothing changed');
});

test('Linux: a refused write is reported and never leaves a fake success behind', () => {
  const engine = new LinuxEngine({ runner: fakeRunner() });
  const refused = engine.scriptResult({ code: 0, stdout: 'FAIL /sys/devices/system/cpu/cpufreq/policy0/scaling_governor\n', stderr: '' });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /refused/);
  const dismissed = engine.scriptResult({ code: 126, stdout: '', stderr: 'Error executing command as another user: Request dismissed' }, 'pkexec');
  assert.equal(dismissed.ok, false);
  assert.match(dismissed.message, /dismissed/i);
});

test('Linux: the checks list only offers fixes that are really available', async () => {
  const system = fakeSystem();
  const { engine } = engineFor(system);
  const checks = await engine.checks();
  const ids = checks.map((c) => c.id);
  assert.ok(ids.includes('check_vm_max_map_count'), 'a low max_map_count is found');
  assert.ok(ids.includes('check_vm_swappiness'));
  assert.ok(ids.includes('check_cpu_governor'));
  assert.ok(!ids.includes('check_thp_madvise'), 'a good THP setting is not a problem');
  const gamemode = checks.find((c) => c.id === 'check_gamemode');
  assert.ok(gamemode && /apt|dnf|pacman|zypper|package manager/.test(gamemode.copy));

  const fixed = await engine.runCheck('check_vm_max_map_count');
  assert.equal(fixed.ok, true, fixed.message);
  assert.equal(fs.readFileSync(path.join(system, 'proc/sys/vm/max_map_count'), 'utf8').trim(), '2147483642');
});

test('Linux: CPU, RAM and graphics are read from the kernel, not guessed', async () => {
  const system = fakeSystem();
  const { engine } = engineFor(system);
  const rig = await engine.detect();
  assert.equal(rig.cpu.name, 'AMD Ryzen 7 7800X3D');
  assert.equal(rig.cpu.vendor, 'amd');
  assert.equal(rig.cpu.threads, 2);
  assert.equal(rig.cpu.cores, 2);
  assert.equal(rig.ramGB, 31);
  assert.equal(rig.linux.kernel, '6.8.0-test');
  assert.equal(rig.gpu.name, 'No graphics card found');
});

test('Linux sensors: live CPU load and die temperature from procfs and hwmon', () => {
  const root = temp();
  put(root, 'proc/stat', 'cpu  100 0 100 800 0 0 0 0 0 0\n');
  put(root, 'class/hwmon/hwmon0/name', 'coretemp\n');
  put(root, 'class/hwmon/hwmon0/temp1_label', 'Package id 0\n');
  put(root, 'class/hwmon/hwmon0/temp1_input', '63000\n');
  put(root, 'class/hwmon/hwmon1/name', 'acpitz\n');
  put(root, 'class/hwmon/hwmon1/temp1_input', '27800\n');
  const s = new LinuxSensors({ sysRoot: path.join(root, 'class/../'), procRoot: path.join(root, 'proc') });
  // The sysRoot above resolves to the temp root, so /class/hwmon lives where hwmons() looks for class/hwmon.
  let a = s.readAll();
  assert.equal(a.cpuTemp, 63, 'the CPU die sensor is used, not the chassis sensor');
  assert.equal(a.cpuLoad, 20, '100 busy of 1000 total since boot = 20 %');
  put(root, 'proc/stat', 'cpu  100 0 100 1300 0 0 0 0 0 0\n');
  a = s.readAll();
  assert.equal(a.cpuLoad, 0, 'another 500 idle ticks and no work means idle');
  put(root, 'class/hwmon/hwmon0/temp1_input', '0\n');
  assert.equal(s.readAll().cpuTemp, null, '0 means no sensor, never 0 °C');
});

function procStat({ nice = 0, policy = 0 } = {}) {
  const rest = new Array(39).fill('0');
  rest[0] = 'S'; // state
  rest[16] = String(nice);
  rest[38] = String(policy);
  return `123 (comm) ${rest.join(' ')}\n`;
}

test('Linux: /proc/<pid>/stat is parsed with spaces and parentheses in the name', () => {
  const root = temp();
  put(root, '42/comm', 'Elden Ring.exe\n');
  put(root, '42/stat', procStat({ nice: 19, policy: 5 }));
  put(root, '42/status', 'Uid:\t1000\t1000\t1000\t1000\n');
  put(root, '42/environ', 'SteamAppId=1245620\0PATH=/usr/bin\0');
  put(root, '42/cmdline', '/games/Elden Ring.exe\0');
  const p = readProc(42, root);
  assert.equal(p.comm, 'Elden Ring.exe');
  assert.equal(p.nice, 19);
  assert.equal(p.policy, 5, 'SCHED_IDLE');
  assert.equal(p.uid, 1000);
  assert.equal(p.steamApp, '1245620');
  assert.match(p.cmdline, /Elden Ring\.exe/);
});

function boostPc() {
  const root = temp();
  const add = (pid, comm, { nice = 0, policy = 0, uid = 1000, env = '', cmd = '' } = {}) => {
    put(root, `${pid}/comm`, `${comm}\n`);
    put(root, `${pid}/stat`, procStat({ nice, policy }));
    put(root, `${pid}/status`, `Uid:\t${uid}\t${uid}\t${uid}\t${uid}\n`);
    put(root, `${pid}/environ`, env);
    put(root, `${pid}/cmdline`, cmd);
  };
  add(100, 'Game.exe', { env: 'SteamAppId=999\0', cmd: 'C:\\game\\Game.exe\0', nice: 0 });
  add(101, 'chrome', { nice: 0 });
  add(102, 'discord', { nice: 0 });
  add(103, 'steamwebhelper', { env: 'SteamAppId=999\0' });
  add(104, 'baloo_file', { nice: 0 });
  add(105, 'keepassxc', { nice: 0 });
  add(106, 'OtherUserGame.exe', { uid: 1234, env: 'SteamAppId=1\0' });
  return root;
}

test('Linux Game Booster: finds the real game through Steam app ids and only slows actual background apps', async () => {
  const root = boostPc();
  const commands = [];
  const boost = new LinuxBoost({ procRoot: root, uid: 1000, runner: async (cmd, args) => (commands.push(args.join(' ')), { code: 0, stdout: '' }) });
  const game = boost.detect();
  assert.equal(game.pid, 100);
  assert.equal(game.comm, 'Game.exe');

  const changed = await boost.tick({ enabled: true, now: 1_000_000 });
  assert.equal(changed, true);
  assert.equal(boost.active, true);
  assert.equal(boost.game, 'Game');
  const script = commands.join('\n');
  assert.match(script, /renice 19 -p 101/, 'the browser is pushed back');
  assert.match(script, /chrt --idle 0 -p 101/, 'the browser only runs when the CPU is idle');
  assert.match(script, /-p 104/, 'the file indexer is pushed back');
  assert.doesNotMatch(script, /-p 102/, 'voice chat is never slowed');
  assert.doesNotMatch(script, /-p 105/, 'an unrelated app is never slowed');
  assert.doesNotMatch(script, /-p 100/, 'the game itself keeps its priority');
  assert.doesNotMatch(script, /-p 106/, 'other users’ processes are left alone');

  await boost.restore();
  assert.equal(boost.active, false);
  assert.match(commands.join('\n'), /renice 0 -p 101/, 'the browser gets its old nice value back');
});

test('Linux Game Booster: never treats a launcher, a browser or voice chat as the game', () => {
  for (const n of ['steam', 'steamwebhelper', 'discord', 'firefox', 'plasmashell', 'frameforge']) assert.ok(NOT_GAMES.has(n), `${n} is never the game`);
  for (const n of ['discord', 'obs', 'obs-studio', 'spotify', 'teams', 'zoom', 'telegram-desktop', 'signal-desktop']) {
    assert.ok(!BACKGROUND.includes(n), `${n} must never be slowed`);
  }
});

test('Linux cleaner: frees real caches, keeps shader caches, and never deletes a game cache', async () => {
  const home = temp();
  fs.mkdirSync(path.join(home, '.cache/thumbnails/normal'), { recursive: true });
  fs.writeFileSync(path.join(home, '.cache/thumbnails/normal/a.png'), Buffer.alloc(4096));
  fs.mkdirSync(path.join(home, '.cache/mesa_shader_cache'), { recursive: true });
  fs.writeFileSync(path.join(home, '.cache/mesa_shader_cache/x'), Buffer.alloc(9000));
  fs.mkdirSync(path.join(home, '.local/share/Trash/files'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local/share/Trash/files/old.txt'), Buffer.alloc(1000));

  const cleaner = new LinuxCleaner({ home, runner: fakeRunner() });
  const scan = await cleaner.scan();
  const thumbs = scan.items.find((i) => i.id === 'thumbnails');
  assert.equal(thumbs.bytes, 4096);
  assert.equal(scan.items.find((i) => i.id === 'trash').bytes, 1000);

  const r = await cleaner.clean(['thumbnails', 'trash']);
  assert.equal(r.ok, true, r.message);
  assert.equal(fs.existsSync(path.join(home, '.cache/thumbnails/normal/a.png')), false);
  assert.equal(fs.existsSync(path.join(home, '.local/share/Trash/files/old.txt')), false);
  assert.equal(fs.existsSync(path.join(home, '.cache/mesa_shader_cache/x')), true, 'shader caches are kept — deleting them causes stutter');
  assert.ok(!CACHE_ITEMS.some((c) => /shader|mesa/i.test(`${c.id} ${c.paths}`)), 'no shader cache in the catalog');
});

test('Linux: power-profiles-daemon is a first-class tweak, not a text hint', async () => {
  const system = fakeSystem();
  const commands = [];
  let mode = 'balanced'; // the daemon really remembers what it was set to
  const runner = async (cmd, args) => {
    commands.push(`${cmd} ${args.join(' ')}`.trim());
    if (cmd === 'sh' && String(args[1]).includes('powerprofilesctl')) return { code: 0, stdout: '/usr/bin/powerprofilesctl\n' };
    if (cmd === 'powerprofilesctl' && args[0] === 'get') return { code: 0, stdout: `${mode}\n` };
    if (cmd === 'powerprofilesctl' && args[0] === 'set') {
      mode = args[1];
      return { code: 0, stdout: '' };
    }
    return { code: 1, stdout: '', stderr: '' };
  };
  const stores = fakeStores();
  const engine = new LinuxEngine({ ...stores, runner, sandbox: system, onStep: () => {} });
  const state = await engine.state();
  const pp = state.tweaks.find((t) => t.id === 'power_profile');
  assert.equal(pp.available, true);
  assert.equal(pp.on, false);
  const r = await engine.apply(['power_profile']);
  assert.equal(r.ok, true, r.message);
  assert.ok(commands.includes('powerprofilesctl set performance'));
  assert.equal(stores.backups.get('power_profile').kind, 'linux-cmd');
  await engine.revert(['power_profile']);
  assert.ok(commands.includes('powerprofilesctl set balanced'), 'undo restores the mode that was there');
  assert.equal(mode, 'balanced');
});

test('Linux: the tuning plan is honest about what this PC supports', async () => {
  const system = fakeSystem();
  const { engine } = engineFor(system);
  const state = await engine.state();
  // This pretend PC has no AMD card, no ACPI platform profile and no NVIDIA tool.
  for (const id of ['amd_dpm', 'platform_profile', 'nvidia_persist']) {
    const t = state.tweaks.find((x) => x.id === id);
    assert.equal(t.available, false, `${id} is not offered on a PC without it`);
  }
  assert.equal(state.categories.length, 8);
  assert.ok(state.available >= 20);
});

test('Linux: the change log keeps the real before → after values', async () => {
  const { engine, stores } = engineFor(fakeSystem());
  const r = await engine.apply(['vm_swappiness']);
  assert.equal(r.ok, true, r.message);
  const entry = stores.changeMap.get('vm_swappiness');
  assert.ok(entry, 'the change is listed');
  assert.match(entry.details[0], /60 → 10/, `saved before → after, got “${entry.details[0]}”`);
  assert.doesNotMatch(entry.details[0], /10 → 10/, 'the new value is never mistaken for the old one');
});

test('Linux: a drive already on the right scheduler stays available and on', async () => {
  const { engine } = engineFor(fakeSystem());
  const r = await engine.apply(['io_scheduler']);
  assert.equal(r.ok, true, r.message);
  const io = (await engine.state()).tweaks.find((t) => t.id === 'io_scheduler');
  assert.equal(io.available, true, 'the tweak is still offered after it was applied');
  assert.equal(io.on, true, 'the drive really is on the wanted scheduler');
});

test('Linux: Optimize targets every available setting, even the ones already on', () => {
  const list = [
    { id: 'off', state: { available: true, on: false } },
    { id: 'on', state: { available: true, on: true } },
    { id: 'missing', state: { available: false, on: false } },
    null,
  ];
  assert.deepEqual(autoTweakIds(list), ['off', 'on']);
  assert.deepEqual(autoTweakIds(null), []);
});

test('Linux: a refused optional device value does not abort the rest of the batch', async () => {
  const system = fakeSystem();
  // Add a directory where the sysfs file should be: writing it fails exactly like a read-only queue knob.
  const ro = path.join(system, 'sys/block/nvme0n1/queue/add_random');
  fs.rmSync(ro);
  fs.mkdirSync(ro);
  const { engine, stores } = engineFor(system);
  const r = await engine.apply(['storage_latency']);
  assert.equal(r.ok, true, r.message);
  assert.match(r.message, /optional device value/);
  assert.equal(r.applied, 1, 'the rest of the storage tweak is still applied');
  const backup = stores.backups.get('storage_latency');
  assert.ok(backup, 'the values that did change are saved for Undo');
  assert.ok(backup.entries.every((e) => !e.path.endsWith('nvme0n1/queue/add_random')), 'the refused path is not recorded as changed');
  const after = await engine.state();
  assert.equal(after.tweaks.find((t) => t.id === 'storage_latency').on, false, 'the tweak is honestly off while one target is still old');
});

test('Linux: a normal refused write still records every value that did change', async () => {
  const system = fakeSystem();
  // swappiness is a core setting; make its target a directory so the write is refused.
  const sw = path.join(system, 'proc/sys/vm/swappiness');
  fs.rmSync(sw);
  fs.mkdirSync(sw);
  const { engine, stores } = engineFor(system);
  const r = await engine.apply(['vm_swappiness', 'kernel_nmi']);
  assert.equal(r.ok, false, 'a refused core value is still reported');
  assert.equal(r.partial, true);
  assert.deepEqual(r.failed, ['Keep games out of swap']);
  assert.equal(r.applied, 1, 'the other value that did change is counted');
  assert.ok(stores.changeMap.get('kernel_nmi'), 'the successful value is in the change list');
  assert.equal(stores.changeMap.has('vm_swappiness'), false, 'the refused value is not recorded as applied');
  assert.ok(stores.backups.get('kernel_nmi'), 'the successful value has an exact Undo');
});

test('Linux: the sign-in entry is wanted only while Auto Mode has tuning to reapply', () => {
  assert.equal(linuxAutostartWanted({ autoMode: false, reapplyOnStartup: true }), false);
  assert.equal(linuxAutostartWanted({ autoMode: true, reapplyOnStartup: false }), false);
  assert.equal(linuxAutostartWanted({ autoMode: false, reapplyOnStartup: false }), false);
  assert.equal(linuxAutostartWanted({ autoMode: true, reapplyOnStartup: true }), true);
  assert.equal(linuxAutostartWanted(null), false);
});

test('Linux: a hidden start is allowed only when it has Auto Mode tuning to reapply', () => {
  const on = { autoMode: true, reapplyOnStartup: true };
  assert.equal(linuxHiddenStartWanted({ hidden: true, settings: on }), true);
  assert.equal(linuxHiddenStartWanted({ hidden: false, settings: on }), false);
  assert.equal(linuxHiddenStartWanted({ hidden: true, reopened: true, settings: on }), false);
  assert.equal(linuxHiddenStartWanted({ hidden: true, settings: on, noReapply: true }), false);
  assert.equal(linuxHiddenStartWanted({ hidden: true, settings: { autoMode: false, reapplyOnStartup: true } }), false);
  assert.equal(linuxHiddenStartWanted({ hidden: true, settings: { autoMode: true, reapplyOnStartup: false } }), false);
  assert.equal(linuxHiddenStartWanted({ hidden: true }), false);
});

test('Linux: the sign-in entry uses --hidden and only removes a file FrameForge wrote', async () => {
  const home = temp();
  const desktop = autostartDesktop('/opt/FrameForge/frameforge');
  assert.match(desktop, /Exec="\/opt\/FrameForge\/frameforge" --hidden/);
  assert.match(desktop, /X-FrameForge-Autostart=true/);

  const on = await setLinuxAutostart(true, { home, execPath: '/opt/FrameForge/frameforge' });
  assert.equal(on.ok, true, on.message);
  const file = path.join(home, '.config/autostart/frameforge.desktop');
  assert.match(fs.readFileSync(file, 'utf8'), /Exec="\/opt\/FrameForge\/frameforge" --hidden/);
  await setLinuxAutostart(false, { home });
  assert.equal(fs.existsSync(file), false, 'turning the switch off removes FrameForge\'s entry');

  // A user file with the same name but without our marker is never deleted.
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '[Desktop Entry]\nName=Something else\n');
  await setLinuxAutostart(false, { home });
  assert.equal(fs.existsSync(file), true);
});

test('Linux: restart tries logind, shutdown and reboot, then one bounded privileged fallback', async () => {
  const calls = [];
  let fail = true;
  const runner = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    return fail ? { code: 1, stdout: '', stderr: 'refused' } : { code: 0, stdout: '', stderr: '' };
  };
  const elevated = [];
  const first = await requestLinuxRestart({
    runner,
    elevate: async (script, why) => {
      elevated.push([script, why]);
      return { ok: true };
    },
  });
  assert.equal(first.ok, true);
  assert.equal(elevated.length, 1, 'exactly one privileged fallback');
  assert.match(elevated[0][0], /systemctl reboot --no-block/);
  assert.match(elevated[0][0], /shutdown -r now/);
  assert.ok(calls.some((c) => c === 'shutdown -r now'), 'shutdown(8) is tried before prompting');
  assert.ok(calls.some((c) => c === 'reboot -f'), 'a root reboot is tried before prompting');

  fail = false;
  calls.length = 0;
  const second = await requestLinuxRestart({ runner, elevate: () => assert.fail('no prompt when logind accepts') });
  assert.equal(second.ok, true);
  assert.equal(second.via, 'systemctl');
  assert.equal(calls[0], 'systemctl reboot --no-block');

  fail = true;
  const forceCalls = [];
  const forced = await requestLinuxRestart({
    runner: async (cmd, args) => {
      forceCalls.push([cmd, ...args].join(' '));
      return { code: 1, stdout: '', stderr: 'no' };
    },
    elevate: async () => ({ ok: false, message: 'The administrator prompt was dismissed.' }),
    force: true,
  });
  assert.equal(forced.ok, false);
  assert.match(forced.message, /dismissed/);
  assert.equal(forceCalls[0], 'systemctl reboot --force --no-block');
});

test('Linux: Optimize checks and applies every available setting, including the 1-second-hitch set, in one prompt', async () => {
  const { engine, elevated } = engineFor(fakeSystem());
  const state = await engine.state();
  const ids = state.tweaks.filter((t) => t.available).map((t) => t.id);
  assert.ok(ids.length >= 20, `only ${ids.length} tweaks are available in the sandbox`);
  assert.equal(ids.length, state.available);

  const r = await engine.apply(ids);
  assert.equal(r.ok, true, r.message);
  assert.equal(elevated.length, 1, 'all kernel and device writes share one password prompt');
  assert.equal(r.checked, ids.length, 'Optimize checks every available setting, not only the off ones');
  assert.equal(r.applied + r.already, r.checked);
  assert.ok(r.applied >= 15, `only ${r.applied} settings changed`);
  assert.match(r.message, /applied/);

  const after = await engine.state();
  for (const id of [
    'thp_defrag', 'vm_writeback', 'vm_dirty_ratio', 'vm_watermark', 'vm_compaction', 'vm_stat_interval',
    'vfs_cache_pressure', 'numa_balancing', 'ksm_off', 'usb_autosuspend', 'storage_latency', 'sata_lpm', 'net_latency',
  ]) {
    const t = after.tweaks.find((x) => x.id === id);
    assert.equal(t.on, true, `${id} is on after Optimize: ${t.value}`);
  }

  const again = await engine.apply(ids);
  assert.equal(again.ok, true, again.message);
  assert.equal(again.applied, 0, 'a second pass changes nothing');
  assert.equal(again.checked, ids.length, 'a second pass still checks every available setting');
  assert.match(again.message, /Checked all .* already exactly right/);
});

test('Linux: a failed tool change fails the batch and is never reported as applied', async () => {
  const runner = async (cmd, args) => {
    if (cmd === 'sh' && String(args[1]).includes('powerprofilesctl')) return { code: 0, stdout: '/usr/bin/powerprofilesctl\n' };
    if (cmd === 'powerprofilesctl' && args[0] === 'get') return { code: 0, stdout: 'balanced\n' };
    if (cmd === 'powerprofilesctl' && args[0] === 'set') return { code: 1, stdout: '', stderr: 'the daemon refused' };
    return { code: 1, stdout: '', stderr: '' };
  };
  const { engine, stores } = engineFor(fakeSystem(), { runner });
  const r = await engine.apply(['power_profile']);
  assert.equal(r.ok, false, 'a refused tool is a failure, not a success');
  assert.deepEqual(r.failed, ['Power daemon: performance mode']);
  assert.equal(stores.changeMap.has('power_profile'), false, 'nothing was recorded as applied');
  assert.ok(stores.backups.get('power_profile'), 'the old mode is still saved so Undo can work');
});

test('Linux: lspci names the card, not its device class', async () => {
  const system = fakeSystem();
  put(system, 'sys/class/drm/card0/device/vendor', '0x1002\n');
  put(system, 'sys/class/drm/card0/device/mem_info_vram_total', String(16 * 1024 ** 3));
  const runner = async (cmd) => {
    if (cmd === 'lspci') {
      return {
        code: 0,
        stdout:
          '03:00.0 "VGA compatible controller" "Advanced Micro Devices, Inc. [AMD/ATI] [1002]" "Navi 21 [Radeon RX 6800 XT] [73bf]" -r00\n',
      };
    }
    return { code: 1, stdout: '', stderr: '' };
  };
  const { engine } = engineFor(system, { runner });
  const rig = await engine.detect();
  assert.match(rig.gpu.name, /Radeon RX 6800 XT/, `got “${rig.gpu.name}”`);
  assert.doesNotMatch(rig.gpu.name, /VGA compatible controller/);
  assert.equal(rig.gpu.vendor, 'amd');
  assert.equal(rig.gpu.vramGB, 16);
});

test('Linux sensors: AMD power, fan, clock and VRAM are read from the card', () => {
  const root = temp();
  put(root, 'proc/stat', 'cpu  100 0 100 800 0 0 0 0 0 0\n');
  put(root, 'class/hwmon/hwmon0/name', 'k10temp\n');
  put(root, 'class/hwmon/hwmon0/temp1_label', 'Tctl\n');
  put(root, 'class/hwmon/hwmon0/temp1_input', '55000\n');
  const card = 'class/drm/card0/device';
  put(root, `${card}/vendor`, '0x1002\n');
  put(root, `${card}/gpu_busy_percent`, '77\n');
  put(root, `${card}/mem_info_vram_used`, String(2 * 1024 ** 3));
  put(root, `${card}/mem_info_vram_total`, String(16 * 1024 ** 3));
  put(root, `${card}/pp_dpm_sclk`, '0: 500Mhz *\n1: 2000Mhz\n');
  put(root, `${card}/hwmon/hwmon3/temp1_input`, '60000\n');
  put(root, `${card}/hwmon/hwmon3/power1_average`, '120000000\n');
  put(root, `${card}/hwmon/hwmon3/fan1_input`, '1500\n');
  const a = new LinuxSensors({ sysRoot: root, procRoot: path.join(root, 'proc') }).readAll();
  assert.equal(a.cpuTemp, 55);
  assert.equal(a.gpuTemp, 60);
  assert.equal(a.gpuLoad, 77);
  assert.equal(a.gpuPower, 120);
  assert.equal(a.gpuFan, 1500);
  assert.equal(a.gpuClock, 500);
  assert.equal(a.vramUsed, 2048);
  assert.equal(a.vramTotal, 16384);
});

test('Linux Game Booster: new game names take effect without a restart', () => {
  const boost = new LinuxBoost({ extraGames: ['OldGame.exe'] });
  assert.deepEqual(boost.extraGames, ['oldgame']);
  boost.setExtraGames(['NewGame.EXE', '  ', 'another']);
  assert.deepEqual(boost.extraGames, ['newgame', 'another']);
});

test('Linux: sysfs write script marks optional per-device values and parses their refusal', () => {
  const { engine } = engineFor(fakeSystem());
  const script = engine.writeScript([{ path: '/sys/block/nvme0n1/queue/add_random', value: '0', optional: true }], []);
  assert.match(script, /FAIL-OPT \/sys\/block\/nvme0n1\/queue\/add_random/);
  const parsed = engine.scriptResult({ code: 0, stdout: 'FAIL-OPT /sys/block/x/queue/iostats\n', stderr: '' });
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.optionalFailed, ['/sys/block/x/queue/iostats']);
});

test('Linux: NVIDIA persistence is folded into the same one-prompt batch', async () => {
  const system = fakeSystem();
  let enabled = false;
  const runner = async (cmd, args) => {
    if (cmd === 'sh' && String(args[1]).includes('nvidia-smi')) return { code: 0, stdout: '/usr/bin/nvidia-smi\n' };
    if (cmd === 'nvidia-smi' && args[0] === '--query-gpu=persistence_mode') return { code: 0, stdout: `${enabled ? 'Enabled' : 'Disabled'}\n` };
    return { code: 1, stdout: '', stderr: '' };
  };
  const elevated = [];
  const { engine } = engineFor(system, {
    runner,
    elevate: async (script) => {
      elevated.push(script);
      if (script.includes('nvidia-smi -pm 1')) enabled = true;
      execFileSync('/bin/sh', ['-c', script], { stdio: 'pipe' });
      return { ok: true, message: '' };
    },
  });
  const r = await engine.apply(['cpu_governor', 'nvidia_persist']);
  assert.equal(r.ok, true, r.message);
  assert.equal(elevated.length, 1, 'kernel values and NVIDIA persistence share one password prompt');
  assert.match(elevated[0], /scaling_governor/);
  assert.match(elevated[0], /nvidia-smi -pm 1/);
  assert.equal(enabled, true);
});

test('Linux cleaner: running as root cleans system caches without asking for rights', async () => {
  const calls = [];
  const runner = async (cmd) => {
    calls.push(cmd);
    return { code: 0, stdout: '', stderr: '' };
  };
  const cleaner = new LinuxCleaner({ home: temp(), uid: 0, runner });
  const r = await cleaner.clean(['journal']);
  assert.equal(r.ok, true, r.message);
  assert.ok(calls.includes('/bin/sh'), 'the root command runs directly');
  assert.ok(!calls.includes('pkexec'), 'no pointless password prompt for a root process');
});
