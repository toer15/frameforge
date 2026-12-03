// FrameForge on Linux: real gaming tuning for Linux, not a demo.
//
// Everything here changes the real Linux PC, reads back every value from the kernel to prove it, and can
// put every value back exactly as it was. It is built around three rules:
//
//   1. Nothing is guessed. Every switch reports what /proc and /sys (or the tool itself) say right now.
//   2. One password prompt. All writes for a change are collected into a single script and run once through
//      pkexec (or sudo when the user already has passwordless sudo), never one prompt per setting.
//   3. Nothing is permanent behind the user's back. FrameForge writes kernel and device values only, keeps
//      the previous values on disk, and restores them from its own Undo. A reboot resets the kernel values,
//      so FrameForge puts its tuning back on the next start when Auto Mode is on.
//
// The module has no Electron dependency, so it can be tested on any Linux machine:
//   node --test tests/linux.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { run } = require('./util');

const LOGICAL_ROOTS = ['/sys/', '/proc/sys/'];

/** Files we are allowed to write. Anything else is refused, even if a tweak asks for it. */
function safePath(p) {
  if (typeof p !== 'string' || p.includes('\0') || p.includes('\n')) return null;
  if (p.includes('..') || p.includes('//')) return null; // no path tricks, however the tweak is written
  if (!LOGICAL_ROOTS.some((root) => p.startsWith(root))) return null;
  if (!/^[\w./@+-]+$/.test(p)) return null;
  return p;
}

/** Values we are allowed to write: short, single-line, no shell surprises. */
function safeValue(v) {
  const s = String(v == null ? '' : v);
  if (!s || s.length > 128 || /[\0\n\r]/.test(s)) return null;
  return /^[\w.:+@%/\[\] -]+$/.test(s) ? s : null;
}

/** The value inside a sysfs choice list: "[performance] powersave" → "performance". */
function choiceValue(text) {
  const s = String(text == null ? '' : text).trim();
  const m = s.match(/\[([^\]]+)\]/);
  return m ? m[1].trim() : s.split(/\s+/)[0] || '';
}

const trim = (v) => (v == null ? null : String(v).trim());
const same = (a, b) => {
  if (a == null || b == null) return false;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return String(a).trim() === String(b).trim();
};

const GB = 1024 ** 3;
const round1 = (n) => Math.round(Number(n) * 10) / 10;

class LinuxEngine {
  /**
   * @param {object} o
   * @param {object} [o.backup]    FrameForge's backup store ({ get, put, remove })
   * @param {object} [o.changes]   FrameForge's change log store ({ put, remove })
   * @param {object} [o.settings]  FrameForge's settings store ({ get, set })
   * @param {Function} [o.runner]  runs a program, resolves { code, stdout, stderr }
   * @param {Function} [o.onStep]  called with { id, name, status, message } while a change runs
   * @param {string} [o.sysRoot]   /sys (tests point this at a temporary tree)
   * @param {string} [o.procRoot]  /proc
   * @param {string} [o.home]
   * @param {Function} [o.elevate] replaces the password prompt (tests run the script directly)
   * @param {string} [o.sandbox]   prefixes every path written, for tests
   */
  constructor({
    backup = null,
    changes = null,
    settings = null,
    runner = run,
    onStep = null,
    sysRoot = '/sys',
    elevate = null,
    sandbox = null,
    env = process.env,
  } = {}) {
    this.backup = backup;
    this.changes = changes;
    this.settings = settings;
    this.runner = runner;
    this.onStep = onStep;
    this.sysRoot = sysRoot;
    this.elevate = elevate;
    this.sandbox = sandbox;
    this.env = env;
    this.lastRig = null;
    this._method = null; // 'root' | 'pkexec' | 'sudo' | 'none'
    this._tools = { at: 0, data: null };
    this._checks = { at: 0, data: null };
  }

  // ---------------------------------------------------------------- filesystem helpers

  map(p) {
    if (!this.sandbox) return p;
    return path.join(this.sandbox, p.replace(/^\/+/, ''));
  }

  read(p) {
    try {
      return fs.readFileSync(this.map(p), 'utf8');
    } catch {
      return null;
    }
  }

  readTrim(p) {
    const t = this.read(p);
    return t == null ? null : t.replace(/\s+$/, '').replace(/^\s+/, '');
  }

  readInt(p) {
    const n = Number(this.readTrim(p));
    return Number.isFinite(n) ? n : null;
  }

  exists(p) {
    try {
      fs.accessSync(this.map(p));
      return true;
    } catch {
      return false;
    }
  }

  list(p) {
    try {
      return fs.readdirSync(this.map(p));
    } catch {
      return [];
    }
  }

  step(id, name, status, message) {
    if (!this.onStep) return;
    try {
      this.onStep({ id, name, status, message });
    } catch {}
  }

  // ---------------------------------------------------------------- privileges

  /** How changes get administrator rights here: root, pkexec, passwordless sudo, or nothing. */
  async method() {
    if (this.elevate) return 'test';
    if (this._method) return this._method;
    if (typeof process.getuid === 'function' && process.getuid() === 0) return (this._method = 'root');
    const has = async (bin) => (await this.runner('sh', ['-c', `command -v ${bin}`], { timeout: 4000 })).code === 0;
    if (await has('pkexec')) return (this._method = 'pkexec');
    if (await has('sudo')) {
      const ok = await this.runner('sudo', ['-n', 'true'], { timeout: 4000 });
      if (ok.code === 0) return (this._method = 'sudo');
    }
    return (this._method = 'none');
  }

  /**
   * Run one script with the rights it needs. Returns { ok, message }.
   * A missing graphical password agent is reported, never worked around.
   */
  async privileged(script, why = 'these Linux tweaks', timeoutMs = null) {
    if (this.elevate) return this.elevate(script);
    const method = await this.method();
    if (method === 'root') {
      const r = await this.runner('sh', ['-c', script], { timeout: timeoutMs || 60000 });
      return this.scriptResult(r);
    }
    if (method === 'pkexec') {
      // A dismissed password dialog leaves pkexec waiting. Callers that cannot wait (restart) pass a
      // shorter timeout so the UI can recover instead of sitting on "Restarting…" indefinitely.
      const r = await this.runner('pkexec', ['/bin/sh', '-c', script], { timeout: timeoutMs || 180000, env: this.env });
      return this.scriptResult(r, 'pkexec');
    }
    if (method === 'sudo') {
      const r = await this.runner('sudo', ['-n', '/bin/sh', '-c', script], { timeout: timeoutMs || 60000 });
      return this.scriptResult(r);
    }
    return {
      ok: false,
      noRights: true,
      script,
      message: `FrameForge needs administrator rights to change ${why}. Install polkit (pkexec) or run the change from a terminal — the exact commands are under “Show the commands”.`,
    };
  }

  scriptResult(r, via) {
    const out = String((r && r.stdout) || '');
    const failed = [...out.matchAll(/^FAIL (.+)$/gm)].map((m) => m[1].trim());
    const optionalFailed = [...out.matchAll(/^FAIL-OPT (.+)$/gm)].map((m) => m[1].trim());
    if (failed.length) {
      return {
        ok: false,
        failed,
        optionalFailed,
        script: null,
        partial: true,
        message: `The kernel refused ${failed.length === 1 ? 'one value' : `${failed.length} values`} (${failed.slice(0, 2).join(', ')}). The old values are saved: press Undo on the Linux page to put everything back.`,
      };
    }
    if (r && r.code !== 0) {
      const said = String((r.stderr || r.stdout || '').trim()).split('\n')[0].slice(0, 180);
      return { ok: false, message: `${via === 'pkexec' ? 'The administrator prompt was dismissed' : 'The change was refused'}${said && !/^$/.test(said) ? `: ${said}` : '.'}` };
    }
    // Optional per-device values (extra drives, USB devices, SATA hosts) are allowed to refuse without
    // failing the whole batch. The successful values are still recorded and can be undone.
    return { ok: true, message: '', optionalFailed };
  }

  /** The shell that applies pairs of { path, value }, with a FAIL line per refused value. */
  writeScript(entries, pre = []) {
    const lines = ['#!/bin/sh', '# FrameForge — apply Linux gaming tuning']; // kept as a script so it can be copied and run by hand
    for (const p of pre) lines.push(String(p));
    for (const e of entries) {
      const p = safePath(e.path);
      const v = safeValue(e.value);
      if (!p || v == null) continue;
      const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
      // Only whitelisted paths and values reach this script; a refused write says FAIL so it is reported.
      lines.push(`printf '%s\\n' ${quote(v)} > ${quote(this.map(p))} 2>/dev/null || echo "${e.optional ? 'FAIL-OPT' : 'FAIL'} ${p}"`);
    }
    return lines.join('\n');
  }

  // ---------------------------------------------------------------- the tweak catalog

  cpuDirs() {
    const base = `${this.sysRoot}/devices/system/cpu`;
    const dirs = [];
    for (const name of this.list(`${base}/cpufreq`)) {
      if (name.startsWith('policy')) dirs.push(`${base}/cpufreq/${name}`);
    }
    if (dirs.length) return dirs;
    for (const name of this.list(base).sort()) {
      if (!/^cpu\d+$/.test(name)) continue;
      if (this.exists(`${base}/${name}/cpufreq/scaling_governor`)) dirs.push(`${base}/${name}/cpufreq`);
    }
    return dirs;
  }

  /** Every policy that offers the wanted governor. */
  governorTargets(value = 'performance') {
    const out = [];
    for (const dir of this.cpuDirs()) {
      const choices = trim(this.read(`${dir}/scaling_available_governors`)) || '';
      if (!choices.split(/\s+/).includes(value)) continue;
      out.push({ path: `${dir}/scaling_governor`, value, label: 'CPU governor' });
    }
    return out;
  }

  eppTargets(value = 'performance') {
    const out = [];
    for (const dir of this.cpuDirs()) {
      const p = `${dir}/energy_performance_preference`;
      const choices = trim(this.read(`${dir}/energy_performance_available_preferences`)) || '';
      if (!this.exists(p) || !choices.split(/\s+/).includes(value)) continue;
      out.push({ path: p, value, label: 'Energy performance preference' });
    }
    return out;
  }

  /** /sys/block devices that really have a scheduler and are not loop/raid/virtual devices. */
  ioDevices() {
    const out = [];
    for (const name of this.list(`${this.sysRoot}/block`)) {
      if (/^(loop|ram|zram|dm-|md|sr|fd)/.test(name)) continue;
      const base = `${this.sysRoot}/block/${name}/queue`;
      const choices = trim(this.read(`${base}/scheduler`));
      if (!choices) continue;
      // Keep the bracketed value too: it is the one that is active right now, and a drive that already
      // uses the wanted scheduler must still report the setting as available.
      out.push({ name, base, choices: choices.replace(/[\[\]]/g, ' ').split(/\s+/).filter(Boolean) });
    }
    return out;
  }

  amdCards() {
    const out = [];
    for (const name of this.list(`${this.sysRoot}/class/drm`)) {
      if (!/^card\d+$/.test(name)) continue;
      const dev = `${this.sysRoot}/class/drm/${name}/device`;
      const vendor = trim(this.read(`${dev}/vendor`)) || '';
      if (vendor.toLowerCase() !== '0x1002') continue;
      if (!this.exists(`${dev}/power_dpm_force_performance_level`)) continue;
      out.push(dev);
    }
    return out;
  }

  /** The catalog, built for this machine: a tweak that does not exist here is simply unavailable. */
  catalog() {
    const T = [];
    const add = (t) => T.push(t);
    const sys = (p) => `${this.sysRoot}/${p}`.replace(/\/+/g, '/');
    const self = this;

    add({
      id: 'cpu_governor',
      cat: 'cpu',
      name: 'Full CPU speed (performance governor)',
      desc: 'Tells the kernel to keep every core at its highest clock instead of scaling down between frames. This is the single biggest Linux gaming tweak: it removes the ramp-up delay when a game suddenly needs the CPU, and steadies frame times.',
      what: ['/sys/devices/system/cpu/cpufreq/policy*/scaling_governor = performance'],
      risk: 'safe',
      async targets() {
        return self.governorTargets('performance');
      },
    });

    add({
      id: 'cpu_epp',
      cat: 'cpu',
      name: 'Performance energy hint (EPP)',
      desc: 'Newer AMD and Intel CPUs let the kernel choose between power saving and performance through an energy hint. “Performance” keeps clocks high and stops the processor from drifting down mid-match.',
      what: ['/sys/devices/system/cpu/cpufreq/policy*/energy_performance_preference = performance'],
      risk: 'safe',
      async targets() {
        return self.eppTargets('performance');
      },
    });

    add({
      id: 'cpu_boost',
      cat: 'cpu',
      name: 'Keep CPU boost enabled',
      desc: 'Some Linux power tools switch CPU boost off to save power. This turns it back on, so the processor can reach its boost clocks while you play.',
      what: ['/sys/devices/system/cpu/cpufreq/boost = 1 (and /sys/devices/system/cpu/boost = 1 when present)'],
      risk: 'safe',
      async targets() {
        const out = [];
        for (const p of [sys('devices/system/cpu/cpufreq/boost'), sys('devices/system/cpu/boost')]) {
          const v = trim(self.read(p));
          if (v === '0' || v === '1') out.push({ path: p, value: '1', label: 'CPU boost' });
        }
        return out;
      },
    });

    add({
      id: 'kernel_nmi',
      cat: 'kernel',
      name: 'Stop the NMI watchdog',
      desc: 'The kernel’s NMI watchdog is a debugging feature that quietly costs a little CPU time and can add jitter. Gaming PCs do not need it.',
      what: ['/proc/sys/kernel/nmi_watchdog = 0'],
      risk: 'safe',
      async targets() {
        if (!self.exists('/proc/sys/kernel/nmi_watchdog')) return [];
        return [{ path: '/proc/sys/kernel/nmi_watchdog', value: '0', label: 'NMI watchdog' }];
      },
    });

    add({
      id: 'vm_swappiness',
      cat: 'memory',
      name: 'Keep games out of swap',
      desc: 'Linux starts moving memory to swap surprisingly early. Lowering swappiness keeps game assets in RAM, which avoids the multi-second freezes you get when a game is paged back in from an SSD.',
      what: ['/proc/sys/vm/swappiness = 10 (never raises a value that is already lower)'],
      risk: 'safe',
      async targets() {
        if (!self.exists('/proc/sys/vm/swappiness')) return [];
        return [{ path: '/proc/sys/vm/swappiness', value: '10', label: 'Swappiness', compare: 'lte' }];
      },
    });

    add({
      id: 'vm_max_map_count',
      cat: 'memory',
      name: 'Proton memory maps (max_map_count)',
      desc: 'Many Windows games run through Proton need a very high number of memory maps. The default 65530 makes some games refuse to start or crash with an out-of-memory error. This is the setting every Proton guide asks you to raise, and it is safe to keep high.',
      what: ['/proc/sys/vm/max_map_count = 2147483642'],
      risk: 'safe',
      async targets() {
        if (!self.exists('/proc/sys/vm/max_map_count')) return [];
        return [{ path: '/proc/sys/vm/max_map_count', value: '2147483642', label: 'max_map_count', compare: 'gte' }];
      },
    });

    add({
      id: 'thp_madvise',
      cat: 'memory',
      name: 'No huge-page stalls (THP madvise)',
      desc: 'When Transparent Huge Pages are set to “always”, the kernel can spend milliseconds compacting memory in the middle of a frame, which shows up as a stutter. “madvise” keeps huge pages for programs that ask for them — games and Proton still get them — without the surprise stalls.',
      what: ['/sys/kernel/mm/transparent_hugepage/enabled = madvise'],
      risk: 'safe',
      async targets() {
        const p = sys('kernel/mm/transparent_hugepage/enabled');
        if (!self.exists(p)) return [];
        return [{ path: p, value: 'madvise', label: 'Transparent Huge Pages', choice: true, okValues: ['madvise', 'never'] }];
      },
    });

    add({
      id: 'thp_defrag',
      cat: 'stutter',
      name: 'No huge-page compaction stalls',
      desc: '“madvise” keeps huge pages for the programs that ask for them, but the kernel can still compact memory synchronously when a huge page is requested — a pause that lands as a hitch. “defer” lets the kernel defer that work instead of freezing a frame for it. Games that use madvise still get their huge pages; the surprise stall is what goes away.',
      what: ['/sys/kernel/mm/transparent_hugepage/defrag = defer (never is also accepted)'],
      risk: 'safe',
      async targets() {
        const p = sys('kernel/mm/transparent_hugepage/defrag');
        if (!self.exists(p)) return [];
        return [{ path: p, value: 'defer', label: 'THP defrag', choice: true, okValues: ['defer', 'never'] }];
      },
    });

    add({
      id: 'vm_writeback',
      cat: 'stutter',
      name: 'Fewer writeback pauses',
      desc: 'Linux pushes dirty pages to disk every five seconds by default. On a busy drive that becomes a small periodic pause, and on a slow drive it can become the one-second freeze players notice. Writing back less often and letting dirty pages live longer spreads that work out and keeps the game off the I/O path.',
      what: ['/proc/sys/vm/dirty_writeback_centisecs = 1500 (15 s, never lowered)', '/proc/sys/vm/dirty_expire_centisecs = 3000 (30 s, never lowered)'],
      risk: 'safe',
      async targets() {
        const out = [];
        const wb = '/proc/sys/vm/dirty_writeback_centisecs';
        const ex = '/proc/sys/vm/dirty_expire_centisecs';
        if (self.exists(wb)) out.push({ path: wb, value: '1500', label: 'Writeback interval', compare: 'gte' });
        if (self.exists(ex)) out.push({ path: ex, value: '3000', label: 'Dirty page lifetime', compare: 'gte' });
        return out;
      },
    });

    add({
      id: 'vm_dirty_ratio',
      cat: 'stutter',
      name: 'Start flushing before the disk stalls',
      desc: 'When too much dirty memory builds up, Linux has to stop a process and flush it all at once. Starting background writeback earlier and lowering the hard dirty limit makes that big flush much less likely, so a texture load or a save does not turn into a visible pause.',
      what: ['/proc/sys/vm/dirty_background_ratio = 5 (never raised)', '/proc/sys/vm/dirty_ratio = 15 (never raised)'],
      risk: 'safe',
      async targets() {
        const out = [];
        const bg = '/proc/sys/vm/dirty_background_ratio';
        const hard = '/proc/sys/vm/dirty_ratio';
        if (self.exists(bg)) out.push({ path: bg, value: '5', label: 'Background dirty limit', compare: 'lte' });
        if (self.exists(hard)) out.push({ path: hard, value: '15', label: 'Hard dirty limit', compare: 'lte' });
        return out;
      },
    });

    add({
      id: 'vm_watermark',
      cat: 'stutter',
      name: 'No memory watermark spikes',
      desc: 'The kernel can briefly boost its free-memory watermark, which makes kswapd and direct reclaim work harder just as a game asks for memory. Turning the boost off keeps reclaim steady instead of spiking in the middle of a scene.',
      what: ['/proc/sys/vm/watermark_boost_factor = 0'],
      risk: 'safe',
      async targets() {
        const p = '/proc/sys/vm/watermark_boost_factor';
        if (!self.exists(p)) return [];
        return [{ path: p, value: '0', label: 'Watermark boost', compare: 'lte' }];
      },
    });

    add({
      id: 'vm_compaction',
      cat: 'stutter',
      name: 'Quiet background compaction',
      desc: 'Proactive memory compaction moves pages around in the background to make room for huge pages. That work is invisible until it competes with a frame, then it shows up as a stutter. Setting it to 0 leaves compaction to the moments that actually need it.',
      what: ['/proc/sys/vm/compaction_proactiveness = 0'],
      risk: 'safe',
      async targets() {
        const p = '/proc/sys/vm/compaction_proactiveness';
        if (!self.exists(p)) return [];
        return [{ path: p, value: '0', label: 'Proactive compaction', compare: 'lte' }];
      },
    });

    add({
      id: 'vm_stat_interval',
      cat: 'stutter',
      name: 'Less memory-stat housekeeping',
      desc: 'The kernel refreshes its memory statistics every second by default. On a busy gaming PC those wake-ups are tiny, but they are another thing that can interrupt an otherwise steady frame. Ten seconds is plenty for a desktop and keeps the numbers accurate enough for FrameForge.',
      what: ['/proc/sys/vm/stat_interval = 10 (never lowered)'],
      risk: 'safe',
      async targets() {
        const p = '/proc/sys/vm/stat_interval';
        if (!self.exists(p)) return [];
        return [{ path: p, value: '10', label: 'Memory stat interval', compare: 'gte' }];
      },
    });

    add({
      id: 'vfs_cache_pressure',
      cat: 'stutter',
      name: 'Keep file caches in memory',
      desc: 'The default cache pressure makes Linux reclaim directory and file metadata eagerly. A game reopening assets then has to ask the disk again. A lower pressure keeps that metadata warm, which removes a common source of small loading hitches.',
      what: ['/proc/sys/vm/vfs_cache_pressure = 50 (never raised)'],
      risk: 'safe',
      async targets() {
        const p = '/proc/sys/vm/vfs_cache_pressure';
        if (!self.exists(p)) return [];
        return [{ path: p, value: '50', label: 'VFS cache pressure', compare: 'lte' }];
      },
    });

    add({
      id: 'numa_balancing',
      cat: 'stutter',
      name: 'Stop NUMA page migration',
      desc: 'On multi-chiplet Ryzen and multi-socket PCs, the kernel periodically scans memory and moves pages between NUMA nodes. A game thread can be migrated with its memory, which shows up as a hitch. Turning the automatic balancing off keeps the game where it started.',
      what: ['/proc/sys/kernel/numa_balancing = 0'],
      risk: 'caution',
      riskNote: 'Changes a system default',
      async targets() {
        const p = '/proc/sys/kernel/numa_balancing';
        if (!self.exists(p)) return [];
        return [{ path: p, value: '0', label: 'NUMA balancing', compare: 'lte' }];
      },
    });

    add({
      id: 'ksm_off',
      cat: 'stutter',
      name: 'Stop KSM memory scanning',
      desc: 'Kernel Samepage Merging scans memory and merges identical pages. It saves RAM on servers and virtual machines, but the scanning steals CPU time and can wake a core at the wrong moment. A gaming desktop does not need it.',
      what: ['/sys/kernel/mm/ksm/run = 0'],
      risk: 'caution',
      riskNote: 'Changes a system default',
      async targets() {
        const p = sys('kernel/mm/ksm/run');
        if (!self.exists(p)) return [];
        return [{ path: p, value: '0', label: 'KSM scanner' }];
      },
    });

    add({
      id: 'usb_autosuspend',
      cat: 'stutter',
      name: 'USB devices stay awake',
      desc: 'USB autosuspend parks keyboards, mice, headsets, controllers and audio interfaces when they look idle. Waking them takes a moment, and a burst of input or audio can arrive just as the device is coming back. Keeping real USB devices on removes that wake-up from the input path.',
      what: ['/sys/bus/usb/devices/*/power/control = on (real devices, not root hubs)'],
      risk: 'caution',
      riskNote: 'Uses a little more power',
      async targets() {
        const out = [];
        for (const dev of self.list(sys('bus/usb/devices'))) {
          if (/^usb\d+$/.test(dev)) continue; // root hubs are not input or audio devices
          if (!self.exists(sys(`bus/usb/devices/${dev}/idVendor`))) continue;
          const p = sys(`bus/usb/devices/${dev}/power/control`);
          if (!self.exists(p)) continue;
          out.push({ path: p, value: 'on', label: `USB ${dev} power`, optional: true });
        }
        return out;
      },
    });

    add({
      id: 'storage_latency',
      cat: 'storage',
      name: 'Storage queue off the critical path',
      desc: 'Every block device keeps statistics and merges requests by default. On an SSD those jobs add latency without improving throughput. Turning the statistics and entropy flag off, disabling request merging and keeping completions on the same CPU shortens the path a game’s asset read takes.',
      what: ['/sys/block/*/queue/add_random = 0', '/sys/block/*/queue/iostats = 0', '/sys/block/*/queue/nomerges = 2', '/sys/block/*/queue/rq_affinity = 1 or 2'],
      risk: 'safe',
      async targets() {
        const out = [];
        for (const d of self.ioDevices()) {
          const q = d.base;
          const rotational = trim(self.read(`${q}/rotational`)) === '1';
          const add = (file, value, label, compare) => {
            const p = `${q}/${file}`;
            if (!self.exists(p)) return;
            const target = { path: p, value, label: `${d.name} ${label}`, optional: true };
            if (compare) target.compare = compare;
            out.push(target);
          };
          add('add_random', '0', 'entropy flag');
          add('iostats', '0', 'I/O statistics');
          // Turning merging off helps SSD latency; on a spinning disk it costs sequential throughput.
          if (!rotational) add('nomerges', '2', 'request merging');
          add('rq_affinity', '1', 'completion CPU', 'gte');
        }
        return out;
      },
    });

    add({
      id: 'sata_lpm',
      cat: 'storage',
      name: 'SATA links stay awake',
      desc: 'SATA link power management puts the drive link into a low-power state between accesses. The drive has to wake the link before it can answer, which adds a delay to the first read of a level or a save. “max_performance” keeps the link ready; it is a little warmer and uses a little more power.',
      what: ['/sys/class/scsi_host/host*/link_power_management_policy = max_performance'],
      risk: 'caution',
      riskNote: 'Runs a little warmer',
      async targets() {
        const out = [];
        for (const host of self.list(sys('class/scsi_host'))) {
          const p = sys(`class/scsi_host/${host}/link_power_management_policy`);
          if (!self.exists(p)) continue;
          out.push({ path: p, value: 'max_performance', label: `${host} SATA link power`, choice: true, optional: true });
        }
        return out;
      },
    });

    add({
      id: 'net_latency',
      cat: 'network',
      name: 'Steadier online-game packets',
      desc: 'A bigger network backlog absorbs a burst of packets instead of dropping them. Disabling slow-start-after-idle stops a connection from ramping up again after a quiet moment, and TCP Fast Open saves a round trip when a game reconnects. None of this touches UDP game traffic directly, but it keeps everything around it from causing a lag spike.',
      what: ['/proc/sys/net/core/netdev_max_backlog = 16384', '/proc/sys/net/ipv4/tcp_slow_start_after_idle = 0', '/proc/sys/net/ipv4/tcp_fastopen = 3'],
      risk: 'safe',
      async targets() {
        const out = [];
        const backlog = '/proc/sys/net/core/netdev_max_backlog';
        const idle = '/proc/sys/net/ipv4/tcp_slow_start_after_idle';
        const fastopen = '/proc/sys/net/ipv4/tcp_fastopen';
        if (self.exists(backlog)) out.push({ path: backlog, value: '16384', label: 'Network backlog', compare: 'gte' });
        if (self.exists(idle)) out.push({ path: idle, value: '0', label: 'Slow start after idle' });
        if (self.exists(fastopen)) out.push({ path: fastopen, value: '3', label: 'TCP Fast Open' });
        return out;
      },
    });

    add({
      id: 'io_scheduler',
      cat: 'storage',
      name: 'Fast-drive I/O scheduler',
      desc: 'NVMe and SATA SSDs do their own reordering, so the kernel scheduler only adds overhead. “none” is the fastest choice for an SSD; spinning disks keep “mq-deadline”.',
      what: ['/sys/block/*/queue/scheduler = none on solid-state drives (mq-deadline on hard disks)'],
      risk: 'safe',
      async targets() {
        const out = [];
        for (const d of self.ioDevices()) {
          const rotational = trim(self.read(`${d.base}/rotational`)) === '1';
          const want = rotational ? 'mq-deadline' : 'none';
          if (!d.choices.includes(want)) continue;
          out.push({ path: `${d.base}/scheduler`, value: want, label: `${d.name} I/O scheduler`, choice: true });
        }
        return out;
      },
    });

    add({
      id: 'amd_dpm',
      cat: 'gpu',
      name: 'AMD graphics at full clocks',
      desc: 'The AMD driver’s default power level lets the GPU drop clocks to save power. “high” keeps it at its performance level, so the card is already awake when a frame needs it. It runs hotter and louder; Undo puts it back to “auto”.',
      what: ['/sys/class/drm/card*/device/power_dpm_force_performance_level = high'],
      risk: 'caution',
      riskNote: 'Runs hotter and louder',
      async targets() {
        const out = [];
        for (const dev of self.amdCards()) {
          const choices = trim(self.read(`${dev}/power_dpm_force_performance_level`)) ? ['auto', 'high', 'low', 'manual'] : [];
          if (!choices.includes('high')) continue;
          out.push({ path: `${dev}/power_dpm_force_performance_level`, value: 'high', label: 'AMD GPU power level' });
        }
        return out;
      },
    });

    add({
      id: 'pcie_aspm',
      cat: 'gpu',
      name: 'Full-power PCIe link',
      desc: 'PCIe power saving lets the link between the CPU and the graphics card drop to a slower state when idle, then wake up when a frame arrives — a small but real source of stutter. “performance” keeps the link at full speed.',
      what: ['/sys/module/pcie_aspm/parameters/policy = performance'],
      risk: 'caution',
      riskNote: 'Uses a little more power',
      async targets() {
        const p = sys('module/pcie_aspm/parameters/policy');
        const raw = trim(self.read(p));
        if (!raw) return [];
        const choices = raw.replace(/[[\]]/g, ' ').split(/\s+/).filter(Boolean);
        if (!choices.includes('performance')) return [];
        return [{ path: p, value: 'performance', label: 'PCIe ASPM policy', choice: true, okValues: ['performance'] }];
      },
    });

    add({
      id: 'nvidia_persist',
      cat: 'gpu',
      name: 'NVIDIA driver stays loaded',
      desc: 'Persistence mode keeps the NVIDIA kernel driver initialised instead of tearing it down when no game is running. It removes the driver start-up pause on the first frames and keeps GPU state stable between matches.',
      what: ['nvidia-smi -pm 1 (persistence mode)'],
      risk: 'safe',
      cmd: true,
      async available() {
        return (await self.command('nvidia-smi')).ok;
      },
      async read() {
        const r = await self.runner('nvidia-smi', ['--query-gpu=persistence_mode', '--format=csv,noheader'], { timeout: 4000 });
        const v = (r.code === 0 && String(r.stdout).trim().split('\n')[0].trim()) || '';
        return { available: r.code === 0, on: /enabled/i.test(v), value: v || 'unknown' };
      },
      // Runs inside the batch script: root is needed, and folding it in keeps the whole change to one prompt.
      applyCmd: 'nvidia-smi -pm 1 || echo "FAIL nvidia-smi"',
      revertCmd: 'nvidia-smi -pm 0 || echo "FAIL nvidia-smi"',
    });

    add({
      id: 'net_bbr',
      cat: 'network',
      name: 'BBR for lower ping',
      desc: 'BBR is Google’s modern TCP congestion control, and fq is the queue that keeps it fair. Together they cut bufferbloat and the lag spikes caused by a big download or a busy household. UDP game traffic is unaffected — this only helps the rest.',
      what: ['/proc/sys/net/ipv4/tcp_congestion_control = bbr', '/proc/sys/net/core/default_qdisc = fq'],
      risk: 'safe',
      pre: ['modprobe tcp_bbr 2>/dev/null || true'],
      async targets() {
        const out = [];
        const avail = trim(self.read('/proc/sys/net/ipv4/tcp_available_congestion_control')) || '';
        // The bbr module is often built and installed but not loaded until it is asked for.
        const moduleThere = self.exists('/sys/module/tcp_bbr') || self.list(`/lib/modules/${os.release()}/kernel/net/ipv4`).some((f) => f.startsWith('tcp_bbr'));
        if ((avail.split(/\s+/).includes('bbr') || moduleThere) && self.exists('/proc/sys/net/ipv4/tcp_congestion_control')) {
          out.push({ path: '/proc/sys/net/ipv4/tcp_congestion_control', value: 'bbr', label: 'TCP congestion control' });
        }
        if (self.exists('/proc/sys/net/core/default_qdisc')) out.push({ path: '/proc/sys/net/core/default_qdisc', value: 'fq', label: 'Default queue discipline' });
        return out;
      },
    });

    add({
      id: 'platform_profile',
      cat: 'power',
      name: 'Firmware performance profile',
      desc: 'Many laptops and some desktops expose a firmware power profile (the same one Windows uses through its power slider). Setting it to “performance” unlocks higher sustained clocks for long matches.',
      what: ['/sys/firmware/acpi/platform_profile = performance'],
      risk: 'safe',
      async targets() {
        const p = sys('firmware/acpi/platform_profile');
        const choices = (trim(self.read(sys('firmware/acpi/platform_profile_choices'))) || '').split(/\s+/);
        if (!self.exists(p) || !choices.includes('performance')) return [];
        return [{ path: p, value: 'performance', label: 'Platform profile' }];
      },
    });

    add({
      id: 'power_profile',
      cat: 'power',
      name: 'Power daemon: performance mode',
      desc: 'power-profiles-daemon is what many desktops use for their power mode switch. “Performance” tells the CPU and platform to favour speed over battery life, and keeps it there through the whole session.',
      what: ['powerprofilesctl set performance'],
      risk: 'safe',
      cmd: true,
      async available() {
        return (await self.command('powerprofilesctl')).ok;
      },
      async read() {
        const r = await self.runner('powerprofilesctl', ['get'], { timeout: 4000 });
        const v = (r.code === 0 && String(r.stdout).trim()) || '';
        return { available: r.code === 0, on: v === 'performance', value: v || 'unknown' };
      },
      async apply() {
        // powerprofilesctl asks polkit itself, so this needs no shell prompt of ours.
        const r = await self.runner('powerprofilesctl', ['set', 'performance'], { timeout: 30000 });
        return { ok: r.code === 0, message: r.code === 0 ? '' : String(r.stderr || r.stdout || '').trim().slice(0, 180) || 'The power daemon refused the change.' };
      },
      async revert(prev) {
        const want = prev && prev !== 'unknown' ? prev : 'balanced';
        const r = await self.runner('powerprofilesctl', ['set', want], { timeout: 30000 });
        return { ok: r.code === 0, message: r.code === 0 ? '' : 'Could not switch the power profile back.' };
      },
    });

    return T;
  }

  categories() {
    return [
      { id: 'stutter', name: '1-second hitches', blurb: 'Kernel-side work that can land as a one-second freeze — writeback, memory compaction, device wake-ups and scans. It cannot fix shader stutter, a game bug or a driver problem; the Smoothness card covers those.' },
      { id: 'cpu', name: 'Processor', blurb: 'Keep the CPU at full speed instead of napping between frames.' },
      { id: 'gpu', name: 'Graphics', blurb: 'Full clocks for the card and its link to the processor.' },
      { id: 'memory', name: 'Memory', blurb: 'Virtual memory that suits games, and especially Proton.' },
      { id: 'storage', name: 'Storage', blurb: 'No scheduler overhead on fast drives.' },
      { id: 'network', name: 'Network', blurb: 'Lower ping and fewer lag spikes in online games.' },
      { id: 'power', name: 'Power', blurb: 'Tell the firmware and the power daemon this PC is gaming.' },
      { id: 'kernel', name: 'Kernel', blurb: 'Small kernel overheads that add up to steadier frame times.' },
    ];
  }

  // ---------------------------------------------------------------- reading and changing

  /** Does this target already hold the wanted value? Used by both reading and applying, so they agree. */
  valueOk(t, current) {
    if (current == null || current === '') return false; // an unreadable value is never "already on"
    if (t.okValues != null) return t.okValues.includes(current);
    if (t.compare === 'gte') return Number(current) >= Number(t.value);
    if (t.compare === 'lte') return Number(current) <= Number(t.value);
    return same(current, t.value);
  }

  /** The real state of one tweak, straight from the kernel (or the tool). */
  async readTweak(tw) {
    if (tw.cmd) {
      const r = await tw.read();
      return { id: tw.id, available: !!r.available, on: !!r.on, value: r.value || '', rows: [] };
    }
    const targets = await tw.targets();
    if (!targets.length) return { id: tw.id, available: false, on: false, value: '', rows: [] };
    const rows = targets.map((t) => {
      const raw = this.readTrim(t.path);
      const current = t.choice ? choiceValue(raw) : raw;
      return { path: t.path, label: t.label || '', value: t.value, current: current == null ? 'unknown' : current, ok: this.valueOk(t, current) };
    });
    return { id: tw.id, available: true, on: rows.every((r) => r.ok), value: rows.map((r) => r.current).join(', '), rows };
  }

  async snapshot() {
    const cat = this.catalog();
    const states = await Promise.all(cat.map((t) => this.readTweak(t)));
    return cat.map((t, i) => ({ ...t, state: states[i] }));
  }

  async apply(ids, { quiet = false } = {}) {
    const cat = this.catalog();
    const picked = cat.filter((t) => ids.includes(t.id));
    if (!picked.length) return { ok: false, message: 'Unknown Linux tweak.' };
    const writes = [];
    const saved = []; // { tw, entries, cmd }
    const skipped = [];
    const pre = [];
    for (const tw of picked) {
      if (tw.cmd) {
        const now = await tw.read();
        if (!now.available || now.on) {
          skipped.push({ id: tw.id, because: now.available ? 'on' : 'unavailable' });
          continue;
        }
        saved.push({ tw, prev: now.value });
        if (tw.pre) pre.push(...tw.pre);
        continue;
      }
      const targets = await tw.targets();
      if (!targets.length) {
        skipped.push({ id: tw.id, because: 'unavailable' });
        continue;
      }
      const previous = this.backup ? this.backup.get(tw.id) : null;
      const known = new Map(((previous && previous.entries) || []).map((e) => [e.path, e.prev]));
      const entries = [];
      let needed = false;
      for (const t of targets) {
        const raw = this.readTrim(t.path);
        const current = t.choice ? choiceValue(raw) : raw;
        if (this.valueOk(t, current)) continue;
        needed = true;
        entries.push({ path: t.path, value: t.value, label: t.label || tw.name, prev: known.has(t.path) ? known.get(t.path) : current });
        writes.push({ path: t.path, value: t.value, optional: !!t.optional });
      }
      if (!needed) {
        skipped.push({ id: tw.id, because: 'on' });
        continue;
      }
      if (tw.pre) pre.push(...tw.pre);
      saved.push({ tw, entries: [...known.entries()].map(([p, prev]) => ({ path: p, prev })).concat(entries) });
    }

    const allSkipped = saved.length === 0;
    // Tool tweaks that need root (NVIDIA persistence) run inside the same script as the kernel values, so
    // a whole batch is still one password prompt.
    const elevatedCmds = saved.filter((s) => s.tw.cmd && s.tw.applyCmd).map((s) => s.tw.applyCmd);
    const unavailable = skipped.filter((s) => s.because === 'unavailable').length;
    const checked = picked.length - unavailable;
    if (!writes.length && !elevatedCmds.length && allSkipped) {
      if (!checked) return { ok: true, checked: 0, applied: 0, already: 0, message: 'These settings are not available on this PC.', skipped };
      return {
        ok: true,
        checked,
        applied: 0,
        already: checked,
        message: `Checked all ${checked} available Linux gaming settings — every value is already exactly right.`,
        skipped,
      };
    }

    // Save the old values before anything is written. If the kernel refuses part of a batch, every value
    // that did change can still be undone exactly; nothing is ever changed without a record.
    for (const s of saved) {
      if (s.tw.cmd) {
        if (this.backup) this.backup.put(s.tw.id, { kind: 'linux-cmd', prev: s.prev, at: Date.now() });
        continue;
      }
      const entries = [];
      for (const e of s.entries) if (!entries.some((x) => x.path === e.path)) entries.push({ path: e.path, prev: e.prev, label: e.label });
      if (this.backup) this.backup.put(s.tw.id, { kind: 'linux', entries, at: Date.now() });
    }

    if (!quiet && saved.length) this.step(saved[0].tw.id, saved[0].tw.name, 'running', 'Asking the system for permission…');
    let scripted = null;
    if (writes.length || elevatedCmds.length) {
      const uniq = new Map(writes.map((w) => [w.path, w]));
      scripted = this.writeScript([...uniq.values()], pre);
      if (elevatedCmds.length) scripted += `\n${elevatedCmds.join('\n')}`;
      const r = await this.privileged(scripted, 'the Linux gaming tweaks');
      const failedPaths = new Set([...(r.failed || []), ...(r.optionalFailed || [])]);
      // A dismissed prompt or a shell-level failure with no per-value FAIL line means nothing can be
      // trusted; a per-value failure still leaves every other value applied and recordable.
      if (!r.ok && !failedPaths.size) return { ...r, skipped };
      if (r.optionalFailed && r.optionalFailed.length) {
        this.step('linux_optional_refused', 'Optional values', 'warn', `${r.optionalFailed.length} optional device value${r.optionalFailed.length === 1 ? ' was' : 's were'} refused — the rest is applied.`);
      }
      this._blockedPaths = failedPaths;
      this._optionalPaths = new Set(r.optionalFailed || []);
      this._scriptFailed = !r.ok;
    }

    // Record every value that really changed, even when another value in the same script was refused.
    // A tool tweak that refused is a failure, never a success.
    const applied = [];
    const failed = [];
    const refusedOptional = this._blockedPaths || new Set();
    const optionalPaths = this._optionalPaths || new Set();
    const scriptFailed = !!this._scriptFailed;
    this._blockedPaths = null;
    this._optionalPaths = null;
    this._scriptFailed = null;
    for (const s of saved) {
      if (s.tw.cmd) {
        if (scriptFailed && s.tw.applyCmd) {
          failed.push(s.tw.name);
          continue;
        }
        let ok = true;
        let message = '';
        if (!s.tw.applyCmd) {
          const r = await s.tw.apply();
          ok = !!r.ok;
          message = r.message || '';
        }
        const now = await s.tw.read().catch(() => ({}));
        if (!ok || !now.on) {
          failed.push(s.tw.name);
          this.step(s.tw.id, s.tw.name, 'warn', message || 'The tool refused the change.');
          continue;
        }
        applied.push(s.tw.name);
        this.recordChange(s.tw, [`${s.tw.name}: ${s.prev || 'off'} → ${now.value || 'on'}`]);
        continue;
      }
      const kept = s.entries.filter((e) => !refusedOptional.has(e.path));
      const lost = s.entries.filter((e) => refusedOptional.has(e.path));
      if (!kept.length) {
        // Every value this tweak tried to change was refused; it is not "applied".
        if (lost.every((e) => optionalPaths.has(e.path))) skipped.push({ id: s.tw.id, because: 'refused' });
        else failed.push(s.tw.name);
        if (this.backup) this.backup.remove(s.tw.id);
        continue;
      }
      if (lost.some((e) => !optionalPaths.has(e.path))) failed.push(s.tw.name);
      if (refusedOptional.size) {
        // Keep Undo to the values that really changed; a refused value is still at its old setting.
        const entries = [];
        for (const e of kept) if (!entries.some((x) => x.path === e.path)) entries.push({ path: e.path, prev: e.prev, label: e.label });
        if (this.backup) this.backup.put(s.tw.id, { kind: 'linux', entries, at: Date.now() });
      }
      const details = kept
        .filter((e) => e.value != null)
        .map((e) => `${e.label || e.path}: ${e.prev == null || e.prev === '' ? 'unknown' : e.prev} → ${e.value}`);
      applied.push(s.tw.name);
      this.recordChange(s.tw, details.length ? details : [`${s.tw.name} is on.`]);
    }

    this._checks.at = 0;
    if (failed.length || scriptFailed) {
      const names = [...new Set(failed)];
      return {
        ok: false,
        partial: true,
        failed: names,
        script: scripted,
        skipped,
        checked,
        applied: applied.length,
        message: `${names.length ? names.join(', ') : 'Some values'} could not be written. ${applied.length ? `${applied.length} setting${applied.length === 1 ? ' was' : 's were'} applied and can be undone from the Linux page.` : 'Nothing was changed.'}`,
      };
    }
    const done = applied;
    const refused = skipped.filter((s) => s.because === 'refused').length;
    const already = Math.max(0, checked - done.length - refused);
    const shown = done.length > 3 ? `${done.slice(0, 3).join(', ')} and ${done.length - 3} more` : done.join(', ');
    const optionalNote = refusedOptional.size ? ` ${refusedOptional.size} optional device value${refusedOptional.size === 1 ? ' was' : 's were'} refused; the rest are in place.` : '';
    const message = done.length
      ? `${done.length} Linux tweak${done.length === 1 ? '' : 's'} applied, ${already} already correct (${checked} checked). ${shown}.${optionalNote}`
      : refusedOptional.size
        ? `Checked all ${checked} available Linux gaming settings — ${refusedOptional.size} optional device value${refusedOptional.size === 1 ? ' was' : 's were'} refused; every other value is in place.`
        : `Checked all ${checked} available Linux gaming settings — every value is already exactly right.`;
    return { ok: true, message, script: scripted, skipped, checked, applied: done.length, already };
  }

  async revert(ids) {
    const cat = this.catalog();
    const picked = cat.filter((t) => ids.includes(t.id));
    const writes = [];
    const cmds = [];
    for (const tw of picked) {
      const b = this.backup ? this.backup.get(tw.id) : null;
      if (!b) continue;
      if (b.kind === 'linux-cmd' || tw.cmd) {
        cmds.push({ tw, prev: b.prev });
        continue;
      }
      for (const e of b.entries || []) if (e.prev != null && e.prev !== '') writes.push({ path: e.path, value: e.prev });
    }
    if (!writes.length && !cmds.length) return { ok: true, message: 'Nothing to undo.' };
    this._checks.at = 0;
    // Undo the kernel values and root-level tool changes in the same single prompt.
    const elevated = cmds.filter((c) => c.tw.revertCmd).map((c) => c.tw.revertCmd);
    if (writes.length || elevated.length) {
      let script = this.writeScript(writes);
      if (elevated.length) script += `\n${elevated.join('\n')}`;
      const r = await this.privileged(script, 'undoing the Linux gaming tweaks');
      if (!r.ok) return r;
    }
    for (const c of cmds) {
      if (c.tw.revertCmd) continue; // already undone inside the one script above
      const r = await c.tw.revert(c.prev);
      if (!r.ok) return r;
    }
    for (const tw of picked) {
      if (this.backup) this.backup.remove(tw.id);
      if (this.changes) this.changes.remove(tw.id);
      this.step(`undo_${tw.id}`, `Undo: ${tw.name}`, 'done', 'Put back how it was.');
    }
    return { ok: true, message: `Put ${picked.length} Linux tweak${picked.length === 1 ? '' : 's'} back how they were.` };
  }

  recordChange(tw, details) {
    if (this.changes) {
      this.changes.put(tw.id, {
        name: tw.name,
        summary: details && details.length ? details[0] : `${tw.name} is on.`,
        details: details || [],
        at: Date.now(),
        preset: (this.settings && this.settings.get().preset) || 'performance',
        undoable: true,
        reboot: false,
        linux: true,
      });
    }
    this.step(tw.id, tw.name, 'done', (details && details[0]) || 'On.');
  }

  /** Everything on the Linux page. */
  async state() {
    const tweaks = await this.snapshot();
    const active = tweaks.filter((t) => t.state.on).length;
    const available = tweaks.filter((t) => t.state.available).length;
    return {
      platform: 'linux',
      rig: this.lastRig,
      tweaks: tweaks.map((t) => ({
        id: t.id,
        cat: t.cat,
        name: t.name,
        desc: t.desc,
        what: t.what,
        risk: t.risk,
        riskNote: t.riskNote,
        available: t.state.available,
        on: t.state.on,
        value: t.state.value,
        rows: t.state.rows,
        byFrameForge: !!(this.backup && this.backup.get(t.id)),
      })),
      categories: this.categories(),
      active,
      available,
      auto: !!(this.settings && this.settings.get().autoMode),
      rights: await this.method(),
      session: this.session(),
      checks: this._checks.data && Date.now() - this._checks.at < 15000 ? this._checks.data : await this.checks(tweaks),
      tools: await this.tools(),
    };
  }

  // ---------------------------------------------------------------- checks (Linux Fix mode)

  async checks(preloaded = null) {
    const tweaks = preloaded || (await this.snapshot());
    const get = (id) => tweaks.find((t) => t.id === id);
    const out = [];
    const add = (c) => out.push(c);
    const fixable = (id, title, body, details) => {
      const t = get(id);
      if (!t || !t.state.available || t.state.on) return;
      add({ id: `check_${id}`, title, body, details: details || t.what, fix: { kind: 'tweak', ids: [id] }, action: 'Fix it' });
    };

    fixable('cpu_governor', 'Your CPU is not running at full speed', 'The governor lets cores slow down between frames. Fixing it keeps every core ready while you play.', ['scaling_governor is not performance']);
    fixable('cpu_epp', 'The CPU’s energy hint is not set to performance', 'The processor may drift down in clocks in the middle of a match.', ['energy_performance_preference is not performance']);
    fixable('vm_max_map_count', 'Proton games can run out of memory maps', 'max_map_count is below what many Windows games need through Proton. Raising it is safe and fixes games that crash on launch.', ['vm.max_map_count is below 262144']);
    fixable('vm_swappiness', 'Linux swaps too eagerly for gaming', 'Memory is being moved to swap early, which causes freezes when a game needs it back.', ['vm.swappiness is above 10']);
    fixable('thp_madvise', 'Huge pages can cause sudden stutters', 'Transparent Huge Pages are set to “always”, which lets the kernel compact memory in the middle of a frame.', ['transparent_hugepage/enabled is always']);
    fixable('amd_dpm', 'Your AMD graphics card is allowed to downclock', 'The card’s performance level is “auto”. “high” keeps it awake for steadier frames.', ['power_dpm_force_performance_level is not high']);
    fixable('pcie_aspm', 'The PCIe link is allowed to sleep', 'Power saving on the graphics card link adds wake-up latency to frames.', ['PCIe ASPM is not performance']);
    fixable('thp_defrag', 'Huge-page defrag can freeze a frame', 'The kernel may compact memory synchronously when a huge page is requested. “defer” keeps the huge pages without the mid-frame stall.', ['transparent_hugepage/defrag is not defer or never']);
    fixable('vm_writeback', 'Writeback is still aggressive', 'Dirty pages are being flushed to disk frequently. Spreading that work out removes a common periodic pause.', ['vm.dirty_writeback_centisecs is below 1500']);
    fixable('storage_latency', 'The storage queue still carries debug overhead', 'Block-device statistics, entropy flags and request merging add latency to game asset reads on an SSD.', ['block queue still has iostats/add_random/merges on']);

    const tools = await this.tools();
    const gameMode = tools.find((t) => t.id === 'gamemoderun');
    if (gameMode && !gameMode.installed) {
      add({
        id: 'check_gamemode',
        title: 'GameMode is not installed',
        body: 'Feral’s GameMode raises a game’s priority and switches the CPU governor while it runs. FrameForge’s own Game Booster works without it, but GameMode adds a second layer for Steam games.',
        details: [gameMode.install],
        copy: gameMode.install,
        action: 'Copy install command',
      });
    }
    const hud = tools.find((t) => t.id === 'mangohud');
    if (hud && !hud.installed) {
      add({
        id: 'check_mangohud',
        title: 'MangoHud is not installed',
        body: 'MangoHud shows live FPS, frame times and temperatures inside your game — the Linux answer to FrameForge’s overlay.',
        details: [hud.install],
        copy: hud.install,
        action: 'Copy install command',
      });
    }
    if (this.exists('/sys/module/nvidia_drm/parameters/modeset') && trim(this.read('/sys/module/nvidia_drm/parameters/modeset')) === 'N') {
      add({
        id: 'check_nvidia_modeset',
        title: 'NVIDIA modeset is off',
        body: 'nvidia-drm modeset is disabled, which costs Wayland support, VRR and smooth fullscreen switching. Add nvidia-drm.modeset=1 to your kernel parameters and reboot.',
        details: ['Kernel parameter: nvidia-drm.modeset=1'],
        copy: 'nvidia-drm.modeset=1',
        action: 'Copy kernel parameter',
      });
    }
    if (!out.length) {
      add({ id: 'check_all_good', title: 'Nothing to fix', body: 'Every Linux gaming setting FrameForge can check is where it should be.', details: [], done: true });
    }
    this._checks = { at: Date.now(), data: out };
    return out;
  }

  async runCheck(id) {
    const checks = await this.checks();
    const c = checks.find((x) => x.id === id);
    if (!c) return { ok: false, message: 'Unknown check.' };
    if (!c.fix) return { ok: false, message: 'This one needs a command you run yourself — use Copy.' };
    if (c.fix.kind === 'tweak') {
      const r = await this.apply(c.fix.ids);
      this._checks.at = 0;
      return r;
    }
    return { ok: false, message: 'Nothing to do.' };
  }

  // ---------------------------------------------------------------- the desktop and this machine

  session() {
    const env = this.env || {};
    const xdg = String(env.XDG_SESSION_TYPE || '').toLowerCase();
    const desktop = String(env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION || '').trim();
    const wayland = xdg === 'wayland' || (!!env.WAYLAND_DISPLAY && !env.DISPLAY) || /wayland/i.test(desktop);
    const kernel = trim(this.read('/proc/sys/kernel/osrelease')) || os.release();
    let distro = '';
    try {
      const text = fs.readFileSync('/etc/os-release', 'utf8');
      distro = (text.match(/^PRETTY_NAME="?([^"\n]+)"?/m) || [])[1] || '';
    } catch {}
    return { desktop: desktop || (wayland ? 'Wayland' : 'X11'), wayland, kernel, distro, session: xdg || 'unknown' };
  }

  async command(bin) {
    const r = await this.runner('sh', ['-c', `command -v ${bin}`], { timeout: 4000 });
    return { ok: r.code === 0 && String(r.stdout).trim().length > 0, path: String(r.stdout).trim().split('\n')[0] };
  }

  /** The gaming tools that make Linux feel like a console. Installed state, and the right command per distro. */
  async tools() {
    if (this._tools.data && Date.now() - this._tools.at < 60000) return this._tools.data;
    let osId = '';
    try {
      osId = (fs.readFileSync('/etc/os-release', 'utf8').match(/^ID="?([^"\n]+)"?/m) || [])[1] || '';
    } catch {}
    const id = `${this.session().distro || ''} ${osId} ${String((this.env || {}).ID || '')}`.toLowerCase();
    const has = async (b) => (await this.command(b)).ok;
    const pkg = /debian|ubuntu|mint|pop|elementary/.test(id)
      ? { install: (p) => `sudo apt install ${p}`, steam: 'sudo apt install steam' }
      : /fedora|rhel|centos/.test(id)
        ? { install: (p) => `sudo dnf install ${p}`, steam: 'sudo dnf install steam' }
        : /arch|manjaro|endeavour/.test(id)
          ? { install: (p) => `sudo pacman -S ${p}`, steam: 'sudo pacman -S steam' }
          : /suse|opensuse/.test(id)
            ? { install: (p) => `sudo zypper install ${p}`, steam: 'sudo zypper install steam' }
            : { install: (p) => `install ${p} with your distribution’s package manager`, steam: 'install Steam with your distribution’s package manager' };
    const list = [
      { id: 'gamemoderun', name: 'GameMode', what: 'Raises a game’s priority and switches the CPU governor while it runs.', bin: 'gamemoderun', install: pkg.install('gamemode') },
      { id: 'mangohud', name: 'MangoHud', what: 'Live FPS, frame times and temperatures inside any game.', bin: 'mangohud', install: pkg.install('mangohud') },
      { id: 'gamescope', name: 'gamescope', what: 'Valve’s micro-compositor: resolution scaling, HDR and a stable fullscreen window.', bin: 'gamescope', install: pkg.install('gamescope') },
      { id: 'steam', name: 'Steam', what: 'Runs Windows games through Proton.', bin: 'steam', install: pkg.steam },
      { id: 'lutris', name: 'Lutris', what: 'One launcher for GOG, Epic, Battle.net and emulators.', bin: 'lutris', install: pkg.install('lutris') },
      { id: 'heroic', name: 'Heroic', what: 'Epic, GOG and Amazon games with one-click Proton setup.', bin: 'heroic', install: pkg.install('heroic-games-launcher') },
      { id: 'goverlay', name: 'GOverlay', what: 'A graphical editor for MangoHud settings and launch options.', bin: 'goverlay', install: pkg.install('goverlay') },
    ];
    for (const t of list) t.installed = await has(t.bin);
    this._tools = { at: Date.now(), data: list };
    return list;
  }

  /** Everything the page needs about this PC, from the kernel's own files. */
  async detect(manual = null) {
    const cpu = this.cpuInfo();
    const gpus = await this.gpus();
    const ramGB = Math.max(0, Math.round(this.memTotalBytes() / GB));
    const display = await this.display();
    const session = this.session();
    const laptop = this.list('/sys/class/power_supply').some((n) => (this.readTrim(`/sys/class/power_supply/${n}/type`) || '') === 'Battery');
    const rig = {
      cpu,
      gpu: gpus[0] || { name: 'No graphics card found', vendor: 'other', vramGB: null, driver: null, vendorName: 'Unknown' },
      otherGpus: gpus.slice(1),
      ramGB,
      ram: { type: null, speedMTs: null, sticks: 0 },
      display,
      os: session.distro || 'Linux',
      board: { manufacturer: null, model: null },
      laptop,
      vendorApp: null,
      source: manual && (manual.cpu || manual.gpu) ? 'manual' : 'auto',
      linux: { ...session, kernel: session.kernel },
    };
    if (manual && manual.cpu) rig.cpu = { ...rig.cpu, name: String(manual.cpu).trim() || rig.cpu.name, vendor: vendorOf(manual.cpu) };
    if (manual && manual.gpu) {
      rig.gpu = { ...rig.gpu, name: String(manual.gpu).trim() || rig.gpu.name, vendor: manual.gpuVendor || vendorOf(manual.gpu) };
      rig.source = 'manual';
    }
    rig.gpu.vendorName = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' }[rig.gpu.vendor] || 'Unknown';
    this.lastRig = rig;
    return rig;
  }

  memTotalBytes() {
    const kb = Number((this.read('/proc/meminfo') || '').match(/^MemTotal:\s+(\d+)\s+kB/m)?.[1]);
    return Number.isFinite(kb) && kb > 0 ? kb * 1024 : os.totalmem();
  }

  cpuInfo() {
    const text = this.read('/proc/cpuinfo') || '';
    const lines = text.split('\n');
    const field = (want) => {
      for (const line of lines) {
        const at = line.indexOf(':');
        if (at > 0 && line.slice(0, at).trim().toLowerCase() === want.toLowerCase()) return line.slice(at + 1).trim();
      }
      return '';
    };
    let name = field('model name') || field('Hardware') || field('Processor');
    name = name
      .replace(/\((?:R|TM|C)\)/gi, ' ')
      .replace(/[®™©]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s+\d+-Core Processor$/i, '')
      .replace(/\s+\d+-Core$/i, '')
      .replace(/\s+CPU\s*@\s*[\d.]+GHz$/i, '')
      .trim();
    const threads = lines.filter((l) => /^processor\s*:/i.test(l)).length || (os.cpus() || []).length;
    const ids = new Set();
    for (const l of lines) if (/^core id\s*:/i.test(l)) ids.add(l.split(':')[1].trim());
    const sockets = new Set();
    for (const l of lines) if (/^physical id\s*:/i.test(l)) sockets.add(l.split(':')[1].trim());
    const cores = ids.size ? ids.size * Math.max(1, sockets.size) : Number(field('cpu cores')) || threads || null;
    const mhz = Number(field('cpu MHz'));
    return {
      name: name || 'Unknown CPU',
      vendor: vendorOf(name),
      cores: cores || null,
      threads: threads || null,
      baseGHz: mhz > 0 ? round1(mhz / 1000) : null,
    };
  }

  async gpus() {
    const found = [];
    for (const name of this.list(`${this.sysRoot}/class/drm`)) {
      if (!/^card\d+$/.test(name)) continue;
      const dev = `${this.sysRoot}/class/drm/${name}/device`;
      const vendorId = (this.readTrim(`${dev}/vendor`) || '').toLowerCase();
      const vendor = vendorId === '0x10de' ? 'nvidia' : vendorId === '0x1002' ? 'amd' : vendorId === '0x8086' ? 'intel' : 'other';
      const vramBytes = this.readInt(`${dev}/mem_info_vram_total`) || 0;
      let gpuName = '';
      // lspci knows the marketing name; it is the only source that does without a driver query.
      const lspci = await this.runner('lspci', ['-mm', '-nn'], { timeout: 4000 });
      if (lspci.code === 0) {
        const hex = vendorId.replace('0x', '');
        const line = String(lspci.stdout)
          .split('\n')
          .find((l) => /VGA compatible controller|3D controller|Display controller/i.test(l) && (l.toLowerCase().includes(`[${hex}]`) || l.toLowerCase().includes(`[${hex}:`)));
        if (line) {
          // lspci -mm quotes: class, vendor, device, sub-vendor, sub-device. The first one is the class
          // (“VGA compatible controller”), not the card, so build the name from vendor + device.
          const q = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
          gpuName = [q[1], q[2]].filter(Boolean).join(' ').trim() || q[2] || '';
        }
      }
      if (!gpuName) {
        const drmName = this.readTrim(`${dev}/product_name`);
        gpuName = drmName || (vendor === 'amd' ? 'AMD graphics' : vendor === 'nvidia' ? 'NVIDIA graphics' : vendor === 'intel' ? 'Intel graphics' : `Graphics ${name}`);
      }
      let driverVersion = this.readTrim(`${dev}/driver/module/version`);
      if (vendor === 'nvidia') {
        const smi = await this.runner('nvidia-smi', ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader,nounits'], { timeout: 5000 });
        if (smi.code === 0 && String(smi.stdout).trim()) {
          const [n, d, mem] = String(smi.stdout).trim().split('\n')[0].split(',').map((s) => s.trim());
          if (n) gpuName = n;
          driverVersion = d || driverVersion;
          if (Number(mem) > 0) found.push({ name: tidyGpu(gpuName), vendor, vramGB: Math.round(Number(mem) / 1024), driver: driverVersion || null, integrated: false });
        }
      }
      if (found.some((g) => g.vendor === vendor && g.name === tidyGpu(gpuName))) continue;
      found.push({
        name: tidyGpu(gpuName),
        vendor,
        vramGB: vramBytes ? Math.round(vramBytes / GB) : null,
        driver: driverVersion || null,
        integrated: isIntegrated(gpuName),
      });
    }
    const score = (g) => (!g.integrated ? 1e6 : 0) + (g.vendor === 'nvidia' || g.vendor === 'amd' ? 1e4 : 0) + (g.vramGB || 0);
    return found.sort((a, b) => score(b) - score(a));
  }

  async display() {
    let out = { resolution: null, refreshHz: null };
    const xrandr = await this.runner('xrandr', ['--query'], { timeout: 4000, env: this.env });
    if (xrandr.code === 0) {
      const lines = String(xrandr.stdout).split('\n');
      const at = lines.findIndex((l) => /\bconnected\b/.test(l) && /\d+x\d+/.test(l));
      const head = at >= 0 ? lines[at] : '';
      // The current mode is the line after the output that carries the "*" marker.
      const current = at >= 0 ? lines.slice(at + 1).find((l) => /\d+x\d+\s+[\d.]+\*/.test(l)) : null;
      const mode = current && current.match(/(\d+)x(\d+)\s+([\d.]+)\*/);
      if (mode) out = { resolution: `${mode[1]} × ${mode[2]}`, refreshHz: Math.round(Number(mode[3])) || null };
      else {
        const m = head.match(/(\d+)x(\d+)/);
        if (m) out = { resolution: `${m[1]} × ${m[2]}`, refreshHz: null };
      }
    }
    if (!out.resolution) {
      const wlr = await this.runner('wlr-randr', [], { timeout: 4000, env: this.env });
      if (wlr.code === 0) {
        const text = String(wlr.stdout);
        const mode = text.match(/(\d+)x(\d+)\s+px,\s+([\d.]+)\s+Hz\s+\(current\)/);
        if (mode) out = { resolution: `${mode[1]} × ${mode[2]}`, refreshHz: Math.round(Number(mode[3])) || null };
      }
    }
    if (!out.resolution) {
      // Last resort: the monitor's preferred mode from the kernel, which has no refresh rate.
      for (const name of this.list(`${this.sysRoot}/class/drm`)) {
        const modes = this.read(`${this.sysRoot}/class/drm/${name}/modes`);
        const m = modes && modes.trim().split('\n')[0].match(/^(\d+)x(\d+)$/);
        if (m) {
          out = { resolution: `${m[1]} × ${m[2]}`, refreshHz: null };
          break;
        }
      }
    }
    return out;
  }
}

/** Keep gaming tools and sensors out of each other's way when the file has a marketing suffix. */
const tidyGpu = (name) =>
  String(name || '')
    .replace(/\((?:R|TM|C)\)/gi, ' ')
    .replace(/[®™©]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function vendorOf(text = '') {
  const t = String(text).toLowerCase();
  if (t.includes('nvidia') || t.includes('geforce') || t.includes('rtx') || t.includes('gtx') || t.includes('quadro')) return 'nvidia';
  if (t.includes('amd') || t.includes('radeon') || t.includes('advanced micro')) return 'amd';
  if (t.includes('intel') || t.includes('arc')) return 'intel';
  return 'other';
}

const isIntegrated = (name) =>
  /intel.*(hd|uhd|iris|graphics)|radeon.*(graphics|vega)|\bvega\s*\d|radeon.*\b\d{3}\s*m\b|apple\s*m\d|adreno|mali/i.test(String(name || ''));

// ---------------------------------------------------------------- live sensors (no helper programs)

/**
 * CPU and GPU readings straight from /sys and /proc. hwmon paths are discovered once and cached; NVIDIA
 * readings come from nvidia-smi in the background (at most once every two seconds) and are served from
 * cache, so drawing the UI never waits for a process.
 */
class LinuxSensors {
  constructor({ sysRoot = '/sys', procRoot = '/proc', runner = run, nvidia = null } = {}) {
    this.sysRoot = sysRoot;
    this.procRoot = procRoot;
    this.runner = runner;
    this.nvidia = nvidia; // false on an AMD/Intel-only PC: no reason to spawn nvidia-smi every two seconds
    this.hw = null; // [{ name, dir }]
    this.hwAt = 0;
    this.cpu = { at: 0, idle: 0, total: 0, pct: null };
    this.nv = { at: 0, data: null, busy: false };
    this.gpuDir = null;
    this.timer = null;
    this.last = {};
  }

  start() {
    if (this.timer || this.nvidia === false) return;
    this.pollNvidia();
    this.timer = setInterval(() => this.pollNvidia(), 2000);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  read(p) {
    try {
      // hwmon/drm paths come back from readdir already rooted in sysRoot; joining them again produced
      // “/sys/sys/...”, which is why AMD power, fan and clock used to be null.
      const prefix = this.sysRoot.endsWith('/') ? this.sysRoot : `${this.sysRoot}/`;
      return fs.readFileSync(p.startsWith(prefix) ? p : path.join(this.sysRoot, p), 'utf8').trim();
    } catch {
      return null;
    }
  }

  num(p) {
    const n = Number(this.read(p));
    return Number.isFinite(n) ? n : null;
  }

  hwmons() {
    if (this.hw && Date.now() - this.hwAt < 10000) return this.hw;
    const list = [];
    let names = [];
    try {
      names = fs.readdirSync(path.join(this.sysRoot, 'class/hwmon'));
    } catch {}
    for (const name of names) {
      if (!/^hwmon\d+$/.test(name)) continue;
      const dir = path.join(this.sysRoot, 'class/hwmon', name);
      let label = '';
      try {
        label = fs.readFileSync(path.join(dir, 'name'), 'utf8').trim();
      } catch {}
      list.push({ name: label, dir });
    }
    this.hw = list;
    this.hwAt = Date.now();
    return list;
  }

  /** The first hwmon directory of a device, e.g. the amdgpu card. */
  firstHwmon(dev) {
    try {
      const name = fs.readdirSync(path.join(dev, 'hwmon')).find((n) => n.startsWith('hwmon'));
      return name ? path.join(dev, 'hwmon', name) : null;
    } catch {
      return null;
    }
  }

  /** Read every temp*_input of a hwmon, with its optional label. */
  temps(dir) {
    const out = [];
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return out;
    }
    for (const f of names) {
      if (!/^temp\d+_input$/.test(f)) continue;
      let v = null;
      try {
        v = Number(fs.readFileSync(path.join(dir, f), 'utf8').trim());
      } catch {}
      if (!Number.isFinite(v) || v <= 0) continue;
      let label = '';
      try {
        label = fs.readFileSync(path.join(dir, f.replace('_input', '_label')), 'utf8').trim();
      } catch {}
      out.push({ label, c: Math.round(v / 1000) });
    }
    return out;
  }

  cpuLoad() {
    let text = '';
    try {
      text = fs.readFileSync(path.join(this.procRoot, 'stat'), 'utf8');
    } catch {
      return null;
    }
    const line = text.split('\n').find((l) => l.startsWith('cpu '));
    if (!line) return null;
    const parts = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = (parts[3] || 0) + (parts[4] || 0);
    const total = parts.reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
    const prev = this.cpu;
    this.cpu = { at: Date.now(), idle, total, pct: prev.pct };
    if (!prev.total || total <= prev.total) {
      // First reading: the average since boot is the only honest number available yet.
      if (!prev.total && total > 0) this.cpu.pct = Math.round(Math.max(0, Math.min(100, (1 - idle / total) * 100)));
      return this.cpu.pct;
    }
    const dt = total - prev.total;
    const di = idle - prev.idle;
    const pct = dt > 0 ? Math.round(Math.max(0, Math.min(100, (1 - di / dt) * 100))) : prev.pct;
    this.cpu.pct = pct;
    return pct;
  }

  async pollNvidia() {
    if (this.nv.busy) return;
    this.nv.busy = true;
    try {
      const r = await this.runner('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw,fan.speed', '--format=csv,noheader,nounits'], { timeout: 4000 });
      if (r.code === 0 && String(r.stdout).trim()) {
        const [t, u, used, total, power, fan] = String(r.stdout).trim().split('\n')[0].split(',').map((s) => Number(String(s).trim()));
        this.nv = {
          at: Date.now(),
          busy: false,
          data: {
            gpuTemp: Number.isFinite(t) && t > 0 ? Math.round(t) : null,
            gpuLoad: Number.isFinite(u) ? Math.round(u) : null,
            vramUsed: Number.isFinite(used) ? used : null,
            vramTotal: Number.isFinite(total) ? total : null,
            gpuPower: Number.isFinite(power) && power > 0 ? Math.round(power) : null,
            gpuFan: Number.isFinite(fan) && fan > 0 ? Math.round(fan) : null,
          },
        };
      }
    } catch {
    } finally {
      this.nv.busy = false;
    }
  }

  amdDir() {
    if (this.gpuDir !== null) return this.gpuDir;
    let names = [];
    try {
      names = fs.readdirSync(path.join(this.sysRoot, 'class/drm'));
    } catch {}
    for (const name of names) {
      if (!/^card\d+$/.test(name)) continue;
      const dev = path.join(this.sysRoot, 'class/drm', name, 'device');
      try {
        if (fs.readFileSync(path.join(dev, 'vendor'), 'utf8').trim().toLowerCase() === '0x1002') {
          this.gpuDir = dev;
          return dev;
        }
      } catch {}
    }
    this.gpuDir = '';
    return '';
  }

  /** The same shape src/sensors.js returns, so the rest of the app does not care about the platform. */
  readAll() {
    const hw = this.hwmons();
    const cpuNames = /^(coretemp|k10temp|zenpower|cpu_thermal|soc_thermal|cpu)$/i;
    const cpuHw = hw.find((h) => cpuNames.test(h.name));
    const cpuTemps = cpuHw ? this.temps(cpuHw.dir) : [];
    const pickCpu = () => {
      const preferred = cpuTemps.find((t) => /package|tctl|tdie|cpu/i.test(t.label)) || cpuTemps.sort((a, b) => b.c - a.c)[0];
      return preferred ? preferred.c : null;
    };

    const amd = this.amdDir();
    let gpuTemp = null;
    let gpuLoad = null;
    let vramUsed = null;
    let vramTotal = null;
    let gpuPower = null;
    let gpuFan = null;
    let gpuClock = null;
    if (amd) {
      const hw = this.firstHwmon(amd);
      const t = hw ? this.temps(hw) : [];
      gpuTemp = t.length ? Math.max(...t.map((x) => x.c)) : null;
      const cardPath = `class/drm/${path.basename(path.dirname(amd))}/device`;
      const busy = this.num(`${cardPath}/gpu_busy_percent`);
      gpuLoad = busy != null ? Math.round(busy) : null;
      const used = this.num(`${cardPath}/mem_info_vram_used`);
      const total = this.num(`${cardPath}/mem_info_vram_total`);
      vramUsed = used != null ? Math.round(used / 1024 / 1024) : null;
      vramTotal = total != null ? Math.round(total / 1024 / 1024) : null;
      if (hw) {
        const p = Number(this.read(path.join(hw, 'power1_average')) ?? this.read(path.join(hw, 'power1_input')));
        gpuPower = Number.isFinite(p) && p > 0 ? Math.round(p / 1e6) : null;
        const fan = Number(this.read(path.join(hw, 'fan1_input')));
        gpuFan = Number.isFinite(fan) && fan > 0 ? Math.round(fan) : null;
      }
      const sclk = this.read(path.join(amd, 'pp_dpm_sclk'));
      const cur = sclk && sclk.split('\n').find((l) => l.includes('*'));
      gpuClock = cur ? Number((cur.match(/(\d+)\s*Mhz/i) || [])[1]) || null : null;
    } else if (this.nv.data && Date.now() - this.nv.at < 6000) {
      ({ gpuTemp, gpuLoad, vramUsed, vramTotal, gpuPower, gpuFan } = this.nv.data);
    }

    const cpuTemp = pickCpu();
    const sources = {
      cpuTemp: cpuTemp != null ? `hwmon ${cpuHw.name}` : null,
      gpuTemp: gpuTemp != null ? (amd ? 'amdgpu hwmon' : 'NVIDIA driver') : null,
      cpuLoad: 'procfs',
      gpuLoad: gpuLoad != null ? (amd ? 'amdgpu' : 'NVIDIA driver') : null,
    };
    this.last = {
      cpuTemp,
      gpuTemp,
      cpuLoad: this.cpuLoad(),
      gpuLoad,
      gpuPower,
      gpuFan,
      gpuClock,
      gpuMemClock: null,
      vramUsed,
      vramTotal,
      cpuPower: null,
      sources,
    };
    return this.last;
  }
}

// ---------------------------------------------------------------- the Linux Game Booster

/** Apps that draw frames all day and are never the game. */
const NOT_GAMES = new Set([
  'steam', 'steamwebhelper', 'steampipe', 'steamerrorreporter', 'discord', 'chromium', 'chrome', 'google-chrome', 'firefox', 'brave',
  'opera', 'vivaldi', 'electron', 'code', 'code-oss', 'obs', 'obs-studio', 'spotify', 'vlc', 'mpv', 'gwenview', 'nautilus',
  'dolphin', 'thunar', 'plasmashell', 'gnome-shell', 'kwin_wayland', 'kwin_x11', 'mutter', 'xorg', 'xwayland', 'frameforge',
  'konsole', 'gnome-terminal', 'kitty', 'alacritty', 'wezterm', 'bash', 'zsh', 'fish', 'systemd', 'pipewire', 'wireplumber',
  'pulseaudio', 'xdg-desktop-portal', 'xdg-desktop-portal-gtk', 'xdg-desktop-portal-kde', 'gamemoded', 'mangohud', 'goverlay',
  'lutris', 'heroic', 'bottles', 'steamtricks', 'proton', 'wineserver', 'wine-preloader', 'wine64-preloader', 'explorer.exe',
  'pressure-vessel', 'pv-bwrap', 'reaper', 'steam-launch-wrapper', 'gamescope', 'gamescope-wl', 'xdg-dbus-proxy', 'bwrap', 'srt-bwrap',
]);

/**
 * Background apps that may be pushed to the very back of the queue during a game. Voice chat, streaming,
 * music and anti-cheat software are deliberately absent: slowing those is what makes audio crackle.
 */
const BACKGROUND = [
  'chrome', 'chromium', 'google-chrome', 'firefox', 'brave', 'opera', 'vivaldi', 'steamwebhelper', 'steam', 'lutris', 'heroic', 'bottles',
  'dropbox', 'onedrive', 'nextcloud', 'syncthing', 'insync', 'rclone', 'thunderbird', 'evolution',
  'code', 'code-oss', 'codium', 'gnome-software', 'plasma-discover', 'packagekitd', 'snapd',
  'ubuntu-advantage', 'tracker-miner-fs', 'tracker-extract', 'baloo_file', 'baloo_file_extractor', 'akonadi_control', 'update-notifier',
  'flatpak', 'kded5', 'kded6',
];

const SCHED = { OTHER: 0, FIFO: 1, RR: 2, BATCH: 3, IDLE: 5 };

/** Read one /proc/<pid> directory: name, scheduler state, owner, and the environment signals games carry. */
function readProc(pid, procRoot = '/proc') {
  const dir = path.join(procRoot, String(pid));
  const read = (f) => {
    try {
      return fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      return null;
    }
  };
  const comm = (read('comm') || '').trim();
  if (!comm) return null;
  const bare = comm.toLowerCase().replace(/\.exe$/, '');
  const stat = read('stat') || '';
  const close = stat.lastIndexOf(')');
  if (close < 0) return null;
  const rest = stat.slice(close + 1).trim().split(/\s+/);
  const nice = Number(rest[16]);
  const policy = Number(rest[38]);
  const uid = Number(((read('status') || '').match(/^Uid:\s+(\d+)/m) || [])[1]);
  // Reading another process's environment is only needed to spot a game, and only processes of ours are
  // readable at all. Skipping it for every known desktop app keeps the per-second scan cheap.
  const environ = NOT_GAMES.has(bare) || NOT_GAMES.has(comm.toLowerCase()) ? '' : read('environ') || '';
  const cmdline = (read('cmdline') || '').split('\0').filter(Boolean).join(' ');
  const steamApp = (environ.match(/(?:^|\0)(?:SteamAppId|SteamGameId|GAMEID|UMU_ID)=([^\0]+)/) || [])[1] || null;
  return { pid: Number(pid), comm, nice: Number.isFinite(nice) ? nice : 0, policy: Number.isFinite(policy) ? policy : 0, uid, steamApp, cmdline };
}

/**
 * The Linux Game Booster. It cannot raise the game's priority without root, so it does the thing that works
 * unprivileged: it sends the background (browsers, launchers, sync and indexers) to SCHED_IDLE with nice 19
 * and the idle I/O class, so the game keeps the CPU. Everything is restored when the game exits.
 */
class LinuxBoost {
  constructor({ procRoot = '/proc', runner = run, uid = typeof process.getuid === 'function' ? process.getuid() : null, extraGames = [] } = {}) {
    this.procRoot = procRoot;
    this.runner = runner;
    this.uid = uid;
    this.setExtraGames(extraGames);
    this.touched = new Map(); // pid -> { comm, nice, policy, setNice, setPolicy }
    this.game = null;
    this.gamePid = null;
    this.since = 0;
    this.active = false;
    this.slowed = 0;
    this.lastPass = 0;
    this.working = false;
  }

  status() {
    return { active: this.active, game: this.game, slowed: this.slowed, since: this.since, pid: this.gamePid };
  }

  /** Settings changed: new game names apply to the next scan, not the next restart. */
  setExtraGames(list) {
    this.extraGames = (Array.isArray(list) ? list : [])
      .map((n) => String(n).trim().toLowerCase().replace(/\.exe$/, ''))
      .filter(Boolean)
      .slice(0, 40);
  }

  procs() {
    let names = [];
    try {
      names = fs.readdirSync(this.procRoot);
    } catch {
      return [];
    }
    const out = [];
    for (const n of names) {
      if (!/^\d+$/.test(n)) continue;
      const p = readProc(n, this.procRoot);
      if (!p) continue;
      if (this.uid != null && p.uid !== this.uid) continue;
      out.push(p);
    }
    return out;
  }

  /** Which process is the game: Steam/Lutris/Heroic/umu give it an app id, and a game is not a helper. */
  detect(list = this.procs()) {
    const name = (p) => p.comm.toLowerCase().replace(/\.exe$/, '');
    const candidates = list.filter((p) => {
      if (NOT_GAMES.has(p.comm.toLowerCase()) || NOT_GAMES.has(name(p))) return false;
      return !!p.steamApp || this.extraGames.includes(name(p));
    });
    const score = (p) => {
      let s = 0;
      if (/\.exe/i.test(p.cmdline) || /\.exe$/i.test(p.comm)) s += 100; // a Proton game, not a launcher helper
      if (/gamescope|steam-launch-wrapper/.test(p.cmdline)) s += 10;
      if (p.cmdline.length > 0) s += 1;
      return s;
    };
    candidates.sort((a, b) => score(b) - score(a));
    return candidates[0] || null;
  }

  /** One pass. Returns true when the visible state changed. */
  async tick({ enabled, now = Date.now() } = {}) {
    if (this.working) return false;
    if (!enabled) {
      if (!this.active && !this.touched.size) return false;
      await this.restore();
      return true;
    }
    // While a game runs, new helper processes appear all the time: catch them every 5 s. With no game,
    // scanning /proc can wait a little longer — it costs nothing but there is no reason to hurry.
    if (now - this.lastPass < (this.active ? 5000 : 10000)) return false;
    this.working = true;
    try {
      this.lastPass = now;
      const list = this.procs();
      const game = this.detect(list);
      const before = JSON.stringify(this.status());
      if (!game) {
        if (!this.active && !this.touched.size) return false;
        await this.restore();
        return true;
      }
      const background = list.filter((p) => p.pid !== game.pid && BACKGROUND.includes(p.comm.toLowerCase()) && p.nice < 19);
      const lines = [];
      for (const p of background) {
        if (!this.touched.has(p.pid)) this.touched.set(p.pid, { pid: p.pid, comm: p.comm, nice: p.nice, policy: p.policy });
        lines.push(`renice 19 -p ${p.pid}`, `chrt --idle 0 -p ${p.pid}`, `ionice -c 3 -p ${p.pid}`);
      }
      // A game that was previously slowed (e.g. it was misdetected) goes back to normal at once.
      for (const [pid, t] of this.touched) {
        if (pid === game.pid) {
          lines.push(`renice ${t.nice} -p ${pid}`, `chrt --other 0 -p ${pid}`);
          this.touched.delete(pid);
        }
      }
      if (lines.length) await this.runner('sh', ['-c', `${lines.join(' || true\n')} || true`], { timeout: 8000 }).catch(() => {});
      if (!this.active) this.since = now;
      this.active = true;
      this.game = game.comm.replace(/\.exe$/i, '');
      this.gamePid = game.pid;
      this.slowed = [...this.touched.keys()].length;
      return JSON.stringify(this.status()) !== before || !before.includes('"active":true');
    } finally {
      this.working = false;
    }
  }

  /** Give everything back: the exact nice value and scheduler policy it had before. */
  async restore() {
    const entries = [...this.touched.values()];
    this.touched.clear();
    this.active = false;
    this.game = null;
    this.gamePid = null;
    this.slowed = 0;
    if (!entries.length) return { ok: true };
    const lines = [];
    for (const e of entries) {
      const policy = e.policy === SCHED.IDLE ? '--idle' : e.policy === SCHED.BATCH ? '--batch' : '--other';
      lines.push(`renice ${e.nice} -p ${e.pid}`, `chrt ${policy} 0 -p ${e.pid}`, `ionice -c 2 -p ${e.pid}`);
    }
    await this.runner('sh', ['-c', `${lines.join(' || true\n')} || true`], { timeout: 8000 }).catch(() => {});
    return { ok: true, restored: entries.length };
  }

  /**
   * The same restore, synchronously, for the moment the app is closing. The async version cannot finish
   * after Electron decides to exit, and blocking quit with preventDefault fights the updater's own
   * quit-and-install path — this hands every process back its CPU priority before the process ends.
   */
  restoreSync() {
    const entries = [...this.touched.values()];
    this.touched.clear();
    this.active = false;
    this.game = null;
    this.gamePid = null;
    this.slowed = 0;
    const lines = [];
    for (const e of entries) {
      const policy = e.policy === SCHED.IDLE ? '--idle' : e.policy === SCHED.BATCH ? '--batch' : '--other';
      lines.push(`renice ${e.nice} -p ${e.pid} || true`, `chrt ${policy} 0 -p ${e.pid} || true`, `ionice -c 2 -p ${e.pid} || true`);
    }
    // One short-lived shell instead of three processes per app, so quitting stays quick.
    if (lines.length) spawnSync('sh', ['-c', lines.join('\n')], { stdio: 'ignore', timeout: 8000 });
    return entries.length;
  }
}

// ---------------------------------------------------------------- the Linux cache cleaner

/**
 * Space that is safe to free on Linux. Shader caches are deliberately NOT in this list: deleting a game's
 * shader cache makes the next session stutter while the GPU recompiles everything.
 */
const CACHE_ITEMS = [
  { id: 'thumbnails', name: 'Thumbnail cache', where: '~/.cache/thumbnails', paths: ['~/.cache/thumbnails'], root: false },
  { id: 'trash', name: 'Trash', where: '~/.local/share/Trash', paths: ['~/.local/share/Trash/files', '~/.local/share/Trash/info'], root: false },
  { id: 'apt', name: 'Downloaded .deb packages', where: '/var/cache/apt/archives', paths: ['/var/cache/apt/archives'], root: true },
  { id: 'pacman', name: 'Pacman package cache', where: '/var/cache/pacman/pkg', paths: ['/var/cache/pacman/pkg'], root: true },
  { id: 'dnf', name: 'DNF package cache', where: '/var/cache/dnf', paths: ['/var/cache/dnf'], root: true },
  { id: 'zypper', name: 'Zypper package cache', where: '/var/cache/zypp/packages', paths: ['/var/cache/zypp/packages'], root: true },
  { id: 'vartmp', name: 'Temporary files', where: '/var/tmp', paths: ['/var/tmp'], root: true },
  { id: 'journal', name: 'Old system logs', where: 'journalctl', command: 'journalctl --vacuum-size=200M', root: true },
];

function dirSize(dir, limit = 60000) {
  let bytes = 0;
  let files = 0;
  const stack = [dir];
  while (stack.length && files < limit) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(cur, e.name);
      try {
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) {
          bytes += fs.statSync(p).size;
          files++;
        }
      } catch {}
    }
  }
  return { bytes, files };
}

function expandHome(p, home) {
  return p.startsWith('~') ? path.join(home, p.slice(1).replace(/^\/+/, '')) : p;
}

class LinuxCleaner {
  constructor({ home = os.homedir(), runner = run, uid = typeof process.getuid === 'function' ? process.getuid() : null } = {}) {
    this.home = home;
    this.runner = runner;
    this.uid = uid;
  }

  async scan() {
    const items = [];
    for (const c of CACHE_ITEMS) {
      if (c.command) {
        items.push({ id: c.id, name: c.name, where: c.where, root: c.root, bytes: null, files: null, present: true });
        continue;
      }
      let bytes = 0;
      let files = 0;
      let present = false;
      for (const p of c.paths) {
        const dir = expandHome(p, this.home);
        let st = null;
        try {
          st = fs.statSync(dir);
        } catch {}
        if (!st) continue;
        present = true;
        const s = dirSize(dir);
        bytes += st.isDirectory() ? s.bytes : st.size;
        files += st.isDirectory() ? s.files : 1;
      }
      items.push({ id: c.id, name: c.name, where: c.where, root: c.root, bytes, files, present });
    }
    return { items, totalBytes: items.reduce((sum, i) => sum + (i.bytes || 0), 0) };
  }

  async clean(ids) {
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    const freed = [];
    const rootLines = [];
    for (const c of CACHE_ITEMS) {
      if (!wanted.has(c.id)) continue;
      if (c.command) {
        rootLines.push(`${c.command} >/dev/null 2>&1 || echo "FAIL ${c.id}"`);
        continue;
      }
      const roots = c.paths.map((p) => expandHome(p, this.home));
      if (c.root) {
        // /var/tmp is meant to survive reboots; only clear what has been sitting there for days.
        const age = c.id === 'vartmp' ? ' -mtime +3' : '';
        for (const p of roots) rootLines.push(`find '${p}' -mindepth 1${age} -delete 2>/dev/null || true`);
        freed.push({ id: c.id, name: c.name });
        continue;
      }
      for (const p of roots) {
        try {
          for (const e of fs.readdirSync(p)) fs.rmSync(path.join(p, e), { recursive: true, force: true });
          freed.push({ id: c.id, name: c.name });
        } catch {}
      }
    }
    if (rootLines.length) {
      const script = rootLines.join('\n');
      // If FrameForge is already root, there is nobody left to ask: run the system commands directly.
      let r = { code: 1 };
      if (this.uid === 0) r = await this.runner('/bin/sh', ['-c', script], { timeout: 120000 }).catch(() => ({ code: 1 }));
      if (r.code !== 0 && this.uid !== 0) {
        r = await this.runner('pkexec', ['/bin/sh', '-c', script], { timeout: 120000 }).catch(() => ({ code: 1 }));
        if (r.code !== 0) r = await this.runner('sudo', ['-n', '/bin/sh', '-c', script], { timeout: 120000 }).catch(() => ({ code: 1 }));
      }
      if (r.code !== 0) {
        return {
          ok: false,
          message: this.uid === 0 ? 'The system cache command failed.' : 'System caches need administrator rights. The rest was cleaned.',
          freed,
          needsRights: this.uid !== 0,
        };
      }
    }
    const after = await this.scan();
    return { ok: true, freed, remaining: after.totalBytes, message: freed.length ? `Cleaned ${freed.length} cache group${freed.length === 1 ? '' : 's'}.` : 'Nothing was selected.' };
  }
}

/** Every available tweak, including the ones already on: Optimize verifies the whole catalogue. */
function autoTweakIds(list) {
  return (Array.isArray(list) ? list : [])
    .filter((t) => t && t.state && t.state.available)
    .map((t) => t.id);
}

/** The standard XDG autostart entry. --hidden means it tunes without opening a window over the desktop. */
function autostartDesktop(execPath) {
  const escaped = String(execPath || '').replace(/(["\\$`])/g, '\\$1');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=FrameForge Auto Mode',
    'Comment=Re-apply the saved Linux gaming tuning when you sign in',
    `Exec="${escaped}" --hidden`,
    'Terminal=false',
    'NoDisplay=true',
    'X-GNOME-Autostart-enabled=true',
    'X-FrameForge-Autostart=true',
    '',
  ].join('\n');
}

/** Autostart is only useful while Auto Mode has tuning to put back after a reboot. */
function linuxAutostartWanted(settings) {
  return !!(settings && settings.autoMode && settings.reapplyOnStartup);
}

/** A hidden launch is allowed only when it has tuning to reapply (and was not explicitly told not to). */
function linuxHiddenStartWanted({ hidden = false, reopened = false, settings = null, noReapply = false } = {}) {
  return !!(hidden && !reopened && !noReapply && linuxAutostartWanted(settings));
}

/** Install or remove FrameForge's own ~/.config/autostart entry. Never touches a file we did not write. */
async function setLinuxAutostart(on, { home = os.homedir(), execPath = process.env.APPIMAGE || process.execPath } = {}) {
  const dir = path.join(home, '.config/autostart');
  const file = path.join(dir, 'frameforge.desktop');
  if (!on) {
    try {
      const old = fs.readFileSync(file, 'utf8');
      // Never delete a file with our name that the user or another app wrote.
      if (!old.includes('X-FrameForge-Autostart=true')) return { ok: true, path: file, removed: false };
      fs.unlinkSync(file);
      return { ok: true, path: file, removed: true };
    } catch (e) {
      if (e && e.code === 'ENOENT') return { ok: true, path: file, removed: false };
      return {
        ok: false,
        path: file,
        message: `Could not remove FrameForge from your sign-in apps (${String((e && e.message) || e)}).`,
      };
    }
  }
  if (!execPath) return { ok: false, message: 'FrameForge could not work out its own launch path.' };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, autostartDesktop(execPath), { mode: 0o644 });
    return { ok: true, path: file };
  } catch (e) {
    return { ok: false, message: `Could not add FrameForge to your sign-in apps (${String(e.message || e)}).` };
  }
}

/**
 * Restart a Linux PC through logind, then through the normal shutdown path, then through one privileged
 * prompt. `force` asks systemd to skip inhibitors; the window uses it only after the user explicitly
 * chooses Force restart. Every command has a timeout: the window must never sit on "Restarting…" forever
 * because a password dialog is unanswered or logind is unavailable.
 */
async function requestLinuxRestart({ runner = run, elevate = null, force = false } = {}) {
  const args = ['reboot', ...(force ? ['--force'] : []), '--no-block'];
  const say = 'Linux did not start the restart. Use the power menu to restart, then open FrameForge again.';
  try {
    const direct = await runner('systemctl', args, { timeout: 5000 });
    if (direct && direct.code === 0) return { ok: true, via: 'systemctl' };
    // shutdown(8) is the same logind request on most distributions and works on those without systemctl.
    const shutdown = await runner('shutdown', ['-r', 'now'], { timeout: 4000 });
    if (shutdown && shutdown.code === 0) return { ok: true, via: 'shutdown' };
    // Last-resort direct call for a root session.
    const reboot = await runner('reboot', ['-f'], { timeout: 4000 });
    if (reboot && reboot.code === 0) return { ok: true, via: 'reboot' };
    if (!elevate) return { ok: false, message: say };
    const script = `systemctl reboot ${force ? '--force ' : ''}--no-block || shutdown -r now || /sbin/reboot -f`;
    const help = await elevate(script, 'restarting this PC');
    return help && help.ok
      ? { ok: true, via: 'elevated' }
      : { ok: false, message: (help && help.message) || say };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e) || say };
  }
}

module.exports = {
  LinuxEngine,
  LinuxSensors,
  LinuxBoost,
  LinuxCleaner,
  CACHE_ITEMS,
  NOT_GAMES,
  BACKGROUND,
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
  dirSize,
  vendorOf,
  isIntegrated,
};
