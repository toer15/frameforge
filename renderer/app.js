/* FrameForge UI */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let S = null; // settings
let RIG = null;
let INFO = null;
let PROFILE = null;
let TWEAKS = [];
let busy = false;
const logEntries = new Map();

const ICONS = {
  done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M4 12.5 9.5 18 20 6"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18v.5"/></svg>',
  error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 5l14 14M19 5 5 19"/></svg>',
  running: '<span class="spin"></span>',
};

const GPU_SUGGEST = ['GeForce RTX 5090', 'GeForce RTX 5080', 'GeForce RTX 5070 Ti', 'GeForce RTX 5070', 'GeForce RTX 5060 Ti', 'GeForce RTX 4090', 'GeForce RTX 4080 Super', 'GeForce RTX 4070 Super', 'GeForce RTX 4060', 'GeForce RTX 3080', 'GeForce RTX 3070', 'GeForce RTX 3060', 'GeForce GTX 1660 Super', 'GeForce GTX 1060', 'Radeon RX 9070 XT', 'Radeon RX 9070', 'Radeon RX 9060 XT', 'Radeon RX 7900 XTX', 'Radeon RX 7900 XT', 'Radeon RX 7800 XT', 'Radeon RX 7700 XT', 'Radeon RX 7600', 'Radeon RX 6800 XT', 'Radeon RX 6700 XT', 'Radeon RX 6600', 'Radeon RX 580', 'Intel Arc B580', 'Intel Arc A770', 'Intel Arc A750'];
const CPU_SUGGEST = ['AMD Ryzen 7 9800X3D', 'AMD Ryzen 9 9950X3D', 'AMD Ryzen 7 7800X3D', 'AMD Ryzen 9 9950X', 'AMD Ryzen 7 9700X', 'AMD Ryzen 5 9600X', 'AMD Ryzen 7 7700X', 'AMD Ryzen 5 7600X', 'AMD Ryzen 7 5800X3D', 'AMD Ryzen 5 5600X', 'Intel Core Ultra 9 285K', 'Intel Core Ultra 7 265K', 'Intel Core Ultra 5 245K', 'Intel Core i9-14900K', 'Intel Core i7-14700K', 'Intel Core i5-14600K', 'Intel Core i5-13400F', 'Intel Core i5-12400F'];

function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}

/* ---------- Navigation + window ---------- */
$$('.nav-item').forEach((b) =>
  b.addEventListener('click', () => {
    $$('.nav-item').forEach((n) => n.classList.toggle('active', n === b));
    $$('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${b.dataset.view}`));
    if (b.dataset.view === 'fix' && typeof refreshFix === 'function') refreshFix();
    if (b.dataset.view === 'tweaks') refreshTweaks();
    if (b.dataset.view === 'limiter') refreshLimiter();
    if (b.dataset.view === 'scan') refreshScan(true);
    if (b.dataset.view === 'clean') refreshClean(true);
    if (b.dataset.view === 'linux' && typeof refreshLinux === 'function') refreshLinux();
  })
);
$('#wMin').onclick = () => ff.win.min();
$('#wMax').onclick = () => ff.win.max();
$('#wClose').onclick = () => ff.win.close();

/* ---------- The big switch ---------- */
const lever = $('#lever');

function renderAuto(on, active) {
  const live = CHANGES.filter((e) => e.undoable).length;
  const goal = INFO && INFO.linux ? 'maximum Linux gaming' : presetName();
  lever.setAttribute('aria-checked', on ? 'true' : 'false');
  $('#forge').classList.toggle('on', on);
  const st = $('#sideStatus');
  st.classList.toggle('on', on);
  st.lastElementChild.textContent = on ? 'Auto Mode on' : 'Auto Mode off';
  $('#autoToggle').checked = on;
  $('#autoCard').classList.toggle('on', on);
  $('#autoCard').classList.toggle('busy', busy);
  if (busy) return;
  $('#autoCardText').textContent = on
    ? `On — ${goal}. ${live} change${live === 1 ? '' : 's'} active.`
    : `Off. Turn it on and FrameForge tunes this PC for ${goal}.`;
  $('#forgeStatus').textContent = on
    ? `On. ${goal} — ${live} change${live === 1 ? '' : 's'} active on ${RIG ? RIG.gpu.name : 'your PC'}.`
    : live
      ? `Off. ${live} change${live === 1 ? '' : 's'} from FrameForge ${live === 1 ? 'is' : 'are'} still active — see “What FrameForge changed”.`
      : 'Off. Pick your goal below, then flip the switch.';
}

async function startAuto(turnOn) {
  if (busy) return;
  if (!turnOn) return askOff();
  logEntries.clear();
  $('#logList').innerHTML = '';
  await ff.setAuto(true);
}

/** Turning Auto Mode off: keep the PC tuned, or put everything back. */
function askOff() {
  const n = CHANGES.filter((e) => e.undoable).length;
  if (!n) return ff.offKeep();
  $('#offText').textContent = `${n} change${n === 1 ? ' is' : 's are'} active on your PC. Keep them and just switch Auto Mode off, or put everything back exactly how it was?`;
  $('#offModal').classList.remove('hidden');
  $('#offKeep').focus();
}
$('#offCancel').onclick = () => {
  $('#offModal').classList.add('hidden');
  renderAuto(S.autoMode, INFO && INFO.active);
};
$('#offKeep').onclick = async () => {
  $('#offModal').classList.add('hidden');
  await ff.offKeep();
};
$('#offUndo').onclick = async () => {
  $('#offModal').classList.add('hidden');
  logEntries.clear();
  $('#logList').innerHTML = '';
  await ff.setAuto(false);
};
async function stopAuto() {
  if (!busy) return;
  const ok = await ff.stopAuto();
  if (ok) {
    $$('#stopBtn, #stopBtn2').forEach((b) => ((b.disabled = true), (b.textContent = 'Stopping…')));
    $('#runNow').textContent = 'Stopping after this step…';
  }
}
// Flipping the switch while the assistant is working stops it.
lever.addEventListener('click', () => (busy ? stopAuto() : startAuto(lever.getAttribute('aria-checked') !== 'true')));
$('#autoToggle').addEventListener('change', (e) => {
  e.stopPropagation();
  if (busy) {
    e.target.checked = !e.target.checked;
    stopAuto();
    return;
  }
  if (!e.target.checked) {
    e.target.checked = true;
    return askOff();
  }
  startAuto(true);
  toast('Tuning your PC… watch the steps on the Home tab.');
});
$('#stopBtn').onclick = stopAuto;
$('#stopBtn2').onclick = stopAuto;

function showRun(on) {
  $('#runBar').classList.toggle('hidden', !on);
  $('#stopBtn2').classList.toggle('hidden', !on);
  $$('#stopBtn, #stopBtn2').forEach((b) => ((b.disabled = false), (b.textContent = 'Stop')));
  if (on) {
    $('#runFill').style.width = '0';
    $('#runNow').textContent = 'Starting…';
    $('#runCount').textContent = '';
  }
}
ff.onProgress((p) => {
  if (!p) return;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  $('#runFill').style.width = pct + '%';
  if (p.current && !$('#stopBtn').disabled) $('#runNow').textContent = p.current + '…';
  $('#runCount').textContent = p.total ? `Step ${Math.min(p.done + 1, p.total)} of ${p.total}` : '';
  $('#autoCardText').textContent = `${p.on ? 'Working' : 'Undoing'}: ${p.current || 'starting'} (step ${Math.min(p.done + 1, p.total)} of ${p.total}). You can keep using your PC.`;
});

ff.onBusy(({ on, quiet }) => {
  busy = true;
  showRun(true);
  lever.classList.add('busy');
  lever.setAttribute('aria-label', 'Stop Auto Mode');
  lever.setAttribute('aria-checked', on ? 'true' : 'false');
  $('#forge').classList.toggle('on', on);
  $('#forgeStatus').textContent = quiet ? 'Re-checking your boosts…' : on ? 'Boosting your PC… you can watch every step below.' : 'Putting everything back the way it was…';
  $('#autoToggle').checked = on;
  $('#autoCard').classList.add('busy');
  $('#autoCard').classList.toggle('on', on);
  $('#autoCardText').textContent = on ? 'Boosting your PC… every step shows on the Home tab.' : 'Putting everything back the way it was…';
  if (quiet) {
    logEntries.clear();
    $('#logList').innerHTML = '';
  }
});

const cnt = (n, label, cls = '') => (n ? `<span class="cnt ${cls}"><b>${n}</b>${label}</span>` : '');
function updateLogCounts() {
  const list = $('#logList');
  const c = (cls) => list.querySelectorAll(`li.${cls}`).length;
  const done = c('st-done');
  const warn = c('st-warn');
  const bad = c('st-error');
  const run = c('st-running');
  $('#logCounts').innerHTML = cnt(done, 'done', 'on') + cnt(run, 'working', 'run') + cnt(warn, 'skipped', 'warn') + cnt(bad, 'failed', 'bad');
}
new MutationObserver(updateLogCounts).observe($('#logList'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

ff.onStep((s) => {
  // Live detail for the running step (e.g. "Tweak 5 of 16: Windows telemetry turned off") on the progress line.
  if (s.status === 'running' && s.message && busy && !$('#stopBtn').disabled) $('#runNow').textContent = `${s.name}: ${s.message}`;
  const list = $('#logList');
  list.querySelector('.empty')?.remove();
  let li = logEntries.get(s.id + s.name.startsWith('Undo'));
  if (!li) {
    li = document.createElement('li');
    logEntries.set(s.id + s.name.startsWith('Undo'), li);
    list.appendChild(li);
  }
  li.className = `st-${s.status}`;
  li.innerHTML = `<span class="ico">${ICONS[s.status] || ''}</span><div><div class="name">${esc(s.name)}</div>${s.message ? `<div class="msg">${esc(s.message)}</div>` : ''}</div>`;
  list.scrollTop = list.scrollHeight; // scroll the list only, not the page
});

ff.onDone(async (d) => {
  busy = false;
  showRun(false);
  lever.classList.remove('busy');
  lever.setAttribute('aria-label', 'Automatic PC Best Gaming Performance Assistance');
  S = await ff.settings();
  renderAuto(d.on, d.active);
  if (INFO && INFO.linux) {
    if (!d.busy) $('.nav-item[data-view="linux"]')?.click();
    await refreshLinux();
    await refreshChanges();
    renderSettings();
    if (!d.quiet) {
      if (d.kept) toast('Auto Mode is off. Your changes are still active — they’re listed on the Linux page.', 6000);
      else if (d.ok === false) toast(d.message || 'Some Linux values could not be applied. The Linux page shows what happened, and Undo all is there.', 9000);
      else if (d.on) {
        const counts = d.checked ? ` ${d.applied ? `${d.applied} changed of ${d.checked} checked.` : `All ${d.checked} checked.`}` : '';
        toast(d.restartRecommended ? `Auto Mode is on. This PC is tuned for maximum Linux gaming.${counts} Restart when convenient.` : `Auto Mode is on. This PC is tuned for maximum Linux gaming.${counts}`, 6000);
      }
      else toast('Every Linux value FrameForge changed is back how it was.', 6000);
      if (d.autostartError) toast(`Auto Mode changed, but the hidden sign-in entry could not be updated: ${d.autostartError}`, 10000);
    }
    return;
  }
  renderPresets();
  if (!$('#view-tweaks').classList.contains('hidden')) refreshTweaks();
  $('#restartBtn').classList.toggle('hidden', !d.needsReboot);
  if (d.kept) toast('Auto Mode is off. Your changes are still active — they’re listed under “What FrameForge changed”.');
  else if (d.stopped) toast(d.active ? `Stopped. ${d.active} boost${d.active === 1 ? '' : 's'} kept — turn Auto Mode off to undo.` : 'Stopped. Nothing was changed.');
  else if (d.unresolved > 0) toast(`${d.unresolved} step${d.unresolved === 1 ? ' still needs' : 's still need'} attention. Open Fix mode for details.`, 6000);
  else if (!d.quiet) toast(d.on ? `Auto Mode is on. Your PC is tuned for ${presetName()}.` : 'Everything FrameForge changed is back to how it was.');
  if (INFO) INFO.active = d.active;
  refreshChanges();
  refreshProfile();
  renderSettings();
  refreshFix();
});

$('#restartBtn').onclick = () => ff.restartPc();

/* ---------- Rig ---------- */
function vendorChip(v) {
  const n = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' }[v];
  return n ? `<span class="chip ${v}">${n}</span>` : '';
}

function renderRig(r) {
  RIG = r;
  if (!r) return;
  const rows = [
    ['Graphics', `${esc(r.gpu.name)}${vendorChip(r.gpu.vendor)}${r.source === 'manual' ? '<span class="chip manual">Picked by you</span>' : ''}<small>${[r.gpu.vramGB ? r.gpu.vramGB + ' GB VRAM' : '', r.gpu.driver ? 'Driver ' + esc(r.gpu.driver) : ''].filter(Boolean).join(' · ')}</small>`],
    ['Processor', `${esc(r.cpu.name)}${vendorChip(r.cpu.vendor)}<small>${[r.cpu.cores ? r.cpu.cores + ' cores' : '', r.cpu.threads ? r.cpu.threads + ' threads' : ''].filter(Boolean).join(' · ')}</small>`],
    ['Memory', `${r.ramGB} GB<small>${[r.ram && r.ram.type, r.ram && r.ram.speedMTs ? r.ram.speedMTs + ' MT/s' : '', r.ram && r.ram.sticks ? r.ram.sticks + (r.ram.sticks === 1 ? ' stick' : ' sticks') : ''].filter(Boolean).join(' · ')}</small>`],
    ['Display', `${esc(r.display.resolution || 'Unknown')}<small>${r.display.refreshHz ? r.display.refreshHz + ' Hz' : ''}</small>`],
    ['System', `${esc(r.os)}<small>${r.laptop ? 'Laptop' : 'Desktop'}</small>`],
  ];
  $('#rigList').innerHTML = rows.map(([k, v]) => `<div class="rig-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const va = r.vendorApp;
  $('#vendorBtn').textContent = va ? (va.installed ? `Open ${va.name.split(':')[0]}` : `Get ${va.name.split(':')[0]}`) : 'Open driver app';
  $('#vendorBtn').classList.toggle('hidden', !va);
  renderAuto(lever.getAttribute('aria-checked') === 'true', INFO && INFO.active);
  if (!$('#view-limiter').classList.contains('hidden')) refreshLimiter();
}

ff.onRig((r) => {
  renderRig(r);
  refreshProfile();
});
$('#rescanBtn').onclick = async () => {
  $('#rigList').innerHTML = '<div class="skeleton">Scanning your PC…</div>';
  renderRig(await ff.scan());
  refreshProfile();
  renderSettings();
};
$('#vendorBtn').onclick = () => ff.openVendor();

/* ---------- Profile: insights, driver guide, overclock plan ---------- */
async function refreshProfile() {
  PROFILE = await ff.profile();
  if (!PROFILE) return;
  const ins = PROFILE.insights;
  $('#insightList').innerHTML = ins.length
    ? ins.map((i) => `<div class="insight ${i.level}"><h3>${esc(i.title)}</h3><p>${esc(i.body)}</p></div>`).join('')
    : '<p class="insight-empty">Nothing holding this PC back that FrameForge can see. Nice build.</p>';

  const fp = PROFILE.framePlan || [];
  $('#planPanel').classList.toggle('hidden', !fp.length);
  $('#planFor').textContent = RIG ? [RIG.gpu && RIG.gpu.name, RIG.cpu && RIG.cpu.name].filter(Boolean).join(' + ') : '';
  $('#planList').innerHTML = fp
    .map((i) => {
      const a = i.action;
      const btn = !a ? '' : a.type === 'tweak' ? `<button class="primary small heat" data-plantweak="${esc(a.id)}">${esc(a.label)}</button>` : a.type === 'vendor' ? `<button class="ghost small" data-planvendor>${esc(a.label)}</button>` : `<button class="ghost small" data-plangoto="${esc(a.view)}">${esc(a.label)}</button>`;
      return `<li class="plan-item"><div class="plan-gain">${esc(i.gain)}</div><div class="plan-body"><h3>${esc(i.title)}</h3><p>${esc(i.body)}</p>${i.where ? `<code>${esc(i.where)}</code>` : ''}</div>${btn}</li>`;
    })
    .join('');

  const vendorName = RIG ? RIG.gpu.vendorName : '';
  $('#tuneTitle').textContent = vendorName && vendorName !== 'Unknown' ? `${vendorName} driver tune-up` : 'Driver tune-up';
  $('#guideList').innerHTML = PROFILE.guide.length
    ? PROFILE.guide.map((g) => `<li><div><b>${esc(g.title)}</b><span>${esc(g.where)}</span></div></li>`).join('')
    : '<li><div><b>No driver checklist for this graphics card</b><span>Pick your card under “Choose parts myself” if it was detected wrong.</span></div></li>';
  $('#tuneLead').classList.toggle('hidden', !PROFILE.guide.length);

  const showOc = S && S.overclock && PROFILE.overclock.length;
  $('#ocBlock').classList.toggle('hidden', !showOc);
  $('#ocList').innerHTML = PROFILE.overclock
    .map((o) => `<li><b>${esc(o.title)}${o.auto ? '<span class="auto-tag">FrameForge does this</span>' : ''}</b><span>${esc(o.body)}</span></li>`)
    .join('');
}

/* ---------- Live telemetry ---------- */
function tempClass(t) {
  return t >= 88 ? 't-hot' : t >= 78 ? 't-warm' : '';
}
let lastStats = null;
// The numbers arrive every second: write only what really changed, so nothing re-lays-out for nothing.
const txt = (sel, v) => {
  const el = $(sel);
  const t = v == null ? '—' : String(v);
  if (el.textContent !== t) el.textContent = t;
};
const cls = (sel, v) => {
  const el = $(sel);
  if (el.className !== v) el.className = v;
};
/** Fill a bar to 0–100 %. Uses a transform, which the graphics card animates without re-laying-out the page. */
const fill = (sel, pct) => {
  const el = $(sel);
  // The bar's colours stay put; a cover anchored to the right end shrinks to reveal them.
  const v = `scaleX(${1 - Math.max(0, Math.min(100, pct || 0)) / 100})`;
  if (el.style.transform !== v) el.style.transform = v;
};

/* Sparklines: the last two minutes of each live number. */
const SPARK_LEN = 120;
const sparks = {
  spFps: { data: [], color: '#ffffff', span: 30 },
  spCpu: { data: [], color: '#3fd8ff', span: 12 },
  spGpu: { data: [], color: '#3fd8ff', span: 12 },
};
function sparkPush(id, v) {
  const s = sparks[id];
  s.data.push(typeof v === 'number' && isFinite(v) ? v : null);
  if (s.data.length > SPARK_LEN) s.data.shift();
}
function sparkDraw(id) {
  const s = sparks[id];
  const c = $('#' + id);
  if (!c || !c.offsetParent) return; // Home isn't on screen: nothing to draw
  const vals = s.data.filter((v) => v != null);
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (vals.length < 2) return;
  // Scale to what the number actually did, with a minimum span so a steady reading draws as a calm line.
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(max - min, s.span);
  const lo = Math.max(0, min - span * 0.5);
  const hi = max + span * 0.25;
  // A young graph spreads over the whole width; once two minutes are stored it scrolls.
  const step = w / (Math.max(s.data.length, 20) - 1);
  const x0 = w - (s.data.length - 1) * step;
  const y = (v) => h - 2 - ((v - lo) / (hi - lo)) * (h - 6);
  g.beginPath();
  let started = false;
  let firstX = 0;
  let lastX = 0;
  s.data.forEach((v, i) => {
    if (v == null) return;
    const x = x0 + i * step;
    if (!started) {
      g.moveTo(x, y(v));
      firstX = x;
      started = true;
    } else g.lineTo(x, y(v));
    lastX = x;
  });
  g.lineWidth = 1.6;
  g.lineJoin = 'round';
  g.strokeStyle = s.color;
  g.globalAlpha = 0.9;
  g.stroke();
  g.lineTo(lastX, h);
  g.lineTo(firstX, h);
  g.closePath();
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, s.color);
  grad.addColorStop(1, 'transparent');
  g.globalAlpha = 0.16;
  g.fillStyle = grad;
  g.fill();
  g.globalAlpha = 1;
}

/* Game Booster strip on Home */
let boosterHold = 0; // right after a click, the switch shows the click rather than a slightly older reading
function showBooster(b) {
  if (!b) return;
  const sw = $('#boosterSwitch');
  if (Date.now() > boosterHold && sw.checked !== !!b.enabled) sw.checked = !!b.enabled;
  const on = sw.checked;
  const box = $('#booster');
  cls('#booster', `booster${on ? ' on' : ''}${on && b.active ? ' live' : ''}`);
  let msg;
  if (!on) msg = 'Off. Turn it on and the game you play gets the processor first.';
  else if (!b.active) msg = 'Ready. It starts by itself when a game runs, and costs nothing until then.';
  else if (b.protected) msg = `Boosting ${b.game}: its anti-cheat keeps its own priority, so FrameForge slowed ${b.slowed} background app${b.slowed === 1 ? '' : 's'} instead.`;
  else msg = `Boosting ${b.game}: High priority${b.slowed ? `, ${b.slowed} background app${b.slowed === 1 ? '' : 's'} slowed` : ''}. Everything goes back when you close the game.`;
  txt('#boosterState', msg);
  box.title = on ? 'Game Booster is on' : 'Game Booster is off';
}
function showFps(s) {
  if (s.fpsEnabled && s.fps) {
    txt('#tFps', s.fps.fps);
    // The reader holds the last real reading for a few seconds across loading screens, so don't call that LIVE.
    txt('#tFpsSub', `${s.fps.app} · ${s.fps.live === false ? 'last reading' : 'LIVE'} · 1% low ${s.fps.low1}`);
  } else {
    txt('#tFps', null);
    txt('#tFpsSub', !s.fpsEnabled ? 'FPS counter is off' : !s.fpsReady ? 'Needs the FPS engine' : s.fpsError ? String(s.fpsError).slice(0, 90) : 'Waiting for frames — menus and lobbies count');
  }
}
ff.onFps(showFps);
ff.onStats((s) => {
  lastStats = s;
  renderLinuxStats(s);
  // The Home page's temperature/FPS widgets are Windows-only; on Linux the Linux page is the one drawing
  // the same numbers. Returning here keeps the hidden page from costing a repaint every second.
  if (INFO && INFO.linux) return;
  updateLimiterLive({ graph: true });
  if ($('#view-limiter') && !$('#view-limiter').classList.contains('hidden')) drawOverlayPreview(true);
  showFps(s);
  const showT = s.tempEnabled;
  txt('#tCpuT', showT ? s.cpuTemp : null);
  txt('#tGpuT', showT ? s.gpuTemp : null);
  cls('#tCpuT', showT && s.cpuTemp ? tempClass(s.cpuTemp) : '');
  cls('#tGpuT', showT && s.gpuTemp ? tempClass(s.gpuTemp) : '');
  fill('#bCpu', showT && s.cpuTemp ? s.cpuTemp : 0);
  fill('#bGpu', showT && s.gpuTemp ? s.gpuTemp : 0);
  fill('#bCpuL', s.cpuLoad);
  fill('#bGpuL', s.gpuLoad);
  sparkPush('spFps', s.fpsEnabled && s.fps ? s.fps.fps : null);
  sparkPush('spCpu', showT ? s.cpuTemp : null);
  sparkPush('spGpu', showT ? s.gpuTemp : null);
  sparks.spCpu.color = showT && s.cpuTemp >= 88 ? '#ff4d6d' : showT && s.cpuTemp >= 78 ? '#ffb347' : '#3fd8ff';
  sparks.spGpu.color = showT && s.gpuTemp >= 88 ? '#ff4d6d' : showT && s.gpuTemp >= 78 ? '#ffb347' : '#3fd8ff';
  if (!document.hidden) for (const id of Object.keys(sparks)) sparkDraw(id);
  showBooster(s.boost);
  const src = s.sources || {};
  txt('#sCpu', showT ? (src.cpuTemp ? `From ${src.cpuTemp}` : 'Needs a real CPU sensor reader') : '');
  txt('#sGpu', showT ? (src.gpuTemp ? `From ${src.gpuTemp}` : 'Needs a real GPU sensor reader') : '');
  txt('#tCpuL', s.cpuLoad != null ? s.cpuLoad + '%' : null);
  txt('#tGpuL', s.gpuLoad != null ? s.gpuLoad + '%' : null);

  // Point the user at the one fix that gets missing numbers showing.
  const hint = $('#teleHint');
  let msg = null;
  let tool = null;
  if (s.fpsEnabled && !s.fpsReady) {
    msg = 'The FPS counter needs PresentMon, a free tool from Intel.';
    tool = 'presentmon';
  } else if (s.tempEnabled && (s.cpuTemp == null || s.gpuTemp == null) && !s.sensorsReady) {
    msg = 'Windows can’t read the real CPU temperature on its own. LibreHardwareMonitor (free, open source) reads the actual chip sensors.';
    tool = 'lhm';
  }
  if (msg) {
    if (hint.dataset.tool !== tool) {
      hint.dataset.tool = tool;
      hint.innerHTML = `<span>${msg}</span><button class="primary small" data-install="${tool}">Download it</button>`;
    }
    hint.classList.remove('hidden');
  } else {
    hint.classList.add('hidden');
    hint.dataset.tool = '';
  }
});

$('#planList').addEventListener('click', async (e) => {
  const tw = e.target.closest('[data-plantweak]');
  if (tw) {
    tw.disabled = true;
    const r = await ff.tw.set(tw.dataset.plantweak, true);
    toast(r.ok ? r.message || 'Done.' : r.message, r.ok ? 3500 : 8000);
    refreshProfile();
    if (TW) refreshTweaks();
    return;
  }
  if (e.target.closest('[data-planvendor]')) return void ff.openVendor();
  const go = e.target.closest('[data-plangoto]');
  if (go) $(`.nav-item[data-view="${go.dataset.plangoto}"]`).click();
});
if (ff.onBoost)
  ff.onBoost((b) => {
    if (INFO && INFO.linux) showLinuxBooster(b);
    else showBooster(b);
  });
$('#boosterSwitch').addEventListener('change', async (e) => {
  const on = e.target.checked;
  boosterHold = Date.now() + 4000;
  showBooster({ enabled: on, active: false });
  const r = await ff.tw.set('game_priority_boost', on);
  boosterHold = Date.now() + 1500;
  if (!r.ok) {
    e.target.checked = !!r.on;
    showBooster({ enabled: !!r.on, active: false });
    toast(`Game Booster: ${r.message}`, 8000);
  } else toast(on ? 'Game Booster is on. It starts by itself when a game runs.' : 'Game Booster is off.');
  if (typeof refreshTweaks === 'function' && TW) refreshTweaks();
  refreshProfile();
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-install]');
  if (!b) return;
  const id = b.dataset.install;
  b.disabled = true;
  b.textContent = 'Downloading…';
  const r = await ff.installTool(id);
  toast(r.ok ? r.message : `Download failed: ${r.message}`);
  b.disabled = false;
  b.textContent = 'Download it';
  renderTools();
});
ff.onToolProgress(({ p }) => {
  $$('[data-install]').forEach((b) => b.disabled && (b.textContent = `Downloading… ${Math.round(p * 100)}%`));
});

let overlayOn = true;
/** The show/hide button is on Home and on the FPS limiter tab: both always say the same thing. */
function overlayButtons(v) {
  overlayOn = v;
  for (const id of ['#overlayBtn', '#ovToggleBtn']) $(id).textContent = v ? 'Hide overlay' : 'Show overlay';
}
$('#overlayBtn').onclick = $('#ovToggleBtn').onclick = async () => overlayButtons(await ff.toggleOverlay());
ff.onOverlayShown(overlayButtons);

/* ---------- FPS limiter tab: the overlay, and how it looks ----------
   The preview is drawn by the same code as the real overlay (renderer/overlay-core.js), from this PC's live
   readings. Only the FPS numbers are examples while no game is running. */
const ovState = FFOverlay.createState();
let ovDraft = {}; // a slider or colour being dragged: shown at once, saved when it is let go
let ovTick = 0;
const OV_GROUPS = [
  ['Frames', ['fps', 'low', 'frametime', 'graph', 'stability', 'cap', 'game']],
  ['Graphics card', ['gpuTemp', 'gpuLoad', 'vram', 'gpuPower', 'gpuFan', 'gpuClock']],
  ['Processor and memory', ['cpuTemp', 'cpuLoad', 'cpuPower', 'ram']],
  ['Extras', ['meters', 'time']],
];
const OV_READING = { gpuTemp: 'gpuTemp', gpuLoad: 'gpuLoad', vram: 'vramUsed', gpuPower: 'gpuPower', gpuFan: 'gpuFan', gpuClock: 'gpuClock', cpuTemp: 'cpuTemp', cpuLoad: 'cpuLoad', cpuPower: 'cpuPower', ram: 'ramUsed' };
const ovSettings = () => ({ ...(S || {}), ...ovDraft });

function ovPreviewStats() {
  const live = lastStats || {};
  const st = { ...live, fpsEnabled: !!(S && S.fpsCounter), tempEnabled: !!(S && S.tempMonitor), cap: S && S.fpsLimitOn ? S.fpsLimit : null };
  let example = false;
  if (st.fpsEnabled && !(live.fps && live.fps.fps > 0)) {
    const f = 144 + Math.round(9 * Math.sin(ovTick / 2.3) + 4 * Math.sin(ovTick / 0.9));
    st.fps = { fps: f, low1: f - 31, app: 'your game' };
    example = true;
  }
  return { st, example };
}

function drawOverlayPreview(advance = false) {
  if (!S || !$('#ovPreview')) return;
  const { st, example } = ovPreviewStats();
  if (example && ovState.hist.length < 30) {
    // No game running: start the example graph with a minute of example frames, so it isn't an empty box.
    ovState.hist = Array.from({ length: 45 }, (_, i) => 144 + Math.round(9 * Math.sin((ovTick - 45 + i) / 2.3) + 4 * Math.sin((ovTick - 45 + i) / 0.9)));
  }
  if (advance) {
    ovTick++;
    FFOverlay.push(ovState, st);
  }
  const cfg = ovSettings();
  $('#ovPreview').innerHTML = FFOverlay.html(st, cfg, ovState);
  const stage = $('#ovStage');
  stage.dataset.pos = FFOverlay.POSITIONS.includes(cfg.overlayPosition) ? cfg.overlayPosition : 'top-left';
  stage.style.setProperty('--ov-margin', `${Math.min(60, FFOverlay.normalize(cfg).overlayMargin)}px`);
  // Tall overlays (List with everything on) get a taller stage instead of being cut off.
  const hud = $('#ovPreview');
  stage.style.minHeight = `${Math.max(340, hud.offsetHeight + 96)}px`;
  // The overlay can only show what FrameForge can measure: say which free tool is missing, with the download.
  const live = lastStats;
  const need = !live ? null : st.fpsEnabled && !live.fpsReady ? 'presentmon' : st.tempEnabled && !live.sensorsReady ? 'lhm' : null;
  const needs = $('#ovNeeds');
  if (need !== (needs.dataset.tool || null)) {
    needs.dataset.tool = need || '';
    needs.innerHTML = !need
      ? ''
      : need === 'presentmon'
        ? '<span>The FPS number, 1% low, frame time and graph need PresentMon, a free tool from Intel. Until it is installed the overlay shows “—” for FPS.</span><button class="primary small" data-install="presentmon">Download it</button>'
        : '<span>Temperatures, power, fan speed and video memory come from LibreHardwareMonitor (free, open source). Without it the overlay can only show load and memory.</span><button class="primary small" data-install="lhm">Download it</button>';
  }
  needs.classList.toggle('hidden', !need);
  const off = !st.fpsEnabled && !st.tempEnabled;
  txt('#ovNote', off ? 'The overlay is off. Turn on the FPS counter or the hardware readings above to see it.' : !$('#ovPreview').firstChild ? 'Nothing is switched on under “What it shows”.' : example ? 'Live preview. No game is running, so the FPS numbers are examples; the rest is this PC right now.' : 'Live preview: exactly what sits on top of your game.');
}

// Keep the studio preview's stability line in step with the overlay's 4 Hz FPS updates.
ff.onFps((fps) => {
  if (!lastStats) return;
  lastStats = { ...lastStats, ...fps };
  if ($('#view-limiter') && !$('#view-limiter').classList.contains('hidden')) {
    updateLimiterLive();
    FFOverlay.pushStability(ovState, lastStats);
    drawOverlayPreview();
  }
});

function renderOverlayStudio() {
  if (!S || !$('#ovItems')) return;
  const cfg = FFOverlay.normalize(ovSettings());
  $('#fpsStabilityToggle').checked = cfg.overlayItems.includes('stability');
  const pos = FFOverlay.POSITIONS.includes(S.overlayPosition) ? S.overlayPosition : 'top-left';
  $$('[data-ov]').forEach((group) => {
    const cur = group.dataset.ov === 'overlayPosition' ? pos : cfg[group.dataset.ov];
    group.querySelectorAll('[data-val]').forEach((b) => {
      b.classList.toggle('on', b.dataset.val === cur);
      b.setAttribute('aria-pressed', String(b.dataset.val === cur));
    });
  });
  $$('[data-ov-range]').forEach((r) => {
    const k = r.dataset.ovRange;
    if (document.activeElement !== r) r.value = cfg[k];
    txt(`[data-ov-out="${k}"]`, k === 'overlayMargin' ? `${cfg[k]} px` : `${cfg[k]}%`);
  });
  // What it shows: one chip per reading. A reading this PC's sensors don't report is marked, not hidden.
  const live = lastStats || {};
  const sensorsSeen = !!(S.tempMonitor && lastStats);
  let missing = 0;
  $('#ovItems').innerHTML = OV_GROUPS.map(([title, ids]) => {
    const chips = ids
      .map((id) => {
        const it = FFOverlay.ITEMS.find((x) => x.id === id);
        const on = cfg.overlayItems.includes(id);
        const idle = (it.needs === 'fps' && !S.fpsCounter) || (it.needs === 'sensors' && !S.tempMonitor);
        const na = !idle && sensorsSeen && OV_READING[id] && live[OV_READING[id]] == null;
        if (na && on) missing++;
        const tip = idle ? (it.needs === 'fps' ? 'Needs the FPS counter switched on' : 'Needs “Temperatures and hardware” switched on') : na ? 'This PC’s sensors don’t report this, so it stays off the overlay' : it.hint || '';
        return `<button type="button" class="ov-chip${on ? ' on' : ''}${idle ? ' idle' : ''}${na ? ' na' : ''}" data-ov-item="${id}" aria-pressed="${on}" title="${esc(tip)}">${esc(it.label)}</button>`;
      })
      .join('');
    return `<div class="ov-item-group"><span>${title}</span><div>${chips}</div></div>`;
  }).join('');
  txt('#ovItemsNote', missing ? `${missing} of the readings you picked ${missing === 1 ? 'is' : 'are'} not reported by this PC’s sensors (shown faded). ${missing === 1 ? 'It stays' : 'They stay'} off the overlay rather than showing a wrong number.` : '');
  $('#ovSwatches').innerHTML =
    FFOverlay.ACCENTS.map((c) => `<button type="button" class="ov-swatch${c === cfg.overlayAccent ? ' on' : ''}" data-ov-accent="${c}" style="--sw:${c}" title="${c}" aria-label="Accent ${c}" aria-pressed="${c === cfg.overlayAccent}"></button>`).join('') +
    `<label class="ov-custom${FFOverlay.ACCENTS.includes(cfg.overlayAccent) ? '' : ' on'}" title="Pick any colour"><input type="color" id="ovColor" value="${cfg.overlayAccent}" aria-label="Custom accent colour" /><span>Custom</span></label>`;
  drawOverlayPreview();
}

$('#fpsStabilityToggle').addEventListener('change', (e) => {
  const current = FFOverlay.normalize(S).overlayItems;
  const items = e.target.checked
    ? current.includes('stability') ? current : [...current, 'stability']
    : current.filter((id) => id !== 'stability');
  ovSave({ overlayItems: items });
});

async function ovSave(patch) {
  for (const k of Object.keys(patch)) delete ovDraft[k];
  S = await ff.setSettings(patch);
  if (S && S._error) {
    toast(S._error, 8000);
    delete S._error;
  }
  renderOverlayStudio();
}
$('#overlayGroup').addEventListener('click', (e) => {
  const seg = e.target.closest('[data-ov] [data-val]');
  if (seg) return void ovSave({ [seg.closest('[data-ov]').dataset.ov]: seg.dataset.val });
  const chip = e.target.closest('[data-ov-item]');
  if (chip) {
    const cur = FFOverlay.normalize(S).overlayItems;
    const id = chip.dataset.ovItem;
    return void ovSave({ overlayItems: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  }
  const sw = e.target.closest('[data-ov-accent]');
  if (sw) return void ovSave({ overlayAccent: sw.dataset.ovAccent });
});
// Sliders and the colour picker: the preview follows while dragging; the choice is saved on release.
$('#overlayGroup').addEventListener('input', (e) => {
  const k = e.target.dataset.ovRange || (e.target.id === 'ovColor' ? 'overlayAccent' : null);
  if (!k) return;
  ovDraft[k] = e.target.dataset.ovRange ? Number(e.target.value) : e.target.value;
  if (e.target.dataset.ovRange) txt(`[data-ov-out="${k}"]`, k === 'overlayMargin' ? `${e.target.value} px` : `${e.target.value}%`);
  drawOverlayPreview();
});
$('#overlayGroup').addEventListener('change', (e) => {
  if (e.target.dataset.ovRange) ovSave({ [e.target.dataset.ovRange]: Number(e.target.value) });
  else if (e.target.id === 'ovColor') ovSave({ overlayAccent: e.target.value });
});
$('#ovResetBtn').onclick = async () => {
  ovDraft = {};
  await ovSave({ ...FFOverlay.DEFAULTS, overlayPosition: 'top-left' });
  toast('The overlay is back to how it shipped.');
};
// Buttons anywhere that just take you to another tab.
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]');
  if (go) $(`.nav-item[data-view="${go.dataset.goto}"]`).click();
});

/* ---------- Choose parts dialog ---------- */
let mVendor = 'nvidia';
$('#gpuList').innerHTML = GPU_SUGGEST.map((g) => `<option value="${g}">`).join('');
$('#cpuList').innerHTML = CPU_SUGGEST.map((c) => `<option value="${c}">`).join('');
function setSeg(v) {
  mVendor = v;
  $$('#vendorSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
}
$$('#vendorSeg button').forEach((b) => b.addEventListener('click', (e) => (e.preventDefault(), setSeg(b.dataset.v))));
$('#mGpu').addEventListener('input', (e) => {
  const v = e.target.value.toLowerCase();
  if (/rtx|gtx|geforce/.test(v)) setSeg('nvidia');
  else if (/radeon|rx /.test(v)) setSeg('amd');
  else if (/arc/.test(v)) setSeg('intel');
});
$('#manualBtn').onclick = () => {
  setSeg(RIG && ['nvidia', 'amd', 'intel'].includes(RIG.gpu.vendor) ? RIG.gpu.vendor : 'nvidia');
  $('#mGpu').value = RIG ? RIG.gpu.name : '';
  $('#mCpu').value = RIG ? RIG.cpu.name : '';
  $('#manualModal').classList.remove('hidden');
  $('#mGpu').focus();
};
const closeManual = () => $('#manualModal').classList.add('hidden');
$('#mCancel').onclick = closeManual;
$('#mSave').onclick = async () => {
  renderRig(await ff.setManual({ cpu: $('#mCpu').value.trim(), gpu: $('#mGpu').value.trim(), gpuVendor: mVendor }));
  closeManual();
  refreshProfile();
  renderSettings();
  toast('Saved. FrameForge will tune for these parts.');
};
$('#mAuto').onclick = async () => {
  renderRig(await ff.setManual(null));
  closeManual();
  refreshProfile();
  renderSettings();
  toast('Back to automatic detection.');
};

/* ---------- Preset slideshow ---------- */
let PRESETS = [];
let slide = 0;
const presetName = () => (PRESETS.find((p) => p.id === (S && S.preset)) || { name: 'gaming' }).name;

const ART = {
  competitive: '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4"><circle cx="50" cy="50" r="34"/><circle cx="50" cy="50" r="14"/><path d="M50 6v22M50 72v22M6 50h22M72 50h22"/><circle cx="50" cy="50" r="3" fill="currentColor"/></svg>',
  performance: '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M14 70a38 38 0 1 1 72 0"/><path d="M50 62 72 34" stroke-width="6"/><circle cx="50" cy="62" r="6" fill="currentColor"/><path d="M22 44l6 3M33 30l4 5M50 24v6M67 30l-4 5M78 44l-6 3"/></svg>',
  balanced: '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><path d="M50 14v70M30 84h40"/><path d="M18 30h64"/><path d="M18 30 8 56h20zM82 30 72 56h20z"/><circle cx="50" cy="20" r="5" fill="currentColor"/></svg>',
  graphics: '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><path d="M50 12 86 76H14z"/><path d="M4 50 34 54M66 46l30-14M66 54l30 6M66 62l30 22" stroke-width="3"/></svg>',
};

function renderPresets() {
  const cur = S ? S.preset : 'performance';
  $('#carTrack').innerHTML = PRESETS.map(
    (p) => `<article class="slide ${p.id === cur ? 'selected' : ''}" data-id="${p.id}" aria-label="${esc(p.name)}">
      <div class="slide-art">${ART[p.id] || ''}</div>
      <div class="slide-body">
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.tagline)}</p>
        <ul>${p.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
        ${p.id === cur ? `<span class="chosen">✓ Your goal${S && S.autoMode ? ' — active now' : ''}</span>` : `<button class="primary small pick" data-preset="${p.id}">Use ${esc(p.name)}</button>`}
      </div>
    </article>`
  ).join('');
  $('#carDots').innerHTML = PRESETS.map((p, i) => `<button role="tab" aria-label="${esc(p.name)}" class="${i === slide ? 'on' : ''}" data-dot="${i}"></button>`).join('');
  goSlide(slide, false);
}
function goSlide(i, animate = true) {
  slide = (i + PRESETS.length) % PRESETS.length;
  const t = $('#carTrack');
  if (!animate) t.style.transition = 'none';
  t.style.transform = `translateX(-${slide * 100}%)`;
  if (!animate) requestAnimationFrame(() => (t.style.transition = ''));
  $$('#carDots button').forEach((b, k) => b.classList.toggle('on', k === slide));
}
$('#carPrev').onclick = () => goSlide(slide - 1);
$('#carNext').onclick = () => goSlide(slide + 1);
$('#carousel').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') goSlide(slide - 1);
  if (e.key === 'ArrowRight') goSlide(slide + 1);
});
document.addEventListener('click', async (e) => {
  const dot = e.target.closest('[data-dot]');
  if (dot) return goSlide(Number(dot.dataset.dot));
  const pick = e.target.closest('[data-preset]');
  if (!pick || busy) return;
  const wasOn = S.autoMode;
  S = await ff.setPreset(pick.dataset.preset);
  renderPresets();
  await refreshProfile();
  renderSettings();
  renderAuto(S.autoMode, INFO && INFO.active);
  toast(wasOn ? `Switching your PC to ${presetName()}…` : `${presetName()} picked. Flip the switch to tune your PC for it.`);
});

/* ---------- What FrameForge changed (saved on disk, survives restarts) ---------- */
let CHANGES = [];
function when(ts) {
  const d = new Date(ts);
  const today = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Today ${time}`;
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
}
function renderChanges(c) {
  CHANGES = c.entries || [];
  if (INFO && INFO.linux) return renderLinuxChanges();
  $('#restartNotice').classList.toggle('hidden', !c.restartedNotice);
  $('#changesEmpty').classList.toggle('hidden', CHANGES.length > 0);
  const live = CHANGES.filter((e) => e.undoable).length;
  const once = CHANGES.length - live;
  const restart = CHANGES.filter((e) => e.pendingRestart).length;
  $('#chCounts').innerHTML = cnt(live, 'turned on', 'on') + cnt(once, 'done once') + cnt(restart, 'need a restart', 'warn');
  $('#undoAllBtn').classList.toggle('hidden', !live);
  $('#clearHistBtn').classList.toggle('hidden', !CHANGES.some((e) => !e.undoable));
  const pn = (id) => (PRESETS.find((p) => p.id === id) || { name: id }).name;
  $('#changeList').innerHTML = CHANGES.map(
    (e) => `<li class="${e.undoable ? '' : 'oneshot'}">
      <div class="ch-top"><b>${esc(e.name)}</b>
        <span class="ch-meta">${when(e.at)} · ${esc(pn(e.preset))}</span>
        ${e.undoable ? '<span class="ch-state active">Still active</span>' : '<span class="ch-state once">Done once</span>'}
        ${e.pendingRestart ? '<span class="ch-state reboot">Needs a restart</span>' : ''}
      </div>
      <p>${esc(e.summary)}</p>
      ${e.details && e.details.length ? `<details><summary>Exact changes (${e.details.length})</summary><ul class="ch-exact">${e.details.map((d) => `<li><code>${esc(d)}</code></li>`).join('')}</ul></details>` : ''}
    </li>`
  ).join('');
  renderAuto(lever.getAttribute('aria-checked') === 'true', INFO && INFO.active);
}
async function refreshChanges() {
  renderChanges(await ff.changes());
}
ff.onChanges(renderChanges);
$('#noticeOk').onclick = async () => renderChanges(await ff.dismissNotice());
$('#clearHistBtn').onclick = async () => renderChanges(await ff.clearHistory());
$('#undoAllBtn').onclick = () => {
  if (busy) return;
  const n = CHANGES.filter((e) => e.undoable).length;
  $('#offTitle').textContent = 'Undo all changes?';
  $('#offText').textContent = `This puts all ${n} active change${n === 1 ? '' : 's'} back exactly how ${n === 1 ? 'it was' : 'they were'} before FrameForge. One-time things like deleted temp files can’t come back.`;
  $('#offKeep').classList.add('hidden');
  $('#offModal').classList.remove('hidden');
};
// Reset the dialog's wording whenever it closes.
new MutationObserver(() => {
  if ($('#offModal').classList.contains('hidden')) {
    $('#offTitle').textContent = 'Turn off Auto Mode?';
    $('#offKeep').classList.remove('hidden');
  }
}).observe($('#offModal'), { attributes: true, attributeFilter: ['class'] });

/* ---------- Share ---------- */
$('#shareBtn').onclick = async () => {
  const link = await ff.shareCopy();
  toast(`Download link copied — paste it in Discord: ${link}`, 6000);
};

/* ---------- Tweaks tab ---------- */
let TW = null;
const twWorking = new Set();
const twRebootNames = new Set();

function twRow(t) {
  const tags = [
    t.recommended ? '<span class="tag rec">Recommended for your PC</span>' : '<span class="tag no">Not recommended for your PC</span>',
    t.inPreset ? '<span class="tag">In your preset</span>' : '',
    t.reboot ? '<span class="tag reboot">Restart to finish</span>' : '',
    t.admin && TW && !TW.admin ? '<span class="tag admin">Needs admin</span>' : '',
    t.locked && !t.on ? '<span class="tag no">Locked on this PC</span>' : '',
  ].join('');
  const state = t.on ? (t.byFrameForge ? 'On — set by FrameForge' : 'On — Windows already had this set') : 'Off';
  return `<div class="tw-row ${twWorking.has(t.id) ? 'working' : ''}" data-tw="${t.id}">
    <div class="set-text">
      <h3>${esc(t.name)}${tags}</h3>
      <p>${esc(t.desc)}</p>
      ${t.reason ? `<p class="why ${t.recommended ? '' : 'no'}">${esc(t.reason)}</p>` : ''}
      ${t.locked && !t.on ? `<p class="tw-locked">${esc(t.locked)} <button class="link-btn" data-twretry="${t.id}">Try again</button></p>` : ''}
      <div class="tw-state ${t.on ? 'on' : 'off'}">${twWorking.has(t.id) ? 'Working…' : t.locked && !t.on ? 'Not available on this PC' : state}</div>
      ${t.what && t.what.length ? `<details><summary>Exactly what it changes</summary><ul class="ch-exact">${t.what.map((w) => `<li><code>${esc(w)}</code></li>`).join('')}</ul></details>` : ''}
    </div>
    <label class="switch"><input type="checkbox" data-twset="${t.id}" ${t.on ? 'checked' : ''} ${twWorking.has(t.id) || (t.locked && !t.on) ? 'disabled' : ''} aria-label="${esc(t.name)}" /><span></span></label>
  </div>`;
}

function renderTweaks() {
  if (!TW) return;
  // Keep any open "Exactly what it changes" boxes open across re-renders.
  const open = new Set($$('#twList details[open]').map((d) => d.closest('[data-tw]').dataset.tw));
  $('#twList').innerHTML = TW.cats
    .map((c) => {
      const items = TW.items.filter((t) => t.cat === c.id);
      if (!items.length) return '';
      const offRec = items.filter((t) => !t.on && t.recommended && !t.locked).length;
      return `<section class="tw-cat">
        <div class="tw-cat-head"><div><h2>${esc(c.name)}</h2><p>${esc(c.blurb)}</p></div>
        <button class="ghost small" data-twcat="${c.id}" ${offRec ? '' : 'disabled'}>${offRec ? `Turn on ${offRec} recommended` : 'All recommended are on'}</button></div>
        ${items.map(twRow).join('')}
      </section>`;
    })
    .join('');
  open.forEach((id) => {
    const d = $(`#twList [data-tw="${id}"] details`);
    if (d) d.open = true;
  });
  applyTwFilter();
  const on = TW.items.filter((t) => t.on).length;
  $('#twCount').textContent = `${on} of ${TW.items.length} on`;
  const offRec = TW.items.filter((t) => !t.on && t.recommended && !t.locked).length;
  $('#twAllRec').disabled = !offRec;
  $('#twAllRec').textContent = offRec ? `Turn on ${offRec} recommended` : 'Everything recommended is on';
  $('#twReboot').classList.toggle('hidden', !twRebootNames.size);
  $('#twRebootText').textContent = `Restart your PC to finish: ${[...twRebootNames].join(', ')}.`;
}

/* Search box and On / Off / Recommended filter above the list */
let twShow = 'all';
function applyTwFilter() {
  if (!TW) return;
  const q = $('#twSearch').value.trim().toLowerCase();
  let shown = 0;
  for (const row of $$('#twList .tw-row')) {
    const t = TW.items.find((x) => x.id === row.dataset.tw);
    const match =
      !!t &&
      (twShow === 'all' || (twShow === 'on' && t.on) || (twShow === 'off' && !t.on) || (twShow === 'rec' && t.recommended)) &&
      (!q || `${t.name} ${t.desc} ${t.reason || ''} ${(t.what || []).join(' ')}`.toLowerCase().includes(q));
    row.classList.toggle('hidden', !match);
    if (match) shown++;
  }
  for (const cat of $$('#twList .tw-cat')) cat.classList.toggle('hidden', !cat.querySelector('.tw-row:not(.hidden)'));
  $('#twNone').classList.toggle('hidden', shown > 0);
}
$('#twSearch').addEventListener('input', applyTwFilter);
$('#twFilter').addEventListener('click', (e) => {
  const b = e.target.closest('[data-twshow]');
  if (!b) return;
  twShow = b.dataset.twshow;
  $$('#twFilter [data-twshow]').forEach((x) => x.classList.toggle('on', x === b));
  applyTwFilter();
});

async function refreshTweaks() {
  TW = await ff.tw.catalog();
  renderTweaks();
}

async function setTweak(id, on) {
  const t = TW.items.find((x) => x.id === id);
  twWorking.add(id);
  renderTweaks();
  const r = await ff.tw.set(id, on);
  twWorking.delete(id);
  if (t) {
    t.on = r.on;
    t.byFrameForge = r.on && on;
  }
  if (r.reboot && t) twRebootNames.add(t.name);
  if (t) t.locked = r.locked ? r.message : r.ok ? null : t.locked;
  if (!r.ok) toast(`${t ? t.name : 'Tweak'}: ${r.message}`, 8000);
  else if (on && r.on === false) toast(`${t.name} didn’t take effect — see Fix mode.`, 6000);
  renderTweaks();
  return r;
}

document.addEventListener('change', (e) => {
  const sw = e.target.closest('[data-twset]');
  if (sw) setTweak(sw.dataset.twset, sw.checked);
});
document.addEventListener('click', async (e) => {
  const retry = e.target.closest('[data-twretry]');
  if (retry) return setTweak(retry.dataset.twretry, true);
  const cat = e.target.closest('[data-twcat]');
  if (!cat || !TW) return;
  cat.disabled = true;
  for (const t of TW.items.filter((x) => x.cat === cat.dataset.twcat && !x.on && x.recommended && !x.locked)) await setTweak(t.id, true);
  refreshTweaks();
});
$('#twAllRec').onclick = async () => {
  $('#twAllRec').disabled = true;
  const todo = TW.items.filter((x) => !x.on && x.recommended && !x.locked);
  let ok = 0;
  for (const t of todo) if ((await setTweak(t.id, true)).ok) ok++;
  toast(`Turned on ${ok} of ${todo.length} recommended tweaks.`);
  refreshTweaks();
};
$('#twRebootBtn').onclick = () => ff.restartPc();
ff.tw.onChanged(() => refreshTweaks());

/* ---------- Fix mode ---------- */
let FIX = null;
const FIX_ASK = (it) => `Help me fix this problem on my PC: “${it.title}”. ${it.body || ''} ${it.details && it.details.length ? 'Details: ' + it.details.slice(0, 6).join(' | ') : ''} Explain what caused it and fix it if you can.`;

function showView(name) {
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${name}`));
  if (name === 'limiter') refreshLimiter();
  if (name === 'scan') refreshScan(true);
  if (name === 'clean') refreshClean(true);
  if (name === 'linux' && typeof refreshLinux === 'function') refreshLinux();
}

// Problems that were in the list and then disappeared = fixed (by Fix everything, a button, Auto Mode or the AI).
const FIXED_NOW = new Map(); // id -> { title, at, verified? }
const FIRST_SEEN = new Map(); // id -> fixedTitle from when the problem first showed up (keeps e.g. "19 settings")
let lastFixIds = null;
function renderFixedNow() {
  const list = [...FIXED_NOW.values()].sort((a, b) => b.at - a.at);
  $('#fixDone').classList.toggle('hidden', !list.length);
  $('#fixDoneCount').innerHTML = cnt(list.length, 'fixed', 'on');
  $('#fixDoneList').innerHTML = list
    .map((f) => `<li><span class="ico">${ICONS.done}</span><b>${esc(f.title)}</b><small>${new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></li>`)
    .join('');
}

// Several things ask for a refresh at once (timer, "changed" events, buttons): run one at a time, then once more.
let fixRefreshing = false;
let fixRefreshAgain = false;
async function refreshFix() {
  if (fixRefreshing) {
    fixRefreshAgain = true;
    return;
  }
  fixRefreshing = true;
  try {
    do {
      fixRefreshAgain = false;
      await refreshFixOnce();
    } while (fixRefreshAgain);
  } finally {
    fixRefreshing = false;
  }
}
async function refreshFixOnce() {
  const prev = FIX ? new Map(FIX.items.map((i) => [i.id, i])) : null;
  FIX = await ff.fix.list();
  const items = FIX.items;
  const ids = new Set(items.map((i) => i.id));
  // Anything that left the list since last time got fixed: animate it out and log it under "Fixed just now".
  if (prev && lastFixIds) {
    for (const [id, it] of prev) {
      if (ids.has(id) || id === 'restart') continue;
      if (!FIXED_NOW.has(id)) FIXED_NOW.set(id, { title: FIRST_SEEN.get(id) || it.fixedTitle || it.title, at: Date.now() });
      FIRST_SEEN.delete(id);
      const card = $(`#fixList [data-fix="${CSS.escape(id)}"]`);
      if (card) card.classList.add('leaving');
    }
    if ($$('#fixList .leaving').length) await new Promise((r) => setTimeout(r, 420));
  }
  for (const it of items) {
    const fixed = FIXED_NOW.get(it.id);
    // An older failure snapshot can arrive while a verified retry is being recorded.
    if (!fixed?.verified || !it.at || it.at > fixed.at) FIXED_NOW.delete(it.id);
    if (!FIRST_SEEN.has(it.id)) FIRST_SEEN.set(it.id, it.fixedTitle);
  }
  lastFixIds = ids;
  renderFixedNow();
  // A pending restart is a follow-up step, not a problem: it doesn't count toward the open problems.
  const open = items.filter((i) => i.id !== 'restart' && i.auto);
  const onlyYou = items.filter((i) => i.id !== 'restart' && !i.auto && (i.manual || (i.actions || []).length)).length;
  // "Fixes itself" is only said about problems the background really works on; the rest that FrameForge can do
  // are one click away, and are counted as that.
  const selfFix = (i) => i.auto && (!i.when || i.when.kind !== 'you');
  const auto = open.filter(selfFix).length;
  const click = open.filter((i) => i.auto && !selfFix(i)).length;
  const you = onlyYou;
  const restart = items.some((i) => i.id === 'restart');
  $('#fixCounts').innerHTML =
    (open.length ? cnt(open.length, 'open', 'warn') + cnt(auto, auto === 1 ? 'fixes itself' : 'fix themselves', 'on') + (click ? cnt(click, click === 1 ? 'needs one click' : 'need one click') : '') + (you ? cnt(you, you === 1 ? 'only you can do' : 'only you can do') : '') : `<span class="cnt on"><b>0</b>open — all good</span>${you ? cnt(you, 'only you can do') : ''}`) +
    (restart ? '<span class="cnt"><b>1</b>restart pending</span>' : '');
  const badge = $('#fixBadge');
  badge.textContent = open.length;
  badge.classList.toggle('hidden', !open.length);
  $('#fixAllBtn').disabled = fixAllRunning || !items.length;
  const card = (it) => `<div class="fix-item ${it.level}" data-fix="${esc(it.id)}">
        <h3>${esc(it.title)}${it.auto ? `<span class="tag rec">${it.when && it.when.kind === 'you' ? 'One click fixes it' : 'Fixes itself'}</span>` : ''}${it.bios ? '<span class="tag bios">Fixed in the BIOS</span>' : ''}</h3>
        <p>${esc(it.body || '')}</p>
        ${it.when ? `<p class="fix-when ${esc(it.when.kind)}">${esc(it.when.text)}</p>` : ''}
        ${it.details && it.details.length ? `<details><summary>What happened (${it.details.length})</summary><ul class="ch-exact">${it.details.map((d) => `<li><code>${esc(d)}</code></li>`).join('')}</ul></details>` : ''}
        ${it.manual && !it.auto ? `<details class="how"><summary>How to fix it</summary><ol class="fr-steps">${it.manual.map((m) => `<li>${esc(m)}</li>`).join('')}</ol></details>` : ''}
        <div class="fix-actions">
          ${it.strategies && it.strategies.length ? `<button class="primary small" data-fixone="${esc(it.id)}">Fix it</button>` : ''}
          ${it.actions.filter((a) => !(it.strategies || []).some((st) => st.id === a.id) || a.id.startsWith('goto')).map((a) => `<button class="${/^(retry|install|repair)/.test(a.id) ? 'primary' : 'ghost'} small" data-fixact="${esc(a.id)}">${esc(a.label)}</button>`).join('')}
          ${aiReady() ? `<button class="ghost small" data-fixask="${esc(it.id)}">Ask AI to explain</button>` : ''}
        </div>
      </div>`;
  // Three groups, so the list reads the way it works: what FrameForge handles, what only you can do (a BIOS
  // setting, hardware, a choice), and tweaks that are simply not available on this PC.
  const nothing = (i) => !i.auto && !i.manual && !(i.actions || []).length;
  const mine = items.filter((i) => i.auto);
  const yours = items.filter((i) => !i.auto && !nothing(i));
  const aside = items.filter(nothing);
  $('#fixList').innerHTML =
    (mine.length
      ? mine.map(card).join('')
      : `<div class="fix-ok">${yours.length ? 'FrameForge has fixed everything it can. What’s left below can only be done by you.' : 'Nothing to fix right now. If something feels off — stutter, crashes, lag — try a repair tool below or ask the AI.'}</div>`) +
    (yours.length ? `<h2 class="fix-sub fix-sub-you">Only you can do these <span class="counts">${cnt(yours.length, 'not possible from Windows')}</span></h2>${yours.map(card).join('')}` : '') +
    (aside.length ? `<details class="fix-aside"><summary>Not available on this PC (${aside.length}) — nothing to do</summary>${aside.map(card).join('')}</details>` : '');
  const act = (FIX && FIX.activity) || [];
  $('#fixActivity').classList.toggle('hidden', !act.length);
  $('#fixActivityList').innerHTML = act
    .map((a) => `<li class="${a.ok ? 'ok' : 'no'}"><small>${new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small><b>${a.ok ? 'Fixed' : 'Tried'}: ${esc(a.title)}</b>${a.message ? `<span>${esc(a.message)}</span>` : ''}</li>`)
    .join('');
  const game = FIX && FIX.game;
  $('#fixGame').classList.toggle('hidden', !game);
  if (game) $('#fixGame').textContent = `FrameForge sees ${game} running, so fixes that could make the screen blink or the game stutter wait until you close it.`;
  $('#repairGrid').innerHTML = FIX.repairs
    .map((r) => `<div class="repair"><h3>${esc(r.name)}</h3><p>${esc(r.desc)}</p><div class="fix-actions"><button class="primary small" data-fixact="repair:${r.id}">Run it</button>${aiReady() ? `<button class="ghost small" data-repairask="${esc(r.id)}">Ask AI if I need this</button>` : ''}</div></div>`)
    .join('');
}

function consoleStart(title) {
  $('#fixConsole').classList.remove('hidden');
  $('#fcTitle').textContent = title;
  $('#fcSpin').classList.remove('hidden');
  $('#fcLog').textContent = '';
}
ff.fix.onLine(({ line }) => {
  const pre = $('#fcLog');
  pre.textContent += line + '\n';
  pre.scrollTop = pre.scrollHeight;
});
ff.fix.onRepair((r) => {
  if (r.status === 'running') {
    if ($('#fixConsole').classList.contains('hidden') || !$('#fcSpin').classList.contains('hidden')) consoleStart(`${r.title}…`);
    else consoleStart(`${r.title}…`);
  } else {
    $('#fcSpin').classList.add('hidden');
    $('#fcTitle').textContent = `${r.title}: ${r.message || (r.status === 'done' ? 'done' : 'finished with problems')}`;
    $('#fcLog').textContent += `${r.status === 'done' ? '✓' : '!'} ${r.message || ''}\n`;
  }
});
ff.fix.onChanged(() => refreshFix());
ff.onGoto((v) => showView(v));

document.addEventListener('click', async (e) => {
  const one = e.target.closest('[data-fixone]');
  if (one) {
    if (fixAllRunning) return toast('FrameForge is already fixing — hang on.');
    const id = one.dataset.fixone;
    const item = FIX && FIX.items.find((i) => i.id === id);
    const card = one.closest('.fix-item');
    $$('#fixList [data-fixone], #fixList [data-fixact]').forEach((b) => (b.disabled = true));
    one.textContent = 'Fixing…';
    consoleStart(`Fixing: ${item ? item.title : id}…`);
    const r = await ff.fix.one(id);
    $('#fcSpin').classList.add('hidden');
    $('#fcTitle').textContent = r.fixed ? `Fixed: ${(item && item.title) || id}` : `Couldn’t fully fix it: ${r.message || ''}`;
    if (r.fixed) {
      toast(`✓ ${r.message || 'Fixed.'}`, 5000);
      // It's gone from the list right away; refreshFix confirms it and logs it under "Fixed just now".
      if (card) card.classList.add('leaving');
    } else {
      toast(r.message || 'That didn’t work.', 7000);
      $$('#fixList [data-fixone], #fixList [data-fixact]').forEach((b) => (b.disabled = false));
      one.textContent = 'Try again';
      if (card && r.steps && r.steps.length && !card.querySelector('.fix-result')) {
        card.insertAdjacentHTML('beforeend', `<div class="fix-result"><b>${esc(r.message || 'This one needs you:')}</b><ol class="fr-steps">${r.steps.map((m) => `<li>${esc(m)}</li>`).join('')}</ol></div>`);
      }
    }
    refreshFix();
    refreshChanges();
    return;
  }
  const act = e.target.closest('[data-fixact]');
  if (act) {
    const id = act.dataset.fixact;
    act.disabled = true;
    const old = act.textContent;
    act.textContent = 'Working…';
    if (/^(retry|install)/.test(id)) consoleStart(`${old}…`);
    const r = await ff.fix.action(id);
    if (r && r.message) toast(r.message, 5000);
    if (/^(retry|install)/.test(id)) {
      $('#fcSpin').classList.add('hidden');
      $('#fcTitle').textContent = r && r.message ? r.message : 'Done.';
    }
    act.disabled = false;
    act.textContent = old;
    refreshFix();
    refreshChanges();
    return;
  }
  const ask = e.target.closest('[data-fixask]');
  if (ask && FIX) {
    const it = FIX.items.find((i) => i.id === ask.dataset.fixask);
    if (it) {
      showView('chat');
      sendChat(FIX_ASK(it));
    }
    return;
  }
  const rask = e.target.closest('[data-repairask]');
  if (rask && FIX) {
    const r = FIX.repairs.find((x) => x.id === rask.dataset.repairask);
    showView('chat');
    sendChat(`Should I run “${r.name}” on my PC? Look at my PC info and problems and tell me honestly if it would help.`);
  }
});
const aiReady = () => !!(AI && ((AI.provider === 'claude' && AI.hasKey) || AI.provider === 'ollama'));
let fixAllRunning = false;
const FR_ICON = {
  working: '<span class="spin"></span>',
  fixed: ICONS.done,
  failed: ICONS.error,
  you: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
};
function frRow(id) {
  let li = $(`#frList [data-fr="${CSS.escape(id)}"]`);
  if (!li) {
    li = document.createElement('li');
    li.dataset.fr = id;
    $('#frList').appendChild(li);
  }
  return li;
}
ff.fix.onAll((e) => {
  if (e.type === 'start') {
    fixAllRunning = true;
    $('#fixReport').classList.remove('hidden');
    $('#frList').innerHTML = '';
    $('#frSummary').classList.add('hidden');
    $('#frSpin').classList.remove('hidden');
    $('#frTitle').textContent = e.background ? 'Fixing by itself in the background…' : e.resumed ? 'Back after the restart — finishing up…' : 'Fixing everything…';
    $('#fixAllBtn').disabled = true;
    $('#fixAllBtn').textContent = 'Fixing…';
  } else if (e.type === 'phase') {
    $('#frTitle').textContent = e.text;
  } else if (e.type === 'found') {
    $('#frTitle').textContent = e.count ? `Found ${e.count} thing${e.count === 1 ? '' : 's'} to look at — fixing…` : 'Nothing to fix — your PC looks good.';
  } else if (e.type === 'try') {
    const li = frRow(e.id);
    const m = li.querySelector('.m');
    if (m) m.textContent = `Trying${e.of > 1 ? ` (${e.n} of ${e.of})` : ''}: ${e.text}…`;
  } else if (e.type === 'item') {
    const li = frRow(e.id);
    li.className = e.outcome;
    const msg = e.outcome === 'fixed' ? `Fixed. ${e.message || ''}` : e.outcome === 'you' ? 'This needs you — here’s exactly what to do:' : e.outcome === 'failed' ? `Couldn’t fix it: ${e.message || ''}` : e.message || 'Working on it…';
    li.innerHTML = `<span class="ico">${FR_ICON[e.outcome] || ''}</span><div><div class="t">${esc(e.title)}</div><div class="m">${esc(msg)}</div>${e.steps ? `<ol class="fr-steps">${e.steps.map((st) => `<li>${esc(st)}</li>`).join('')}</ol>` : ''}${e.buttons && e.buttons.length ? `<div class="fix-actions">${e.buttons.map((b) => `<button class="ghost small" data-fixact="${esc(b.id)}">${esc(b.label)}</button>`).join('')}</div>` : ''}</div>`;
  } else if (e.type === 'done') {
    fixAllRunning = false;
    $('#frSpin').classList.add('hidden');
    const parts = [];
    if (e.fixed) parts.push(`fixed ${e.fixed}`);
    if (e.you) parts.push(`${e.you} need${e.you === 1 ? 's' : ''} you (steps below each)`);
    if (e.failed) parts.push(`${e.failed} couldn’t be fixed`);
    $('#frTitle').textContent =
      e.restarting === 'admin'
        ? 'Restarting as administrator to finish…'
        : e.restarting === 'pc'
          ? `${parts.length ? `So far: ${parts.join(', ')}. ` : ''}Restarting the PC to finish — FrameForge opens again by itself afterwards.`
          : e.background
            ? `Fixed by itself in the background — ${parts.join(', ') || 'nothing needed fixing'}.`
            : parts.length
              ? `Done — ${parts.join(', ')}.`
              : 'Done — nothing needed fixing.';
    $('#fixAllBtn').textContent = 'Fix everything automatically';
    refreshFix();
    refreshChanges();
  }
});
ff.fix.onAuto((a) => {
  if (!a?.fixed?.length) return;
  if (a.why === 'tweak-recovery' && a.stepId) {
    FIXED_NOW.set(`step_${a.stepId}`, { title: a.fixed[0], at: Date.now(), verified: true });
    renderFixedNow();
    refreshFix();
  }
  toast(`Fixed by itself: ${a.fixed.join(' · ')}`, 6000);
});

/* Restart countdown — FrameForge restarts the PC itself when a fix needs it (you can cancel). */
const RS_C = 2 * Math.PI * 52;
let rsForce = false;
ff.fix.onRestart((r) => {
  const modal = $('#rsModal');
  if (r.cancelled || r.failed) {
    rsForce = false;
    modal.classList.add('hidden');
    toast(r.failed ? r.message : 'Restart cancelled. Restart whenever it suits you — FrameForge finishes up by itself afterwards.', r.failed ? 9000 : 5000);
    refreshFix();
    return;
  }
  modal.classList.remove('hidden');
  if (r.blocked) {
    // Linux accepted the graceful reboot but an app is holding it. Only a second, explicit click forces it.
    rsForce = true;
    $('#rsLeft').textContent = '0';
    $('#rsArc').style.strokeDashoffset = RS_C;
    $('#rsTitle').textContent = 'Linux is waiting for an app to finish';
    $('#rsText').textContent = r.message || 'Save anything still open, then press Force restart to skip the app that is holding the shutdown.';
    $('#rsCancel').textContent = 'Cancel';
    $('#rsNow').textContent = 'Force restart';
    $$('#rsCancel, #rsNow').forEach((b) => (b.disabled = false));
    return;
  }
  if (r.restarting) {
    rsForce = false;
    $('#rsLeft').textContent = '0';
    $('#rsArc').style.strokeDashoffset = RS_C;
    $('#rsTitle').textContent = r.bios ? 'Restarting into the BIOS…' : 'Restarting…';
    $('#rsText').textContent = r.linux
      ? 'Linux is shutting down now. If it asks for your password, approve it — the restart continues by itself. Save anything you still have open.'
      : 'Windows is restarting now. Save anything you still have open.';
    $$('#rsCancel, #rsNow').forEach((b) => (b.disabled = true));
    return;
  }
  rsForce = false;
  $$('#rsCancel, #rsNow').forEach((b) => (b.disabled = false));
  $('#rsCancel').textContent = 'Cancel';
  $('#rsNow').textContent = 'Restart now';
  $('#rsLeft').textContent = r.left;
  $('#rsArc').style.strokeDashoffset = RS_C * (1 - r.left / r.total);
  $('#rsTitle').textContent = r.bios ? `Restarting into the BIOS in ${r.left} s` : `Restarting your PC in ${r.left} s`;
  const onLinux = !!(r.linux || document.body.classList.contains('linux'));
  $('#rsText').textContent = r.bios
    ? 'Your PC restarts straight into the BIOS — no key tapping. Change the one setting from the steps (take a photo of them now), press F10 to save, and FrameForge checks the RAM speed when Windows is back.'
    : onLinux
      ? `${r.reason}. Save anything you have open — if an app holds the shutdown, FrameForge asks before forcing it. FrameForge re-applies the saved tuning at sign-in when Auto Mode and “Put the tuning back after a reboot” are on.`
      : `${r.reason}. FrameForge opens again by itself afterwards and checks that everything worked.`;
});
$('#rsCancel').onclick = () => ff.fix.cancelRestart();
$('#rsNow').onclick = () => (rsForce ? ff.fix.forceRestart() : ff.fix.restartNow());

$('#fixAllBtn').onclick = async () => {
  if (fixAllRunning) return;
  const r = await ff.fix.all();
  if (r && r.busy) toast(r.message || 'FrameForge is already fixing — hang on.');
};

/* ---------- AI chat ---------- */
let AI = null;
let aiUninstalling = false;
let aiBusy = false;
let liveBubble = null;
let liveText = '';
let pendingUserBubble = null;
let chatChanging = false;

/** Tiny, safe Markdown: escapes everything first, then bold, code, headings and lists. */
function md(text) {
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  const out = [];
  let list = null;
  const flush = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    list = null;
  };
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[-*•]\s+(.*)/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (!list || list.tag !== tag) {
        flush();
        list = { tag, items: [] };
      }
      list.items.push((ul || ol)[1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const h = line.match(/^#{1,4}\s+(.*)/);
    out.push(h ? `<h4>${inline(h[1])}</h4>` : `<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

function chatScroll() {
  const v = $('#view-chat');
  v.scrollTop = v.scrollHeight;
}
function addBubble(role, text, extra = '', id = null) {
  const d = document.createElement('div');
  d.className = `msg ${role} ${extra}`;
  let row = d;
  if (role === 'user') {
    row = document.createElement('div');
    row.className = 'user-message';
    row.dataset.text = text;
    if (id) row.dataset.messageId = id;
    row.appendChild(d);
    const menu = document.createElement('details');
    menu.className = 'msg-menu';
    menu.innerHTML = '<summary data-chat-menu aria-label="Message options" title="Message options">⋮</summary><div class="msg-menu-actions"><button type="button" data-chat-edit>Edit message</button><button type="button" data-chat-delete>Delete message</button></div>';
    menu.querySelector('summary').setAttribute('aria-disabled', String(aiBusy || !id));
    row.appendChild(menu);
    renderUserContent(row);
  }
  else if (role === 'action') d.textContent = `⚙ ${text}`;
  else d.innerHTML = md(text);
  $('#chatLog').appendChild(row);
  $('#chatEmpty').classList.add('hidden');
  chatScroll();
  return d;
}
function setAiBusy(b) {
  aiBusy = b;
  if (AI) AI.busy = b;
  $$('#chatLog [data-chat-menu]').forEach((el) => el.setAttribute('aria-disabled', String(b || !el.closest('.user-message').dataset.messageId)));
  $$('#chatLog [data-chat-save]').forEach((el) => { el.disabled = b; });
  if (b) $$('#chatLog .msg-menu[open]').forEach((el) => { el.open = false; });
  $('#chatSend').classList.toggle('hidden', b);
  $('#chatStop').classList.toggle('hidden', !b);
  updateUninstallButton();
}

function updateUninstallButton() {
  const ready = AI && AI.provider === 'ollama' && LOCAL && LOCAL.ready;
  const button = $('#aiUninstallBtn');
  $('#aiInstalledGroup').classList.toggle('hidden', !ready);
  button.classList.toggle('hidden', !ready);
  button.disabled = aiBusy || !!(AI && AI.busy) || aiInstalling || aiUninstalling || !!(LOCAL && LOCAL.busy);
  button.textContent = aiUninstalling ? 'Uninstalling…' : 'Uninstall AI model';
}

function renderUserContent(row) {
  row.classList.remove('editing');
  const content = document.createElement('div');
  content.className = 'msg-text';
  content.textContent = row.dataset.text;
  row.querySelector('.msg.user').replaceChildren(content);
}
function editUserMessage(row) {
  row.classList.add('editing');
  const bubble = row.querySelector('.msg.user');
  bubble.innerHTML = '<textarea class="msg-edit-input" aria-label="Edit message" rows="3"></textarea><div class="msg-edit-actions"><button type="button" class="ghost small" data-chat-cancel>Cancel</button><button type="button" class="primary small" data-chat-save>Save changes</button></div>';
  const input = bubble.querySelector('textarea');
  input.value = row.dataset.text;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
$('#chatLog').addEventListener('click', async (e) => {
  const row = e.target.closest('.user-message');
  if (!row) return;
  const summary = e.target.closest('[data-chat-menu]');
  if (summary && (aiBusy || chatChanging || !row.dataset.messageId)) { e.preventDefault(); return; }
  if (e.target.closest('[data-chat-cancel]')) { renderUserContent(row); return; }
  const edit = e.target.closest('[data-chat-edit]');
  const save = e.target.closest('[data-chat-save]');
  const remove = e.target.closest('[data-chat-delete]');
  if (!edit && !save && !remove) return;
  if (aiBusy || chatChanging) return;
  row.querySelector('.msg-menu').open = false;
  if (edit) return editUserMessage(row);
  const text = save ? row.querySelector('textarea').value : null;
  if (save && !text.trim()) return toast('Write a message before saving.');
  chatChanging = true;
  if (save) save.disabled = true;
  try {
    const r = remove ? await ff.ai.delete(row.dataset.messageId) : await ff.ai.edit(row.dataset.messageId, text);
    if (!r.ok) return toast(r.message || 'Couldn’t change the message.', 5000);
    if (remove) row.remove();
    else { row.dataset.text = text.trim(); renderUserContent(row); }
    $('#chatEmpty').classList.toggle('hidden', $('#chatLog').children.length > 0);
  } catch (err) {
    toast(`Couldn’t change the message: ${err.message || err}`, 5000);
  } finally {
    chatChanging = false;
    if (save && save.isConnected) save.disabled = false;
  }
});
$('#chatLog').addEventListener('keydown', (e) => {
  const row = e.target.closest('.user-message');
  if (!row) return;
  if (e.key === 'Escape') {
    row.querySelector('.msg-menu').open = false;
    if (row.classList.contains('editing')) renderUserContent(row);
    row.querySelector('summary').focus();
    e.preventDefault();
    e.stopPropagation();
  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && row.classList.contains('editing')) {
    e.preventDefault();
    row.querySelector('[data-chat-save]').click();
  }
});
document.addEventListener('click', (e) => {
  $$('#chatLog .msg-menu[open]').forEach((menu) => { if (!menu.contains(e.target)) menu.open = false; });
});

/* The model picker (top right of the chat) and the Install button for models that run on this PC. */
let LOCAL = null;
let aiInstalling = false;
const localInfo = (id) => (AI && AI.localModels.find((m) => m.id === id)) || { id, name: id, size: '' };
function renderModelPick() {
  const have = (LOCAL && LOCAL.models) || [];
  const installed = (id) => have.some((n) => n === id || n === `${id}:latest`);
  const local = [...AI.localModels];
  if (AI.ollamaModel && !local.some((m) => m.id === AI.ollamaModel)) local.push({ id: AI.ollamaModel, name: AI.ollamaModel, size: '' });
  $('#chatModelPick').innerHTML =
    `<optgroup label="Claude — smartest, can make changes (API key)">${AI.models.map((x) => `<option value="claude:${esc(x.id)}">${esc(x.name.split(' —')[0])}</option>`).join('')}</optgroup>` +
    `<optgroup label="Free — runs on your PC (Ollama)">${local.map((m) => `<option value="ollama:${esc(m.id)}">${esc(m.name)}${m.size ? ` · ${esc(m.size)}` : ''}${installed(m.id) ? ' · installed' : ''}</option>`).join('')}</optgroup>`;
  $('#chatModelPick').value = AI.provider === 'ollama' ? `ollama:${AI.ollamaModel}` : `claude:${AI.model}`;
}
$('#chatModelPick').addEventListener('change', async (e) => {
  const v = e.target.value;
  const i = v.indexOf(':');
  const prov = v.slice(0, i);
  const id = v.slice(i + 1);
  S = await ff.setSettings(prov === 'claude' ? { aiProvider: 'claude', aiModel: id } : { aiProvider: 'ollama', ollamaModel: id });
  renderSettings();
  await refreshAi();
  if (prov === 'ollama' && LOCAL && !LOCAL.ready) toast(`${localInfo(id).name} isn’t installed yet — press Install at the top right.`, 5000);
});
function installLabel() {
  const m = localInfo(AI.ollamaModel);
  if (LOCAL && !LOCAL.installed) return `Install Ollama + ${m.name}`;
  return `Install ${m.name}${m.size ? ` · ${m.size}` : ''}`;
}

async function refreshAi() {
  AI = await ff.ai.status();
  LOCAL = await ff.ai.local({ start: AI.provider === 'ollama' }).catch(() => null);
  renderModelPick();
  const needKey = AI.provider === 'claude' && !AI.hasKey;
  const needInstall = AI.provider === 'ollama' && !(LOCAL && LOCAL.ready);
  const busyInstall = aiInstalling || aiUninstalling || !!(LOCAL && LOCAL.busy);
  $('#chatSetup').classList.toggle('hidden', !needKey);
  $('#localSetup').classList.toggle('hidden', !needInstall || busyInstall);
  if (needInstall) {
    const m = localInfo(AI.ollamaModel);
    $('#localSetupTitle').textContent = LOCAL && !LOCAL.installed ? `${m.name} needs the free Ollama app` : `${m.name} isn’t downloaded yet`;
    $('#localSetupText').innerHTML = LOCAL && !LOCAL.installed
      ? INFO && INFO.linux
        ? `Ollama isn’t installed. Press <b>${esc(installLabel())}</b> at the top right and FrameForge shows the official install command to run once — then press Install again to download the model${m.size ? ` (${esc(m.size)})` : ''}.`
        : `Press <b>${esc(installLabel())}</b> at the top right. FrameForge installs Ollama from Microsoft’s verified app store, starts it, and downloads the model${m.size ? ` (${esc(m.size)})` : ''} — nothing else to do.`
      : `Press <b>${esc(installLabel())}</b> at the top right and FrameForge downloads it with Ollama${m.size ? ` (${esc(m.size)})` : ''}. Every part is checked against its fingerprint.`;
  }
  $('#aiInstallBtn').textContent = installLabel();
  $('#aiInstallBtn').classList.toggle('hidden', !needInstall || busyInstall);
  $('#aiReadyChip').classList.toggle('hidden', !(AI.provider === 'ollama' && LOCAL && LOCAL.ready));
  $('#aiReadyChip').textContent = 'Installed · runs on your PC';
  updateUninstallButton();
  $('#chatModelPick').disabled = aiUninstalling;
  $('#chatIn').disabled = needKey || needInstall || aiUninstalling;
  $('#chatSend').disabled = needKey || needInstall || aiUninstalling;
  $('#chatIn').placeholder = needInstall ? 'Press Install at the top right first…' : needKey ? 'Add your Claude API key above first…' : 'Ask FrameForge AI…';
  const m = AI.models.find((x) => x.id === AI.model);
  $('#chatModelLine').textContent = AI.provider === 'ollama' ? `${localInfo(AI.ollamaModel).name} runs on this PC with Ollama — free and private. Knows your PC, your preset and everything FrameForge changed.` : `${m ? m.name.split(' —')[0] : AI.model} · Knows your PC, your preset and everything FrameForge changed, and can make changes with your OK.`;
  $('#aiModelSel').innerHTML = AI.models.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  $('#aiModelSel').value = AI.model;
  $('#aiKeyLine').textContent = AI.hasKey ? 'Saved and encrypted on this PC.' : 'Not set. Get one at console.anthropic.com › API keys.';
  $('#aiKeyRemove').classList.toggle('hidden', !AI.hasKey);
  $('#rowAiModel').classList.toggle('hidden', AI.provider !== 'claude');
  $('#rowAiKey').classList.toggle('hidden', AI.provider !== 'claude');
  $('#rowOllama').classList.toggle('hidden', AI.provider !== 'ollama');
}

async function loadChatHistory() {
  const h = await ff.ai.history();
  $('#chatLog').innerHTML = '';
  h.forEach((m) => addBubble(m.role, m.text, '', m.id));
  $('#chatEmpty').classList.toggle('hidden', h.length > 0);
}

async function sendChat(text) {
  const t = String(text || '').trim();
  if (!t || aiBusy || aiUninstalling || chatChanging || pendingUserBubble) return;
  $('#chatIn').value = '';
  autoGrow();
  setAiBusy(true);
  pendingUserBubble = addBubble('user', t);
  try {
    const r = await ff.ai.send(t);
    if (r && (r.busy || r.empty)) {
      pendingUserBubble.closest('.user-message').remove();
      toast(r.busy ? 'The AI is already replying.' : 'Write a message first.');
    }
  } catch (err) {
    pendingUserBubble.closest('.user-message').remove();
    toast(`Couldn’t send the message: ${err.message || err}`, 5000);
  } finally {
    pendingUserBubble = null;
    setAiBusy(false);
  }
}

ff.ai.onEvent((ev) => {
  if (ev.type === 'start') {
    if (pendingUserBubble && ev.messageId) pendingUserBubble.closest('.user-message').dataset.messageId = ev.messageId;
    setAiBusy(true);
    liveText = '';
    liveBubble = addBubble('assistant', '');
    liveBubble.innerHTML = '<span class="cursor"></span>';
  } else if (ev.type === 'text') {
    if (!liveBubble) liveBubble = addBubble('assistant', '');
    liveText += ev.text;
    liveBubble.innerHTML = md(liveText) + '<span class="cursor"></span>';
    chatScroll();
  } else if (ev.type === 'approval') {
    const card = document.createElement('div');
    card.className = 'approval';
    card.innerHTML = `<span>The AI wants to: <b>${esc(ev.label)}</b></span><button class="ghost small" data-no>Don’t allow</button><button class="primary small" data-yes>Allow</button>`;
    const answer = (ok) => {
      ff.ai.approve(ev.id, ok);
      card.classList.add('answered');
      card.querySelectorAll('button').forEach((b) => b.remove());
      card.querySelector('span').innerHTML += ok ? ' — <b>allowed</b>' : ' — not allowed';
    };
    // Finish the text bubble above the card (no blinking cursor left behind).
    if (liveBubble) {
      if (liveText.trim()) liveBubble.innerHTML = md(liveText);
      else liveBubble.remove();
    }
    card.querySelector('[data-yes]').onclick = () => answer(true);
    card.querySelector('[data-no]').onclick = () => answer(false);
    $('#chatLog').appendChild(card);
    // Keep the answer bubble below the approval card.
    liveBubble = null;
    liveText = '';
    chatScroll();
  } else if (ev.type === 'tool') {
    if (ev.status === 'running') addBubble('action', `${ev.label}…`);
  } else if (['done', 'error', 'stopped'].includes(ev.type)) {
    setAiBusy(false);
    if (liveBubble) {
      if (liveText.trim()) liveBubble.innerHTML = md(liveText);
      else liveBubble.remove();
    }
    liveBubble = null;
    if (ev.type === 'error') addBubble('assistant', ev.message, 'err');
    if (ev.type === 'stopped') addBubble('action', 'Stopped.');
    refreshChanges();
  }
});

function autoGrow() {
  const ta = $('#chatIn');
  ta.style.height = 'auto';
  ta.style.height = Math.min(180, ta.scrollHeight) + 'px';
}
$('#chatIn').addEventListener('input', autoGrow);
$('#chatIn').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendChat($('#chatIn').value);
  }
});
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  sendChat($('#chatIn').value);
});
$('#chatStop').onclick = () => ff.ai.stop();

$('#aiUninstallBtn').onclick = async () => {
  if (aiBusy || aiInstalling || aiUninstalling || !AI || AI.provider !== 'ollama' || !(LOCAL && LOCAL.ready)) return;
  const model = AI.ollamaModel;
  aiUninstalling = true;
  updateUninstallButton();
  $('#chatModelPick').disabled = true;
  $('#chatIn').disabled = true;
  $('#chatSend').disabled = true;
  try {
    const r = await ff.ai.uninstall(model);
    toast(r.message || (r.ok ? 'AI model uninstalled.' : 'Couldn’t uninstall the AI model.'), 5000);
  } catch (err) {
    toast(`Couldn’t uninstall the AI model: ${err.message || err}`, 5000);
  } finally {
    aiUninstalling = false;
    await refreshAi();
  }
};

// One click: FrameForge installs Ollama (if needed), starts it and downloads the chosen model.
const INSTALL_TITLE = { app: 'Installing Ollama (free)…', start: 'Starting Ollama…', model: 'Downloading the AI model…', done: 'Installed', error: 'The install didn’t finish' };
$('#aiInstallBtn').onclick = async () => {
  if (aiInstalling) return;
  aiInstalling = true;
  $('#aiInstallBtn').classList.add('hidden');
  $('#localSetup').classList.add('hidden');
  $('#aiInstallBar').classList.remove('hidden');
  $('#aiInstallCancel').classList.remove('hidden');
  $('#aiInstallTitle').textContent = 'Getting ready…';
  $('#aiInstallText').textContent = '';
  const r = await ff.ai.install(AI.ollamaModel);
  aiInstalling = false;
  $('#aiInstallCancel').classList.add('hidden');
  if (r && r.ok) {
    toast(r.message, 5000);
    setTimeout(() => $('#aiInstallBar').classList.add('hidden'), 2200);
  }
  await refreshAi();
  if (r && !r.ok) $('#aiInstallBtn').textContent = 'Try again';
};
$('#aiInstallCancel').onclick = () => ff.ai.cancelInstall();
ff.ai.onInstall((p) => {
  $('#aiInstallBar').classList.remove('hidden');
  const name = localInfo(p.model).name;
  $('#aiInstallTitle').textContent = p.stage === 'model' ? `Downloading ${name}…` : p.stage === 'done' ? `${name} is installed` : INSTALL_TITLE[p.stage] || 'Installing…';
  const bar = $('#aiInstallBar .bar');
  bar.classList.toggle('indet', p.pct == null && !['done', 'error'].includes(p.stage));
  $('#aiInstallFill').style.width = p.pct == null ? '' : `${Math.round(p.pct * 100)}%`;
  $('#aiInstallText').textContent = p.text || '';
  $('#aiInstallBar').classList.toggle('err', p.stage === 'error');
});
$('#newChatBtn').onclick = async () => {
  if (aiBusy) await ff.ai.stop();
  await ff.ai.clear();
  $('#chatLog').innerHTML = '';
  $('#chatEmpty').classList.remove('hidden');
};
document.addEventListener('click', (e) => {
  const ask = e.target.closest('[data-ask]');
  if (ask) sendChat(ask.dataset.ask);
  const link = e.target.closest('[data-link]');
  if (link) {
    e.preventDefault();
    ff.openLink(link.dataset.link);
  }
});
async function saveKey(input) {
  const v = input.value.trim();
  if (!v) return toast('Paste your API key first.');
  if (!/^sk-ant-/.test(v)) toast('That doesn’t look like a Claude API key (they start with sk-ant-). Saved anyway.');
  await ff.ai.setKey(v);
  input.value = '';
  await refreshAi();
  toast('API key saved and encrypted on this PC.');
}
$('#chatKeySave').onclick = () => saveKey($('#chatKeyIn'));
$('#aiKeySave').onclick = () => saveKey($('#aiKeyIn'));
$('#aiKeyRemove').onclick = async () => {
  await ff.ai.setKey('');
  await refreshAi();
  toast('API key removed.');
};
ff.onPresetChanged(async (st) => {
  S = st;
  renderPresets();
  await refreshProfile();
  renderSettings();
  renderAuto(S.autoMode, INFO && INFO.active);
});

/* ---------- FPS limiter ---------- */
let LIMITER_BUSY = false;
/* Live readings at the top of the FPS tab. The FPS number is fed by the 250 ms stream, the sensors by
   the 1 s telemetry message, so this panel shows the same current numbers as the in-game overlay. */
let limGraphState = FFOverlay.createState();
let limGraphApp = '';
function limiterLiveOpen() {
  const v = $('#view-limiter');
  return !!v && !v.classList.contains('hidden');
}
function updateLimiterLive({ graph = false } = {}) {
  if (!limiterLiveOpen()) return;
  const st = lastStats || {};
  const cfg = S || {};
  const f = st.fpsEnabled && st.fps && Number(st.fps.fps) > 0 ? st.fps : null;
  const hw = !!cfg.tempMonitor;
  const cap = cfg.fpsLimitOn ? Number(cfg.fpsLimit) : 0;
  const live = !!f && f.live !== false;
  const state = !st.fpsEnabled
    ? 'FPS counter is off'
    : f
      ? live ? 'Live frames' : 'Last real reading'
      : st.fpsError ? 'FPS engine needs attention' : st.fpsReady ? 'Waiting for a game' : 'FPS engine not installed';
  txt('#limLiveState', state);
  txt('#limLiveApp', f && f.app ? f.app : st.fpsError ? String(st.fpsError).slice(0, 90) : '');
  const dot = $('#limLiveDot');
  if (dot) dot.className = `lim-live-dot${live ? ' live' : f ? ' stale' : ''}`;
  txt('#limFps', f ? f.fps : null);
  txt('#limFpsSub', f
    ? `1% low ${f.low1} · ${f.frametime != null ? f.frametime : (1000 / f.fps).toFixed(1)} ms average`
    : !st.fpsEnabled ? 'Turn it on below' : st.fpsError ? 'See Home for the reason' : 'Start a game; menus and lobbies count');
  txt('#limFrame', f ? (1000 / f.fps).toFixed(1) : null);
  txt('#limGpuTemp', hw ? st.gpuTemp : null);
  txt('#limCpuTemp', hw ? st.cpuTemp : null);
  cls('#limGpuTemp', hw ? tempClass(st.gpuTemp) : '');
  cls('#limCpuTemp', hw ? tempClass(st.cpuTemp) : '');
  txt('#limGpuSub', hw ? `Load ${st.gpuLoad != null ? st.gpuLoad + '%' : '—'}` : 'Temperatures are off');
  txt('#limCpuSub', hw ? `Load ${st.cpuLoad != null ? st.cpuLoad + '%' : '—'}` : 'Temperatures are off');
  const vram = hw && st.vramUsed != null ? `${(st.vramUsed / 1024).toFixed(st.vramUsed >= 10240 ? 0 : 1)} GB` : null;
  txt('#limVram', vram);
  txt('#limFan', hw ? [st.gpuPower != null ? `${Math.round(st.gpuPower)} W` : '', st.gpuFan != null ? `${Math.round(st.gpuFan)} RPM` : ''].filter(Boolean).join(' · ') || 'No power or fan reading' : '');
  txt('#limCap', cap ? cap : 'Off');
  txt('#limCapSub', !cap ? 'No cap set' : st.capWarning ? 'Above cap — read below' : 'RTSS keeps this in place');
  const warn = st.capWarning || '';
  const warning = $('#limLiveWarn');
  if (warning) {
    warning.textContent = warn;
    warning.classList.toggle('hidden', !warn);
  }
  if (!graph) return;
  const box = $('#limGraph');
  if (!box) return;
  if (!f) {
    limGraphState = FFOverlay.createState();
    limGraphApp = '';
    box.innerHTML = '';
    return;
  }
  const app = String(f.app || '');
  if (app !== limGraphApp) {
    limGraphState = FFOverlay.createState();
    limGraphApp = app;
  }
  FFOverlay.push(limGraphState, { fpsEnabled: true, fps: f });
  box.innerHTML = FFOverlay.html(
    { fpsEnabled: true, fps: f, tempEnabled: false },
    { overlayItems: ['graph'], overlayStyle: 'panel', overlayAccent: '#3fd8ff', overlayOpacity: 0, overlayScale: 100, overlayFont: 'rajdhani', overlayCorner: 'square', overlayMargin: 0 },
    limGraphState
  );
}

function limiterState(sel, text, cls = '') {
  const el = $(sel);
  if (!el) return;
  el.textContent = text;
  el.className = `limiter-state ${cls}`.trim();
}
function limiterNotice(text, kind = '') {
  const el = $('#limiterNotice');
  if (!el) return;
  el.textContent = text || '';
  el.className = `limiter-notice ${kind}`.trim();
  el.classList.toggle('hidden', !text);
}
function renderLimiterRecommendation(rec, wanted) {
  const card = $('#limiterRecCard');
  if (!card) return;
  if (!rec || !rec.fps) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  $('#limiterRecFps').textContent = `${rec.fps} FPS`;
  $('#limiterRecHardware').textContent = [rec.refreshHz ? `${rec.refreshHz} Hz display` : 'Display refresh unknown', rec.gpu].filter(Boolean).join(' · ');
  $('#limiterRecReason').textContent = rec.reason;
  const use = $('#limiterUseRecBtn');
  use.dataset.fps = rec.fps;
  use.disabled = Number(wanted) === Number(rec.fps);
  use.textContent = use.disabled ? 'Recommended in use' : 'Use recommended';
}

async function refreshLimiter() {
  if (!ff.limiter || !ff.limiter.status) return;
  let st;
  try {
    st = await ff.limiter.status();
  } catch {
    limiterState('#limiterInstalled', 'Unknown', 'bad');
    limiterState('#limiterRunning', 'Unknown', 'bad');
    limiterState('#limiterCap', 'Unknown', 'bad');
    limiterState('#limiterProfiles', 'Unknown', 'bad');
    $('#limiterRecCard')?.classList.add('hidden');
    limiterNotice('FrameForge couldn’t read the limiter status. Press Check again.', 'bad');
    const summary = $('#limiterSummary');
    if (summary) summary.textContent = 'FrameForge couldn’t read the limiter status. Press Check again.';
    return;
  }
  const on = !!(st.on ?? (S && S.fpsLimitOn));
  const wanted = Number(st.fps || (S && S.fpsLimit) || 0);
  renderLimiterRecommendation(st.recommendation, wanted);
  const fpsInput = $('#limiterFps');
  if (fpsInput && document.activeElement !== fpsInput) fpsInput.value = wanted;
  const toggle = $('#limiterOn');
  if (toggle && document.activeElement !== toggle) toggle.checked = on;
  const installed = !!st.installed;
  const running = !!st.running;
  const cap = Number(st.limit || 0);
  const active = installed && running && st.enabled === true && cap > 0;

  limiterState('#limiterInstalled', installed ? 'Installed' : 'Not installed', installed ? 'ok' : 'bad');
  limiterState('#limiterRunning', installed ? (running ? 'Running' : 'Not running') : 'Not running', running ? 'ok' : 'bad');
  const installBtn = $('#limiterInstallBtn');
  if (installBtn) {
    installBtn.classList.toggle('hidden', installed);
    installBtn.disabled = LIMITER_BUSY;
    installBtn.textContent = LIMITER_BUSY ? 'Installing RTSS…' : 'Install RTSS automatically';
  }

  let capText = 'Not applied';
  let capCls = 'bad';
  if (!on) {
    capText = 'Off';
    capCls = '';
  } else if (active) {
    capText = `${cap} FPS`;
    capCls = 'ok';
  } else if (installed && cap > 0 && st.enabled === false) {
    capText = `${cap} FPS saved — limiter disabled`;
    capCls = 'warn';
  } else if (installed && cap > 0) {
    capText = `${cap} FPS saved — not active`;
    capCls = 'warn';
  } else if (installed) {
    capText = 'No frame cap set';
    capCls = 'warn';
  }
  limiterState('#limiterCap', capText, capCls);
  const profiles = Number(st.profiles || 0);
  limiterState('#limiterProfiles', !installed ? '—' : profiles ? `${profiles} profile${profiles === 1 ? '' : 's'}` : 'None yet', profiles ? 'ok' : '');

  const badge = $('#limiterBadge');
  if (badge) {
    badge.textContent = active ? 'Active' : on ? 'Setup needed' : 'Off';
    badge.className = `limiter-badge${active ? ' on' : on ? ' warn' : ''}`;
  }
  const title = $('#limiterTitle');
  if (title) title.textContent = active ? `Capped at ${cap} FPS` : on ? 'One cap for everything' : 'A steady frame rate, everywhere';
  const summary = $('#limiterSummary');
  if (summary) summary.textContent = active
    ? `RTSS is applying a ${cap} FPS cap. ${profiles ? `${profiles} game profile${profiles === 1 ? ' is' : 's are'} known and covered unless ${profiles === 1 ? 'it has' : 'they have'} a limit of ${profiles === 1 ? 'its' : 'their'} own.` : 'Every game it can hook is covered.'} Games, menus, launchers and lobbies are covered.`
    : !on
      ? 'Choose the recommended target or type your own, then turn the limiter on. Everything RTSS can hook is capped — not just one game.'
      : !installed
        ? 'RTSS isn’t installed yet. Press Install RTSS automatically below, or just turn the limiter on and FrameForge installs it for you.'
        : !running
          ? 'RTSS is installed but its background helper isn’t running. Press Set up and apply to start it.'
          : st.enabled === false
            ? 'RTSS has its own frame limiter switched off. Press Set up and apply to switch it back on.'
            : cap !== wanted
              ? `Your saved target is ${wanted} FPS. Press Set up and apply to put it back.`
              : 'The cap is saved but not active yet. Press Set up and apply to start it.';
  const hint = $('#limiterHint');
  if (hint) hint.textContent = !installed ? 'Install RTSS first, then turn the limiter on. It downloads from Microsoft’s winget store.' : on ? 'FrameForge checks this again every minute.' : 'Turn the limiter on to get started.';
  const apply = $('#limiterApplyBtn');
  if (apply) {
    apply.disabled = !on || LIMITER_BUSY;
    apply.textContent = LIMITER_BUSY ? 'Applying…' : active ? 'Apply again' : 'Set up and apply';
  }
  updateLimiterLive({ graph: true });
}

$('#limiterRefreshBtn').onclick = async () => {
  const b = $('#limiterRefreshBtn');
  b.disabled = true;
  b.textContent = 'Checking…';
  await refreshLimiter();
  b.disabled = false;
  b.textContent = 'Check again';
};
$('#limiterApplyBtn').onclick = async () => {
  if (LIMITER_BUSY) return;
  LIMITER_BUSY = true;
  await refreshLimiter();
  try {
    const r = await ff.limiter.apply();
    S = await ff.settings();
    renderSettings();
    const done = `FPS cap applied at ${r.limit} FPS.`;
    toast(r.ok ? (r.warning ? `${done} ${r.warning}` : done) : r.message || 'The FPS cap could not be applied.', r.ok && !r.warning ? 4000 : 10000);
  } catch (e) {
    toast(`The FPS cap could not be applied: ${e.message}`, 10000);
  } finally {
    LIMITER_BUSY = false;
    await refreshLimiter();
  }
};
$('#limiterUseRecBtn').onclick = () => {
  const fps = Number($('#limiterUseRecBtn').dataset.fps);
  if (!fps) return;
  const input = $('#limiterFps');
  input.value = fps;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};
$('#limiterInstallBtn').onclick = async () => {
  if (LIMITER_BUSY) return;
  LIMITER_BUSY = true;
  limiterNotice('Downloading and installing RivaTuner Statistics Server (RTSS) — this can take a minute.', '');
  await refreshLimiter();
  try {
    const r = await ff.limiter.install();
    if (r.ok && r.installed !== false) {
      limiterNotice('RTSS is installed. Turn the limiter on, or press Set up and apply, to start the cap.', 'ok');
      toast('RTSS installed. Turn on the FPS limiter to use it.', 6000);
    } else {
      limiterNotice(r.message || 'RTSS could not be installed.', 'bad');
      toast(r.message || 'RTSS could not be installed.', 10000);
    }
  } catch (e) {
    limiterNotice(`RTSS could not be installed: ${e.message}`, 'bad');
    toast(`RTSS could not be installed: ${e.message}`, 10000);
  } finally {
    LIMITER_BUSY = false;
    await refreshLimiter();
  }
};

/* ---------- Linux ---------- */
let LX = null; // the last state the Linux engine reported
let LXC = null; // the last cache scan
let lxBusy = false;
let LXSMOOTH = []; // copy buttons on the Smoothness card, by index

const lxSize = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
};

function renderLinuxRig(rig) {
  if (!rig) return;
  const g = rig.gpu || {};
  const rows = [
    ['Graphics', `${esc(g.name || 'Unknown')}${vendorChip(g.vendor)}<small>${[g.vramGB ? g.vramGB + ' GB VRAM' : '', g.driver ? 'Driver ' + esc(g.driver) : ''].filter(Boolean).join(' · ')}</small>`],
    ['Processor', `${esc((rig.cpu && rig.cpu.name) || 'Unknown')}${vendorChip(rig.cpu && rig.cpu.vendor)}<small>${[rig.cpu && rig.cpu.cores ? rig.cpu.cores + ' cores' : '', rig.cpu && rig.cpu.threads ? rig.cpu.threads + ' threads' : '', rig.cpu && rig.cpu.baseGHz ? rig.cpu.baseGHz + ' GHz' : ''].filter(Boolean).join(' · ')}</small>`],
    ['Memory', `${rig.ramGB} GB<small>${rig.ram && rig.ram.type ? esc(rig.ram.type) : 'System memory'}</small>`],
    ['Display', `${esc((rig.display && rig.display.resolution) || 'Unknown')}<small>${rig.display && rig.display.refreshHz ? rig.display.refreshHz + ' Hz' : 'refresh rate unknown'}</small>`],
    ['System', `${esc(rig.os || 'Linux')}<small>${rig.laptop ? 'Laptop' : 'Desktop'}</small>`],
  ];
  $('#lxRigList').innerHTML = rows.map(([k, v]) => `<div class="rig-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  RIG = rig;
}

function renderLinuxTweaks(L) {
  const items = L.tweaks || [];
  $('#lxTweakCount').textContent = `${items.filter((t) => t.on).length} of ${items.filter((t) => t.available).length} available on`;
  const row = (t) => {
    const risk = t.risk === 'caution' ? `<span class="tag no">${esc(t.riskNote || 'Changes a hardware default')}</span>` : '';
    const missing = t.available ? '' : '<span class="tag">Not on this PC</span>';
    const current = t.available
      ? `${t.on ? (t.byFrameForge ? 'On — set by FrameForge' : 'On — already set on this PC') : 'Off — now'}: ${esc(String(t.value || '').replace(/,/g, ' · ') || 'unknown')}`
      : 'This kernel does not offer this setting here.';
    const rows = (t.rows || []).map((r) => `<li><code>${esc(r.label || r.path)}: ${esc(r.current)} → ${esc(r.value)}</code></li>`).join('');
    return `<div class="lx-tweak ${t.available && !t.on ? 'off-row' : ''}" data-lxrow="${t.id}">
      <div class="set-text">
        <h3>${esc(t.name)}${risk}${missing}</h3>
        <p>${esc(t.desc)}</p>
        <div class="lx-current ${t.on ? '' : 'off'}">${current}</div>
        <details><summary>Exactly what it changes</summary><ul class="ch-exact">${(t.what || []).map((w) => `<li><code>${esc(w)}</code></li>`).join('')}${rows}</ul></details>
      </div>
      <label class="switch"><input type="checkbox" data-lxset="${t.id}" ${t.on ? 'checked' : ''} ${!t.available || lxBusy ? 'disabled' : ''} aria-label="${esc(t.name)}" /><span></span></label>
    </div>`;
  };
  $('#lxTweaks').innerHTML = (L.categories || [])
    .map((c) => {
      const list = items.filter((t) => t.cat === c.id);
      if (!list.length) return '';
      return `<section class="tw-cat"><div class="tw-cat-head"><div><h2>${esc(c.name)}</h2><p>${esc(c.blurb)}</p></div></div>${list.map(row).join('')}</section>`;
    })
    .join('');
}

function renderLinuxChecks(L) {
  const checks = L.checks || [];
  $('#lxChecks').innerHTML = checks
    .map((c, i) => `<div class="lx-check ${c.done ? 'done' : ''}">
      <div class="set-text">
        <h3>${esc(c.title)}</h3>
        <p>${esc(c.body)}</p>
        ${(c.details || []).length ? `<details><summary>Exactly what it changes</summary><ul class="ch-exact">${c.details.map((d) => `<li><code>${esc(d)}</code></li>`).join('')}</ul></details>` : ''}
      </div>
      ${c.fix ? `<button class="primary small" data-lxfix="${esc(c.id)}">${esc(c.action || 'Fix it')}</button>` : c.copy ? `<button class="ghost small" data-lxcopyidx="${i}">${esc(c.action || 'Copy command')}</button>` : ''}
    </div>`)
    .join('');
}

function renderLinuxTools(L) {
  const tools = L.tools || [];
  $('#lxTools').innerHTML = tools.length
    ? tools
        .map((t, i) => `<div class="lx-tool"><span class="t-name">${esc(t.name)}<small>${esc(t.what)}</small></span>${t.installed ? '<span class="ok">Installed</span>' : `<code>${esc(t.install)}</code><button class="ghost small" data-lxtoolidx="${i}">Copy</button>`}</div>`)
        .join('')
    : '<p class="muted">No gaming tools were found on PATH. Install Steam, GameMode or MangoHud and press Refresh.</p>';
}

function renderLinuxSmooth(L) {
  const s = L.session || {};
  const desktop = String(s.desktop || '').toLowerCase();
  const hz = L.rig && L.rig.display && L.rig.display.refreshHz;
  const plan = [];
  if (s.wayland) {
    plan.push({ title: 'Native Wayland session', body: 'FrameForge runs on Wayland here: per-monitor refresh rates, no tearing and no XWayland copy of the desktop. X11-only games still go through XWayland, but everything around them is smooth.' });
  } else {
    plan.push({ title: 'An X11 session is running', body: 'A Wayland session usually gives tear-free fullscreen and variable refresh with fewer dropped frames. At the login screen choose the “Wayland” session, then switch this PC back on here.' });
  }
  if (hz && hz < 100) {
    plan.push({ title: `Your display is running at ${hz} Hz`, body: 'Set the highest refresh rate your monitor supports in the display settings. On most PCs it is the single biggest smoothness gain there is.' });
  } else if (hz) {
    plan.push({ title: `Your display is running at ${hz} Hz`, body: 'Good — a high refresh rate is already active. Turn on variable refresh (Adaptive Sync / FreeSync / G-Sync) in both the monitor and the desktop so the display shows each frame exactly once.' });
  } else {
    plan.push({ title: 'Refresh rate unknown', body: 'FrameForge could not read the current display mode. On Wayland, wlr-randr or the desktop’s own display settings shows it.' });
  }
  if (/kde|plasma/.test(desktop)) {
    plan.push({ title: 'KWin', body: 'System Settings → Display & Monitor → Adaptive Sync = Automatic. Keep “Allow applications to block compositing” on so a fullscreen game drives the display directly.' });
  } else if (/gnome|ubuntu|unity/.test(desktop)) {
    plan.push({
      title: 'GNOME',
      body: 'Variable refresh sits behind an experimental switch. Copy the command, run it, then log out and back in — a VRR-capable monitor is then driven at its own rate.',
      copy: `gsettings set org.gnome.mutter experimental-features "['variable-refresh-rate']"`,
    });
  } else {
    plan.push({ title: 'Variable refresh', body: 'Turn on adaptive sync / variable refresh in both the monitor and the desktop’s display settings, and let fullscreen games bypass the compositor.' });
  }
  plan.push({ title: 'The launch line that makes Steam games feel native', body: 'Put this in a game’s Steam → Properties → Launch Options once GameMode and MangoHud are installed. GameMode adds its own priority layer; MangoHud shows the frame time on screen.', copy: 'gamemoderun mangohud %command%' });
  plan.push({ title: 'Shader caches stay', body: 'FrameForge never deletes Mesa, NVIDIA or Proton shader caches. They are what keeps the first minutes of a level smooth — the Cleaner deliberately leaves them alone.' });
  LXSMOOTH = plan;
  $('#lxSmooth').innerHTML = plan
    .map((p, i) => `<li><div><b>${esc(p.title)}</b><span>${esc(p.body)}</span></div>${p.copy ? `<button class="ghost small" data-lxsmoothidx="${i}">Copy</button>` : ''}</li>`)
    .join('');
}

function renderLinuxCaches() {
  const el = $('#lxCaches');
  if (!LXC) {
    el.innerHTML = '<p class="muted">Press Scan to see what can be freed. Shader caches and game files are never included.</p>';
    return;
  }
  const total = LXC.items.reduce((sum, c) => sum + (c.bytes || 0), 0);
  el.innerHTML = LXC.items
    .map((c) => `<label class="lx-cache"><input type="checkbox" data-lxcache="${esc(c.id)}" ${c.present ? '' : 'disabled'} />
      <span class="set-text"><b>${esc(c.name)}</b><small class="muted">${esc(c.where)}${c.root ? ' · needs administrator rights' : ''}</small></span>
      <span class="num">${c.command ? 'old logs' : c.present ? lxSize(c.bytes) : 'empty'}</span></label>`)
    .join('') + `<p class="muted">${lxSize(total)} can be freed from here. Nothing else is ever touched.</p>`;
  $('#lxCleanCaches').disabled = !LXC.items.some((c) => c.present);
}

const lxChanges = () => CHANGES.filter((e) => e.linux);

function renderLinuxChanges() {
  const list = lxChanges();
  $('#lxChangesEmpty').classList.toggle('hidden', list.length > 0);
  $('#lxUndoAll').classList.toggle('hidden', !list.some((e) => e.undoable));
  $('#lxChanges').innerHTML = list
    .map((e) => `<li class="${e.undoable ? '' : 'oneshot'}">
      <div class="ch-top"><b>${esc(e.name)}</b><span class="ch-meta">${when(e.at)}</span>${e.undoable ? '<span class="ch-state active">Still active</span>' : '<span class="ch-state once">Done once</span>'}</div>
      <p>${esc(e.summary)}</p>
      ${e.details && e.details.length ? `<details><summary>Exact changes (${e.details.length})</summary><ul class="ch-exact">${e.details.map((d) => `<li><code>${esc(d)}</code></li>`).join('')}</ul></details>` : ''}
    </li>`)
    .join('');
}

function showLinuxBooster(b) {
  if (!b || !$('#lxBoosterSwitch')) return;
  const sw = $('#lxBoosterSwitch');
  if (Date.now() > boosterHold && sw.checked !== !!b.enabled) sw.checked = !!b.enabled;
  const on = sw.checked;
  cls('#lxBooster', `booster${on ? ' on' : ''}${on && b.active ? ' live' : ''}`);
  let msg;
  if (!on) msg = 'Off. Turn it on and the game you play keeps the CPU.';
  else if (!b.active) msg = 'Ready. It checks for a game every few seconds and only changes priorities once one runs.';
  else msg = `Boosting ${b.game}: ${b.slowed || 0} background app${b.slowed === 1 ? '' : 's'} moved to the idle class. Its normal priority comes back when the game closes.`;
  txt('#lxBoosterState', msg);
  txt('#lxBoostLine', on ? (b.active ? 'Boosting ' + b.game : 'Ready') : 'Off');
}

function renderLinuxStats(s) {
  if (!INFO || !INFO.linux || !$('#lxTelemetry')) return;
  txt('#lxCpuT', s.cpuTemp);
  txt('#lxGpuT', s.gpuTemp);
  cls('#lxCpuT', s.cpuTemp != null ? tempClass(s.cpuTemp) : '');
  cls('#lxGpuT', s.gpuTemp != null ? tempClass(s.gpuTemp) : '');
  fill('#lxCpuBar', s.cpuTemp);
  fill('#lxGpuBar', s.gpuTemp);
  fill('#lxCpuLBar', s.cpuLoad);
  fill('#lxGpuLBar', s.gpuLoad);
  txt('#lxCpuL', s.cpuLoad != null ? s.cpuLoad + '%' : null);
  txt('#lxGpuL', s.gpuLoad != null ? s.gpuLoad + '%' : null);
  txt('#lxRam', s.ramTotal ? `${s.ramUsed} / ${s.ramTotal} GB` : null);
  fill('#lxRamBar', s.ramTotal ? (s.ramUsed / s.ramTotal) * 100 : 0);
  const src = s.sources || {};
  txt('#lxCpuSrc', src.cpuTemp ? `From ${src.cpuTemp}` : 'No CPU temperature sensor');
  txt('#lxGpuSrc', src.gpuTemp ? `From ${src.gpuTemp}` : 'No GPU temperature sensor');
  if (s.boost) {
    showLinuxBooster(s.boost);
    txt('#lxBoostLine', s.boost.active ? `Boosting ${s.boost.game}` : s.boost.enabled ? 'Ready' : 'Off');
  }
}

function renderLinuxState(L) {
  if (!L) return;
  LX = L;
  INFO.active = L.active;
  $('#lxActive').textContent = String(L.active);
  const rights = L.rights;
  const state = $('#lxState');
  if (rights === 'none') {
    state.textContent = 'Read-only: no administrator prompt is available. Install polkit (pkexec) or start FrameForge with sudo, then press Refresh.';
  } else if (L.active && L.active >= L.available) {
    state.textContent = `All ${L.available} settings this PC offers are applied. ${L.auto ? 'Auto Mode is on — they stay until you undo them.' : 'Auto Mode is off — they stay until you undo them.'}`;
  } else if (L.active) {
    state.textContent = `${L.active} of ${L.available} available tweaks are on. ${L.auto ? 'Auto Mode is on; Optimize checks and applies the rest.' : 'Auto Mode is off — the changes stay until you undo them.'}`;
  } else {
    state.textContent = 'Nothing changed yet. “Optimize for gaming” turns on every recommended tweak in one go.';
  }
  const rightsLine = { root: 'Running with administrator rights.', pkexec: 'Ready — one password prompt applies everything.', sudo: 'Ready — passwordless sudo is set up.', none: 'No way to get administrator rights was found.' }[rights] || '';
  if (rightsLine) state.textContent += ` ${rightsLine}`;
  // The Restart PC button appears after Optimize has run (Auto Mode on and at least one setting applied).
  // A restart is optional — the values are live now — but it gives firmware and drivers a clean start, and
  // Auto Mode puts the tuning back when FrameForge next opens.
  const done = !!(L.auto && L.active > 0);
  const restart = $('#lxRestart');
  if (restart) {
    restart.classList.toggle('hidden', !done);
    restart.disabled = lxBusy;
    restart.title = !done
      ? ''
      : L.active >= L.available
        ? 'Restart when convenient. The values are already live; FrameForge re-applies them at sign-in when Auto Mode and “Put the tuning back after a reboot” are on.'
        : `${L.active} of ${L.available} settings are on; some optional device values were refused. Restart when convenient — the rest is already live.`;
  }
  renderLinuxRig(L.rig);
  renderLinuxTweaks(L);
  renderLinuxChecks(L);
  renderLinuxTools(L);
  renderLinuxSmooth(L);
  const s = L.session || {};
  const sessionBits = [s.distro, s.desktop, s.wayland ? 'Wayland' : 'X11', s.kernel ? `Linux ${s.kernel}` : ''].filter(Boolean);
  $('#lxSession').textContent = [...new Set(sessionBits)].join(' · ');
  renderLinuxChanges();
}

async function refreshLinux() {
  if (!INFO || !INFO.linux) return null;
  const L = await ff.linux.state();
  if (L) renderLinuxState(L);
  return L;
}

function lxStep(e) {
  const log = $('#lxLog');
  if (!log || !e) return;
  const line = document.createElement('div');
  line.className = e.status === 'done' ? 'ok' : e.status === 'warn' || e.status === 'error' ? 'warn' : '';
  line.textContent = `${e.name || ''}${e.message ? ` — ${e.message}` : ''}`;
  log.append(line);
  while (log.children.length > 6) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
}

function lxShowScript(script) {
  const log = $('#lxLog');
  if (!log || !script) return;
  const box = document.createElement('details');
  box.className = 'lx-script';
  const summary = document.createElement('summary');
  summary.textContent = 'Show the commands (copy and run them in a terminal)';
  const pre = document.createElement('pre');
  pre.textContent = script;
  const copy = document.createElement('button');
  copy.className = 'ghost small';
  copy.textContent = 'Copy commands';
  copy.onclick = () => ff.linux.copy(script).then(() => toast('Commands copied — paste them in a terminal.'));
  box.append(summary, pre, copy);
  log.append(box);
  log.scrollTop = log.scrollHeight;
}

function lxAskUndo() {
  const n = lxChanges().filter((e) => e.undoable).length;
  if (!n) return void ff.linux.auto(false);
  $('#offTitle').textContent = 'Undo all Linux changes?';
  $('#offText').textContent = `This puts all ${n} value${n === 1 ? '' : 's'} FrameForge changed back exactly as ${n === 1 ? 'it was' : 'they were'}. One password prompt covers all of them.`;
  $('#offKeep').classList.add('hidden');
  $('#offModal').classList.remove('hidden');
}

async function lxRunAuto(on) {
  if (lxBusy) return;
  lxBusy = true;
  if ($('#lxLog')) $('#lxLog').innerHTML = '';
  const opt = $('#lxOptimize');
  const undo = $('#lxUndo');
  const restart = $('#lxRestart');
  if (opt) opt.disabled = true;
  if (undo) undo.disabled = true;
  if (restart) restart.disabled = true;
  lxStep({ name: on ? 'Asking for permission…' : 'Putting everything back…', status: 'running', message: '' });
  try {
    const r = await ff.linux.auto(on);
    if (r && r.ok) lxStep({ name: on ? 'Optimized' : 'Undone', status: 'done', message: r.message });
    else lxStep({ name: 'Could not finish', status: 'warn', message: (r && r.message) || 'Unknown error.' });
    if (r && r.script) lxShowScript(r.script);
    if (r && r.message) toast(r.message, 7000);
  } catch (e) {
    lxStep({ name: 'Could not finish', status: 'warn', message: String(e.message || e) });
  } finally {
    lxBusy = false;
    if (opt) opt.disabled = false;
    if (undo) undo.disabled = false;
    if (restart) restart.disabled = false;
    await refreshLinux();
    await refreshChanges();
    renderSettings();
  }
}

async function lxSet(id, on) {
  if (lxBusy) return;
  const t = LX && LX.tweaks.find((x) => x.id === id);
  lxBusy = true;
  lxStep({ name: t ? t.name : 'Tweak', status: 'running', message: on ? 'Asking for permission…' : 'Putting the old value back…' });
  try {
    const r = await ff.linux.set(id, on);
    if (r && r.state) renderLinuxState(r.state);
    if (r && r.script) lxShowScript(r.script);
    if (!r || !r.ok) {
      lxStep({ name: t ? t.name : 'Tweak', status: 'warn', message: (r && r.message) || 'That change did not go through.' });
      toast((r && r.message) || 'That change did not go through.', 9000);
    } else {
      lxStep({ name: t ? t.name : 'Tweak', status: 'done', message: on ? 'On.' : 'Back how it was.' });
      toast(`${t ? t.name : 'Tweak'} ${on ? 'is on.' : 'is back how it was.'}`, 4000);
    }
  } finally {
    lxBusy = false;
    if (LX) renderLinuxTweaks(LX);
    await refreshChanges();
  }
}

async function lxRunCheck(id) {
  if (lxBusy) return;
  lxBusy = true;
  try {
    const r = await ff.linux.check(id);
    if (r && r.state) renderLinuxState(r.state);
    if (r && r.script) lxShowScript(r.script);
    toast((r && r.message) || (r && r.ok ? 'Fixed.' : 'Could not fix that.'), r && r.ok ? 5000 : 9000);
  } finally {
    lxBusy = false;
    await refreshLinux();
    await refreshChanges();
  }
}

async function lxScanCaches() {
  if (!INFO || !INFO.linux) return;
  $('#lxCaches').innerHTML = '<p class="muted">Measuring caches…</p>';
  LXC = await ff.linux.caches();
  renderLinuxCaches();
}

async function lxCleanCaches() {
  const ids = $$('#lxCaches [data-lxcache]:checked').map((i) => i.dataset.lxcache);
  if (!ids.length) return void toast('Tick what you want to clean first.');
  if (!confirm(`Free the space used by ${ids.length} cache group${ids.length === 1 ? '' : 's'}? Game files and shader caches are never touched.`)) return;
  $('#lxCleanCaches').disabled = true;
  const r = await ff.linux.clean(ids);
  toast((r && r.message) || 'Cleaned.', 6000);
  await lxScanCaches();
}

function initLinuxPage() {
  $('#lxOptimize').onclick = () => lxRunAuto(true);
  $('#lxRestart').onclick = () => {
    if (lxBusy) return void toast('Wait for the current change to finish before restarting.');
    ff.restartPc();
  };
  $('#lxUndo').onclick = lxAskUndo;
  $('#lxUndoAll').onclick = lxAskUndo;
  $('#lxRefresh').onclick = () => refreshLinux();
  $('#lxRescan').onclick = async () => {
    $('#lxRigList').innerHTML = '<div class="skeleton">Scanning this PC…</div>';
    const r = await ff.scan();
    if (r) renderLinuxRig(r);
    await refreshLinux();
  };
  $('#lxBoosterSwitch').addEventListener('change', async (e) => {
    boosterHold = Date.now() + 2500;
    const r = await ff.linux.boost(e.target.checked);
    showLinuxBooster({ ...r, enabled: e.target.checked });
    toast(e.target.checked ? 'Game Booster is on — it costs nothing until a game runs.' : 'Game Booster is off. Everything it moved is back to normal.');
  });
  $('#lxScanCaches').onclick = () => lxScanCaches();
  $('#lxCleanCaches').onclick = () => lxCleanCaches();
  $('#lxShowCaches').onclick = () => $('#lxCachePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.addEventListener('change', (e) => {
    const sw = e.target.closest('[data-lxset]');
    if (sw) lxSet(sw.dataset.lxset, sw.checked);
  });
  $('#view-linux').addEventListener('click', (e) => {
    const fix = e.target.closest('[data-lxfix]');
    if (fix) return void lxRunCheck(fix.dataset.lxfix);
    const copy = e.target.closest('[data-lxcopyidx]');
    if (copy && LX) return void ff.linux.copy(LX.checks[Number(copy.dataset.lxcopyidx)].copy).then(() => toast('Command copied — paste it in a terminal.'));
    const tool = e.target.closest('[data-lxtoolidx]');
    if (tool && LX) return void ff.linux.copy(LX.tools[Number(tool.dataset.lxtoolidx)].install).then(() => toast('Install command copied.'));
    const smooth = e.target.closest('[data-lxsmoothidx]');
    if (smooth) return void ff.linux.copy(LXSMOOTH[Number(smooth.dataset.lxsmoothidx)].copy).then(() => toast('Copied — paste it where it belongs.'));
  });
  ff.linux.onState((L) => renderLinuxState(L));
  ff.onStep((s) => lxStep(s));
  $('#lxGameNamesSave').onclick = async () => {
    const names = $('#lxGameNames').value.split(',').map((s) => s.trim().toLowerCase().replace(/\.exe$/, '')).filter(Boolean).slice(0, 40);
    S = await ff.setSettings({ linuxGameNames: names });
    toast(names.length ? `FrameForge will treat ${names.length} extra process${names.length === 1 ? '' : 'es'} as games.` : 'Extra game names cleared.');
  };
}

/* ---------- Settings ---------- */
function renderSettings() {
  if (!S) return;
  $$('[data-key]').forEach((el) => {
    const k = el.dataset.key;
    if (el.type === 'checkbox') el.checked = !!S[k];
    else el.value = S[k];
  });
  const reasons = PROFILE ? PROFILE.reasons : {};
  const rec = PROFILE ? PROFILE.recommended : {};
  $('#tweakRows').innerHTML = TWEAKS.map((t) => {
    const why = reasons[t.id];
    return `<div class="set-row">
      <div class="set-text">
        <h3>${esc(t.name)}${t.admin ? '<span class="tag admin">Needs admin</span>' : ''}${t.reboot ? '<span class="tag reboot">Restart to finish</span>' : ''}${rec[t.id] ? '<span class="tag rec">In your preset</span>' : ''}</h3>
        <p>${esc(t.desc)}</p>
        ${why && S.smartProfile ? `<p class="why ${rec[t.id] ? '' : 'no'}">${esc(why)}</p>` : ''}
      </div>
      <label class="switch"><input type="checkbox" data-tweak="${t.id}" ${S.tweaks[t.id] ? 'checked' : ''} aria-label="${esc(t.name)}" /><span></span></label>
    </div>`;
  }).join('');
  $('#resetProfileBtn').classList.toggle('hidden', !S.tweaksCustomized);
  if (INFO && INFO.linux) {
    if ($('#lxGameNames') && document.activeElement !== $('#lxGameNames')) $('#lxGameNames').value = (S.linuxGameNames || []).join(', ');
    return; // the Windows tool rows and overlay studio do not exist on Linux
  }
  renderTools();
  renderOverlayStudio();
}

async function renderTools() {
  const st = await ff.toolStatus();
  const rows = [
    ['presentmon', 'PresentMon by Intel', 'FPS counter'],
    ['lhm', 'LibreHardwareMonitor', 'Temperatures'],
  ];
  $('#toolRows').innerHTML = rows
    .map(([id, name, what]) => `<div class="tool-row"><span class="t-name">${name} <span class="muted">· ${what}</span></span>${st[id] ? '<span class="t-state ok">Installed</span>' : `<button class="ghost small" data-install="${id}">Download</button>`}</div>`)
    .join('');
}

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.tweak) {
    S = await ff.setSettings({ tweaks: { [el.dataset.tweak]: el.checked } });
    $('#resetProfileBtn').classList.remove('hidden');
    return;
  }
  const k = el.dataset.key;
  if (!k) return;
  if (k === 'overclock' && el.checked) {
    el.checked = false;
    $('#ocModal').classList.remove('hidden');
    return;
  }
  if (k === 'fpsLimitOn' && el.checked) toast('Setting up the FPS limiter… the first time this installs RTSS, which can take a minute.', 6000);
  S = await ff.setSettings({ [k]: el.type === 'checkbox' ? el.checked : el.value });
  if (k === 'windowsPerformanceMode' && S && !S._error) {
    el.checked = !!S.windowsPerformanceMode;
    const warning = S._warning;
    delete S._warning;
    const message = S.windowsPerformanceMode ? 'Windows performance mode is on. Sensor readings refresh every 3 seconds with less background work.' : 'Windows performance mode is off. Sensor readings refresh every second.';
    toast(warning ? `${message} ${warning}` : message, warning ? 8000 : 3500);
  }
  if (k === 'fpsLimitOn' || k === 'fpsLimit') {
    if (S && !S._error) {
      limiterNotice('');
      if (k === 'fpsLimitOn') toast(S.fpsLimitOn ? `Games, menus and lobbies are now capped at ${S.fpsLimit} FPS.` : 'FPS limiter off.');
      else toast(S.fpsLimitOn ? `FPS cap changed to ${S.fpsLimit}.` : `Target set to ${S.fpsLimit} FPS. Turn the limiter on to use it.`);
    }
    await refreshLimiter();
  }
  if (k === 'autoCheckUpdates') {
    if (S.autoCheckUpdates) maybeShowUpdate(await ff.updateState());
    toast(S.autoCheckUpdates ? 'Auto update is on. New versions will show a popup while you use FrameForge.' : 'Auto update is off. You can still check for updates manually.');
  }
  if (S && S._error) {
    // The change didn't fully work (Windows refused it, or the shortcut is taken): say so, and show the real state.
    if (k === 'fpsLimitOn' || k === 'fpsLimit') limiterNotice(S._error, 'bad');
    toast(S._error, 8000);
    delete S._error;
    renderSettings();
  }
  if (['fpsCounter', 'tempMonitor', 'fpsLimitOn', 'fpsLimit'].includes(k)) renderOverlayStudio(); // the preview shows what these switch on
  if (['aiProvider', 'aiModel', 'ollamaModel'].includes(k)) refreshAi();
  if (k === 'autoFix' || k === 'autoRestart') {
    renderSettings(); // the same switch is in Fix mode and in Settings
    refreshFix();
    if (k === 'autoFix' && el.checked) ff.fix.background();
  }
  if (k === 'cttPreset' && el.value === 'Advanced') toast('Advanced removes OneDrive, Widgets and Windows AI features. Use the restore point if you want them back.', 6000);
  if (k === 'smartProfile' || k === 'overclock') {
    if (k === 'smartProfile' && el.checked) S = await ff.resetProfile();
    await refreshProfile();
    renderSettings();
  }
  if (k === 'overclock' && S.autoMode) toast('Turn Auto Mode off and on again to undo the overclock now.');
});

$('#openCttBtn').onclick = async () => {
  const b = $('#openCttBtn');
  b.disabled = true;
  b.textContent = 'Opening…';
  const r = await ff.openCtt();
  toast(r.ok ? 'Chris Titus’s Windows Utility is opening in its own window.' : `Couldn’t open it: ${r.message}`);
  b.disabled = false;
  b.textContent = 'Open Chris Titus tool';
};
$('#ocNo').onclick = () => $('#ocModal').classList.add('hidden');
$('#ocYes').onclick = async () => {
  $('#ocModal').classList.add('hidden');
  S = await ff.setSettings({ overclock: true });
  renderSettings();
  await refreshProfile();
  toast(S.autoMode ? 'Overclocking on. Turn Auto Mode off and on to apply it now.' : 'Overclocking on. It runs next time you turn on Auto Mode.');
};

$('#resetProfileBtn').onclick = async () => {
  S = await ff.resetProfile();
  renderSettings();
  toast('Boosts reset to what fits this PC best.');
};

/* ---------- Updates ---------- */
let updDismissed = null;
let updState = null;
let updDisplayedVersion = null;
let updManualCheck = false;
const updAnnounced = new Set();
function maybeShowUpdate(u = updState) {
  if (!S || !S.autoCheckUpdates || !u || !u.version || !['available', 'downloading', 'ready'].includes(u.status)) return;
  if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
  if (updDismissed === u.version || updAnnounced.has(u.version)) return;
  showUpdate(u);
}
function receiveUpdate(u) {
  updState = u;
  updLine(u);
  updSide(u);
  if (['available', 'downloading', 'ready'].includes(u.status)) {
    if (updManualCheck || (!$('#updModal').classList.contains('hidden') && updDisplayedVersion === u.version)) {
      updManualCheck = false;
      showUpdate(u);
    } else maybeShowUpdate(u);
  } else if (['latest', 'error', 'dev', 'unconfigured'].includes(u.status)) updManualCheck = false;
}
window.addEventListener('focus', () => maybeShowUpdate());
document.addEventListener('visibilitychange', () => maybeShowUpdate());
function updLine(u) {
  const map = {
    idle: 'Not checked yet.',
    checking: 'Checking for updates…',
    latest: 'You have the latest version.',
    available: `Version ${u.version} is available.`,
    downloading: `Downloading update… ${u.progress}%`,
    ready: `Version ${u.version} is downloaded. Restart to install.`,
    error: u.error || 'Couldn’t check for updates.',
    dev: u.error,
    unconfigured: 'Set where updates come from above, then check.',
  };
  $('#updLine').textContent = map[u.status] || '';
  $('#updCard').classList.toggle('has-update', ['available', 'downloading', 'ready'].includes(u.status));
  const btn = $('#checkUpdBtn');
  btn.textContent = u.status === 'ready' ? 'Update now' : u.status === 'available' ? 'Download update' : u.status === 'checking' ? 'Checking…' : 'Check for updates';
  btn.disabled = u.status === 'checking' || u.status === 'downloading';
  $('#updSourceLine').textContent = u.source ? `Checking ${u.source}` : u.status === 'dev' ? '' : 'No update source set yet.';
  if (u.source && document.activeElement !== $('#updSource') && !$('#updSource').value) $('#updSource').value = u.source.replace(/^github\.com\//, '');
}
function showUpdate(u) {
  if (!u || !u.version) return;
  updDisplayedVersion = u.version;
  updAnnounced.add(u.version);
  $('#updModal').classList.remove('hidden');
  $('#updBadge').textContent = u.current ? `${u.current} → ${u.version}` : 'New';
  $('#updTitle').textContent = u.status === 'ready' ? `FrameForge ${u.version} is ready` : `FrameForge ${u.version} is out`;
  $('#updText').textContent = u.status === 'ready' ? 'Downloaded and checked. FrameForge closes, updates itself in about 10 seconds and reopens — no installer to click through. Your settings and changes list stay as they are.' : u.status === 'downloading' ? 'Downloading the update…' : 'Get the newest boosts and fixes. Your settings stay as they are.';
  const notes = $('#updNotes');
  notes.innerHTML = u.notes ? md(u.notes) : '';
  notes.classList.toggle('hidden', !u.notes);
  let later = $('#updModal .upd-later-note');
  if (!later) {
    later = document.createElement('p');
    later.className = 'upd-later-note';
    $('#updModal .modal-actions').before(later);
  }
  later.textContent = u.status === 'ready' ? 'Not now? It installs by itself the next time you quit FrameForge.' : 'It downloads in the background — you can keep using FrameForge.';
  $('#updProg').classList.toggle('hidden', u.status !== 'downloading');
  $('#updProg i').style.width = (u.progress || 0) + '%';
  const go = $('#updGo');
  go.disabled = u.status === 'downloading';
  go.textContent = u.status === 'ready' ? 'Update now' : u.status === 'downloading' ? 'Downloading…' : 'Update now';
}
function updSide(u) {
  const b = $('#sideUpdate');
  const show = ['ready', 'available', 'downloading'].includes(u.status);
  b.classList.toggle('hidden', !show);
  b.textContent = u.status === 'ready' ? `Update ${u.version} ready — install` : u.status === 'downloading' ? `Downloading ${u.version}… ${u.progress || 0}%` : `Update ${u.version} available`;
}
$('#sideUpdate').onclick = async () => showUpdate(await ff.updateState());
ff.onUpdate(receiveUpdate);
$('#updGo').onclick = async () => {
  const u = await ff.updateState();
  if (u.status === 'ready') ff.installUpdate();
  else ff.downloadUpdate();
};
$('#updLater').onclick = () => {
  updDismissed = updDisplayedVersion;
  $('#updModal').classList.add('hidden');
};
$('#updSourceSave').onclick = async () => {
  const st = await ff.setUpdateSource($('#updSource').value);
  if (st) updLine(st);
  toast(st && st.source ? `Updates now come from ${st.source}.` : st && st.status === 'dev' ? 'Saved. Updates work in the installed version.' : 'That doesn’t look like username/repo or an https link.');
};
$('#checkUpdBtn').onclick = async () => {
  updDismissed = null;
  const u = await ff.updateState();
  if (u && u.status === 'ready') return ff.installUpdate();
  if (u && u.status === 'available') {
    showUpdate(u);
    return ff.downloadUpdate();
  }
  updManualCheck = true;
  ff.checkUpdate();
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $$('.modal').forEach((m) => m.classList.add('hidden'));
});

/* ---------- Virus scan ---------- */
let SCAN = null;
let RES = null; // last results (with items)
let CHOICE = {}; // item id -> action
let applying = false;
let FILTER = 'all'; // results list filter
const RES_FILTERS = [
  ['all', 'All', () => true],
  ['todo', 'Needs your choice', (i) => i.status === 'active' && !i.done && ['real', 'unsure', 'pua', 'test'].includes(i.verdict)],
  ['threats', 'Threats', (i) => ['real', 'unsure'].includes(i.verdict)],
  ['unwanted', 'Unwanted, not viruses', (i) => i.verdict === 'pua'],
  ['fp', 'False alarms', (i) => i.verdict === 'fp'],
];
const VLABEL = { real: 'Real virus', unsure: 'Check this', pua: 'Not a virus', fp: 'False alarm', test: 'Test file' };
const ALABEL = { quarantine: 'Quarantine', delete: 'Delete', keep: 'Keep', allow: 'Keep & allow', keepq: 'Leave in quarantine', restore: 'Restore' };
const STLABEL = { active: 'On the disk', quarantined: 'In Defender’s quarantine', removed: 'Already removed by Defender', gone: 'No longer on the disk', allowed: 'Allowed', ffquarantined: 'Quarantined by FrameForge', deleted: 'Deleted' };
const mins = (sec) => {
  if (sec == null) return '—';
  if (sec < 60) return `${Math.max(1, Math.round(sec))} s`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
const sizeStr = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : b ? `${Math.max(1, Math.round(b / 1024))} KB` : '—');
const SCANNAME = { quick: 'Quick scan', full: 'Full scan', custom: 'Custom scan' };
const LOOKUP_TEXT = { notlisted: 'not listed', off: 'turned off in Settings', failed: 'couldn’t be reached (offline?)', nohash: 'not checked' };

async function refreshScan(refresh = false) {
  SCAN = await ff.scan.info({ refresh });
  const e = SCAN.engine || {};
  const line = $('#engineLine');
  line.classList.toggle('ok', !!e.available);
  line.classList.toggle('bad', !e.available);
  $('#engineText').textContent = e.available
    ? `Microsoft Defender engine ${e.engine || ''}${e.sigVersion ? ` · virus definitions ${e.sigVersion}` : ''}${e.sigAgeHours != null ? ` (updated ${e.sigAgeHours < 1 ? 'less than an hour' : `${e.sigAgeHours} h`} ago)` : ''} · real-time protection ${e.rtp ? 'on' : 'OFF'}`
    : e.reason || 'Microsoft Defender isn’t available.';
  const est = SCAN.estimates || {};
  $('#estQuick').textContent = `about ${mins(est.quick && est.quick.sec)}${est.quick && est.quick.learned ? '' : ''}`;
  $('#estFull').textContent = `about ${mins(est.full && est.full.sec)}`;
  $('#estFull').title = est.full ? `${est.full.learned ? 'Based on your last full scan' : `Estimated from ${est.full.gb} GB used (about ${est.full.files.toLocaleString()} files)`} — the exact time left shows once the files are counted.` : '';
  $('#scanCards').classList.toggle('busy', !!SCAN.running || !e.available);
  $('#scanResultsBtn').classList.toggle('hidden', !SCAN.last);
  // Everything found on this PC so far (FrameForge scans + Defender's history)
  const t = SCAN.totals || {};
  $('#totCounts').innerHTML = cnt(t.all, 'detections in total');
  $('#totGrid').innerHTML = [
    ['real', t.real || 0, 'real viruses'],
    ['unsure', t.unsure || 0, 'need a check'],
    ['pua', t.pua || 0, 'not viruses'],
    ['fp', t.fp || 0, 'false alarms'],
    ['test', t.test || 0, 'test files'],
  ]
    .map(([c, n, l]) => `<div class="tot ${c}"><b>${n}</b><span>${l}</span></div>`)
    .join('');
  // Windows protection
  const checks = SCAN.checks || [];
  const bad = checks.filter((c) => ['big', 'medium'].includes(c.level));
  $('#secCounts').innerHTML = bad.length ? cnt(bad.length, bad.length === 1 ? 'problem' : 'problems', 'warn') : '<span class="cnt on"><b>✓</b>all good</span>';
  $('#secList').innerHTML = checks
    .map((c) => `<div class="sec ${c.level}"><div><b>${esc(c.title)}</b><p>${esc(c.body || '')}</p>${(c.details || []).map((d) => `<code>${esc(d)}</code>`).join('')}</div>${c.fix ? `<button class="${c.level === 'big' ? 'primary' : 'ghost'} small" data-secfix="${esc(c.id)}">${esc(c.fixLabel)}</button>` : ''}</div>`)
    .join('') || '<p class="muted">Checking…</p>';
  // Quarantine
  const qs = SCAN.quarantine || [];
  $('#qCounts').innerHTML = cnt(qs.length, qs.length === 1 ? 'file' : 'files');
  $('#qList').innerHTML = qs.length
    ? qs.map((x) => `<div class="q-item"><div><b>${esc(x.threat)}</b><code>${esc(x.file)}</code></div><span class="muted">${new Date(x.at).toLocaleDateString()}</span><button class="ghost small" data-qrestore="${esc(x.id)}">Restore</button><button class="ghost small stop" data-qdelete="${esc(x.id)}">Delete for good</button></div>`).join('')
    : '<p class="muted">Nothing in FrameForge’s quarantine. Quarantined files are stored encoded in a folder only Windows and administrators can open, so they can’t run.</p>';
  renderHistory(SCAN.history || []);
  if (SCAN.running) showScanRun(SCAN.running);
  else hideScanRun();
  const open = SCAN.last ? SCAN.last.open : 0;
  const badge = $('#scanBadge');
  if (badge) { badge.textContent = open; badge.classList.toggle('hidden', !open); }
  renderProtBanner();
  loadDrives();
}

const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};

/** One look at how safe this PC is: engine, Windows protection checks, open detections, how old the last scan is. */
function renderProtBanner() {
  const e = SCAN.engine || {};
  const checks = SCAN.checks || [];
  const big = checks.filter((c) => c.level === 'big');
  const med = checks.filter((c) => c.level === 'medium');
  const open = SCAN.last ? SCAN.last.open : 0;
  const lastAt = Math.max(SCAN.lastScanAt || 0, e.lastQuick ? Date.parse(e.lastQuick.at) || 0 : 0, e.lastFull ? Date.parse(e.lastFull.at) || 0 : 0); // FrameForge's scans and Defender's own
  const otherAv = (e.otherAv || []).find((a) => a.on);
  let st = 'ok';
  let icon = '✓';
  let title = 'Your PC is protected';
  let action = null;
  const notes = [];
  if (!e.available && !otherAv) {
    st = 'bad';
    icon = '!';
    title = 'Nothing is protecting this PC';
    notes.push(e.reason || 'Microsoft Defender isn’t available.');
  } else if (!e.available) {
    st = 'ok';
    title = `${otherAv.name} is protecting this PC`;
    notes.push('FrameForge can’t scan with Defender’s engine while another antivirus is in charge.');
  } else if (open) {
    st = 'bad';
    icon = '!';
    title = `${open} detection${open === 1 ? '' : 's'} need${open === 1 ? 's' : ''} your decision`;
    action = { label: 'Choose what to do', run: () => openResults() };
  } else if (big.length) {
    st = 'bad';
    icon = '!';
    title = `Windows protection has ${big.length} problem${big.length === 1 ? '' : 's'}`;
    notes.push(big.map((c) => c.title).slice(0, 2).join(' · '));
    action = { label: 'Show them', run: () => $('#secList').scrollIntoView({ behavior: 'smooth', block: 'start' }) };
  } else if (med.length) {
    st = 'warn';
    icon = '!';
    title = `Protection is good, with ${med.length} thing${med.length === 1 ? '' : 's'} to improve`;
    notes.push(med.map((c) => c.title).slice(0, 2).join(' · '));
    action = { label: 'Show them', run: () => $('#secList').scrollIntoView({ behavior: 'smooth', block: 'start' }) };
  } else if (!lastAt || Date.now() - lastAt > 14 * 86400000) {
    st = 'warn';
    icon = '!';
    title = lastAt ? 'It’s been a while since the last scan' : 'This PC hasn’t been scanned with FrameForge yet';
    action = { label: 'Start a quick scan', run: () => startScan('quick') };
  }
  if (e.available) {
    if (!e.rtp && st !== 'bad') notes.unshift('Real-time protection is off.');
    notes.push(lastAt ? `Last scan ${ago(lastAt)}` : 'No scan yet');
    if (e.sigAgeHours != null) notes.push(`definitions ${e.sigAgeHours < 1 ? 'just updated' : `updated ${e.sigAgeHours} h ago`}`);
  }
  const b = $('#protBanner');
  b.className = `prot-banner ${st}`;
  $('#pbIcon').textContent = icon;
  $('#pbTitle').textContent = title;
  $('#pbSub').textContent = notes.filter(Boolean).join(' · ');
  const btn = $('#pbAction');
  btn.classList.toggle('hidden', !action || !!SCAN.running);
  if (action) {
    btn.textContent = action.label;
    btn.onclick = action.run;
  }
  $('#updSigsBtn').classList.toggle('hidden', !e.available);
}

let DRIVES = [];
async function loadDrives() {
  try {
    DRIVES = await ff.scan.drives();
  } catch {
    DRIVES = [];
  }
  $('#driveChips').innerHTML = DRIVES.map((d) => `<button type="button" class="${d.removable ? 'usb' : ''}" data-drive="${esc(d.letter)}" title="Scan the whole ${esc(d.letter)} drive (${d.usedGB} of ${d.sizeGB} GB used)">${esc(d.letter)} ${esc(d.label || (d.removable ? 'USB / external' : 'Drive'))}<small>${d.usedGB} GB</small></button>`).join('');
}

function renderHistory(list) {
  $('#histCounts').innerHTML = cnt(list.length, list.length === 1 ? 'scan' : 'scans');
  $('#histList').innerHTML = list.length
    ? list
        .slice(0, 12)
        .map((h) => {
          const res = h.cancelled ? ['Stopped early', ''] : h.threats ? [`${h.threats} threat${h.threats === 1 ? '' : 's'} found`, 'found'] : h.unwanted ? [`${h.unwanted} unwanted program${h.unwanted === 1 ? '' : 's'}`, 'unw'] : ['All clear', 'clean'];
          const what = [h.background ? 'scheduled' : '', h.folder || '', `${(h.filesChecked || 0).toLocaleString()} files in ${mins(h.durationSec)}`].filter(Boolean).join(' · ');
          return `<div class="h-item"><b>${esc(SCANNAME[h.type] || 'Scan')}</b><span class="h-what">${esc(what)} · <span class="h-res ${res[1]}">${res[0]}</span></span><span class="h-when" title="${esc(new Date(h.endedAt).toLocaleString())}">${esc(ago(h.endedAt))}</span></div>`;
        })
        .join('')
    : '<p class="muted">Finished scans are listed here.</p>';
}

function hideScanRun() {
  $('#scanRun').classList.add('hidden');
  $('#scanCards').classList.remove('busy');
}

function showScanRun(p) {
  $('#scanRun').classList.remove('hidden');
  $('#scanRun').classList.toggle('paused', !!p.paused);
  $('#scanCards').classList.add('busy');
  $('#pbAction').classList.add('hidden');
  $('#srTitle').textContent = `${SCANNAME[p.type] || 'Scan'}${p.background ? ' (scheduled, in the background)' : ''}${p.paused ? ' — paused' : ''}`;
  $('#srPhase').textContent = p.paused ? (p.autoPaused ? 'Paused while you use the PC or play — it carries on when you’re away.' : 'Paused. Press Resume to carry on.') : p.phaseText || '';
  const pb = $('#scanPause');
  pb.classList.toggle('hidden', !(p.pausable || p.paused));
  pb.textContent = p.paused ? 'Resume' : 'Pause';
  $('#srRecent').classList.toggle('hidden', !(p.recent && p.recent.length));
  $('#srRecent').innerHTML = (p.recent || []).map((d) => `<div class="${d.kind}"><b>${esc(d.threat)}</b><code>${esc(d.file)}</code></div>`).join('');
  const counting = p.phase === 'count' || p.phase === 'update';
  $('#srFiles').textContent = counting ? (p.counted || 0).toLocaleString() : `${(p.filesDone || 0).toLocaleString()}`;
  $('#srFilesLbl').textContent = counting ? 'files found so far' : `of ${(p.filesTotal || 0).toLocaleString()} files checked`;
  $('#srEta').textContent = counting ? 'counting…' : p.etaSec == null ? '—' : `about ${mins(p.etaSec)}`;
  $('#srElapsed').textContent = clock(p.elapsedSec || 0);
  $('#srFound').textContent = p.found || 0;
  $('#srFill').style.width = `${Math.round((p.pct || 0) * 100)}%`;
  $('#srCurrent').textContent = p.current ? `Now: ${p.current}${p.speed ? ` · ${p.speed.toLocaleString()} files/s` : ''}` : '';
}
ff.scan.onProgress((p) => {
  if (!p) return;
  showScanRun(p);
});
ff.scan.onDone(async (d) => {
  $('#scanRun').classList.add('hidden');
  $('#scanCards').classList.remove('busy');
  if (!d.ok) {
    toast(`The scan couldn’t run: ${d.message}`, 8000);
    refreshScan(true);
    return;
  }
  await refreshScan(true);
  // A scheduled scan that found nothing shouldn't pop a window up in front of you.
  if (d.background && !d.open) return toast(`The scheduled ${(SCANNAME[d.type] || 'scan').toLowerCase()} finished — all clear (${(d.filesChecked || 0).toLocaleString()} files).`, 6000);
  openResults();
});
async function startScan(type, folder = null) {
  const r = await ff.scan.start(type, folder);
  if (r && (r.busy || r.ok === false)) return toast(r.message || 'A scan is already running.');
  showScanRun({ type, phase: 'prepare', phaseText: 'Getting ready…', elapsedSec: 0 });
}
$$('[data-start]').forEach((b) =>
  b.addEventListener('click', async () => {
    const what = b.dataset.start;
    if (what === 'custom' || what === 'file') {
      const picked = what === 'file' ? await ff.scan.pickFile() : await ff.scan.pickFolder();
      if (picked) startScan('custom', picked);
      return;
    }
    startScan(what);
  })
);
$('#driveChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-drive]');
  if (b && !SCAN.running) startScan('custom', `${b.dataset.drive}\\`);
});
$('#scanStop').onclick = async () => {
  $('#scanStop').disabled = true;
  await ff.scan.cancel();
  setTimeout(() => ($('#scanStop').disabled = false), 1500);
};
$('#scanPause').onclick = async () => {
  const pausing = $('#scanPause').textContent === 'Pause';
  $('#scanPause').disabled = true;
  await (pausing ? ff.scan.pause() : ff.scan.resume());
  $('#scanPause').disabled = false;
};
$('#updSigsBtn').onclick = async () => {
  const b = $('#updSigsBtn');
  b.disabled = true;
  b.textContent = 'Updating…';
  const r = await ff.scan.updateSigs();
  b.disabled = false;
  b.textContent = 'Update definitions';
  toast(r.message, 5000);
  refreshScan(true);
};
$('#scanResultsBtn').onclick = () => openResults();
ff.scan.onShowResults(() => openResults());

document.addEventListener('click', async (e) => {
  const sf = e.target.closest('[data-secfix]');
  if (sf) {
    sf.disabled = true;
    sf.textContent = 'Fixing…';
    const r = await ff.scan.fixCheck(sf.dataset.secfix);
    toast(r.message, 5000);
    refreshScan(true);
    return;
  }
  const qr = e.target.closest('[data-qrestore]');
  if (qr) {
    const r = await ff.scan.qRestore(qr.dataset.qrestore, true);
    toast(r.message, 5000);
    return refreshScan();
  }
  const qd = e.target.closest('[data-qdelete]');
  if (qd) {
    const r = await ff.scan.qDelete(qd.dataset.qdelete);
    toast(r.message);
    return refreshScan();
  }
  const vt = e.target.closest('[data-vt]');
  if (vt) return ff.scan.virusTotal(vt.dataset.vt);
  const sh = e.target.closest('[data-showfile]');
  if (sh) return ff.scan.showFile(sh.dataset.showfile);
  const flt = e.target.closest('[data-filter]');
  if (flt && RES) {
    FILTER = flt.dataset.filter;
    return renderResults();
  }
  const bulk = e.target.closest('[data-bulk]');
  if (bulk && RES && !applying) {
    if (bulk.dataset.bulk === 'delete') {
      const deletions = {};
      for (const it of RES.items) {
        if (!it.done && ['real', 'unsure', 'pua', 'test'].includes(it.verdict) && it.actions.includes('delete')) deletions[it.id] = 'delete';
      }
      if (!Object.keys(deletions).length) return toast('No threats available to delete.');
      Object.assign(CHOICE, deletions);
      renderResults();
      return applyResults(deletions);
    }
    for (const it of RES.items) {
      if (!it.actions.length || it.done) continue;
      if (bulk.dataset.bulk === 'reset') CHOICE[it.id] = it.defaultAction;
      else if (['real', 'unsure', 'pua', 'test'].includes(it.verdict) && it.actions.includes(bulk.dataset.bulk)) CHOICE[it.id] = bulk.dataset.bulk;
    }
    renderResults();
  }
});
document.addEventListener('change', (e) => {
  const r = e.target.closest('[data-act]');
  if (r && !applying) {
    CHOICE[r.dataset.act] = r.value;
    renderPlan();
  }
});

async function openResults() {
  if (applying) return $('#scanModal').classList.remove('hidden');
  RES = await ff.scan.last();
  if (!RES) return toast('No scan results yet.');
  CHOICE = {};
  FILTER = 'all'; // show every new detection in this scan, then let the chips narrow it down
  for (const it of RES.items) if (it.actions.length && !it.done) CHOICE[it.id] = it.defaultAction;
  applying = false;
  $('#resApply').disabled = false;
  $('#resApply').textContent = 'Do it';
  $('#resLater').textContent = 'Decide later';
  renderResults();
  $('#scanModal').classList.remove('hidden');
}
function renderPlan() {
  const n = {};
  for (const [id, a] of Object.entries(CHOICE)) {
    const it = RES.items.find((i) => i.id === id);
    if (!it || it.done) continue;
    n[a] = (n[a] || 0) + 1;
  }
  const parts = ['quarantine', 'delete', 'restore', 'allow', 'keep', 'keepq'].filter((a) => n[a]).map((a) => `${n[a]} ${a === 'quarantine' ? 'to quarantine' : a === 'delete' ? 'to delete' : a === 'restore' ? 'to restore' : a === 'allow' ? 'to keep & allow' : a === 'keepq' ? 'left in quarantine' : 'kept'}`);
  $('#resPlan').textContent = parts.length ? parts.join(' · ') : 'Nothing to do.';
  $('#resApply').classList.toggle('hidden', !parts.length);
}
function renderResults() {
  const r = RES;
  const c = r.counts || {};
  const n = r.items.length;
  const skipped = r.previouslyHandled || 0;
  $('#resTitle').textContent = r.cancelled ? 'Scan stopped' : n ? `${SCANNAME[r.type]} finished — ${n} detection${n === 1 ? '' : 's'} to review` : `${SCANNAME[r.type]} finished — no new threats`;
  $('#resSub').textContent = `${r.filesChecked.toLocaleString()} file${r.filesChecked === 1 ? '' : 's'} checked in ${mins(r.durationSec)}${r.folder ? ` · ${r.folder}` : ''} · ${new Date(r.endedAt).toLocaleString()}${skipped ? ` · ${skipped} already handled` : ''}${(r.notes || []).length ? ` · ${r.notes.join(' ')}` : ''}`;
  $('#resTiles').innerHTML = [
    ['real', c.real || 0, 'real viruses'],
    ['unsure', c.unsure || 0, 'need a check'],
    ['pua', c.pua || 0, 'not viruses'],
    ['fp', c.fp || 0, 'false alarms'],
    ['test', c.test || 0, 'test files'],
  ]
    .map(([k, n, l]) => `<div class="tot ${k}"><b>${n}</b><span>${l}</span></div>`)
    .join('');
  $('#resBulk').classList.toggle('hidden', !r.items.some((i) => !i.done && i.actions.length && ['real', 'unsure', 'pua', 'test'].includes(i.verdict)));
  $('[data-bulk="delete"]').disabled = applying || !r.items.some((i) => !i.done && ['real', 'unsure', 'pua', 'test'].includes(i.verdict) && i.actions.includes('delete'));
  const chips = RES_FILTERS.map(([id, label, test]) => [id, label, r.items.filter(test).length]).filter(([id, , n]) => id === 'all' || n > 0);
  $('#resFilters').innerHTML = r.items.length > 2 && chips.length > 2 ? chips.map(([id, label, n]) => `<button type="button" class="${id === FILTER ? 'on' : ''}" data-filter="${id}">${label}<span>${n}</span></button>`).join('') : '';
  const test = (RES_FILTERS.find((f) => f[0] === FILTER) || RES_FILTERS[0])[2];
  const shown = $('#resFilters').innerHTML ? r.items.filter(test) : r.items;
  if (!r.items.length) {
    $('#resList').innerHTML = `<div class="res-empty"><b>${skipped ? 'No new threats' : 'All clear'}</b>Microsoft Defender found nothing new in ${r.filesChecked.toLocaleString()} files.${skipped ? ` ${skipped} detection${skipped === 1 ? '' : 's'} you already handled ${skipped === 1 ? 'is' : 'are'} not shown again.` : ''}</div>`;
  } else {
    $('#resList').innerHTML = shown
      .map((it) => {
        const status = STLABEL[it.status] || it.status;
        const found = it.source === 'defender' ? `by Microsoft Defender on ${new Date(it.detectedAt).toLocaleDateString()}` : it.source === 'memory' ? 'by Defender’s memory check in this scan' : it.source === 'quick' ? 'by Defender’s own quick check in this scan' : 'by this scan';
        const facts = [
          `Signed by: <b>${it.signer ? esc(it.signer) : it.status === 'active' ? 'nobody (not signed)' : 'unknown'}</b>`,
          it.severityText ? `Microsoft rating: <b>${esc(it.severityText)}</b>` : '',
          `Size: <b>${sizeStr(it.size)}</b>`,
          `Known-software database: <b>${it.known ? `listed (${esc(it.known.source)})` : LOOKUP_TEXT[it.lookup] || 'not checked'}</b>`,
          `Found: <b>${found}</b>`,
          it.sha256 ? `SHA-256: <b>${it.sha256.slice(0, 12)}…${it.sha256.slice(-6)}</b> · <a data-vt="${it.sha256}">Second opinion on VirusTotal</a>` : '',
          it.file && it.status === 'active' ? `<a data-showfile="${esc(it.file)}">Show in folder</a>` : '',
        ].filter(Boolean);
        const acts = it.done
          ? ''
          : it.actions.length
            ? `<div class="seg" role="radiogroup" aria-label="What to do">${it.actions.map((a) => `<label><input type="radio" name="act-${esc(it.id)}" data-act="${esc(it.id)}" value="${a}" ${CHOICE[it.id] === a ? 'checked' : ''}/><span class="a-${a}">${ALABEL[a]}</span></label>`).join('')}</div>`
            : `<span class="muted">${it.status === 'removed' ? 'Nothing to do — Defender already removed it.' : 'Nothing to do.'}</span>`;
        return `<div class="ri v-${it.verdict}" data-ri="${esc(it.id)}">
          <div class="ri-head"><span class="vbadge ${it.verdict}">${VLABEL[it.verdict]}</span><b class="ri-name">${esc(it.threat)}</b><span class="ri-status ${it.running ? 'hot' : ''}">${esc(status)}${it.running ? ' · running now' : ''}</span></div>
          <p class="ri-type"><b>${it.verdict === 'fp' ? 'What Defender thinks it is' : 'What it is'}:</b> ${esc(it.typeInfo)}</p>
          ${it.file ? `<code class="ri-path">${esc(it.file)}</code>` : `<code class="ri-path">${esc((it.other || []).join(' · ') || 'No file (memory or registry)')}</code>`}
          <div class="ri-facts">${facts.map((f) => `<span>${f}</span>`).join('')}</div>
          <details ${['fp', 'unsure'].includes(it.verdict) ? 'open' : ''}><summary>Why FrameForge says “${VLABEL[it.verdict].toLowerCase()}”</summary><ul>${it.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>
          ${acts}
          <div class="ri-result ${it.done ? 'ok' : it.doneMessage ? 'err' : ''}">${it.done ? `✓ ${esc(it.doneMessage || ALABEL[it.done])}` : it.doneMessage ? `✕ ${esc(it.doneMessage)}` : ''}</div>
        </div>`;
      })
      .join('');
  }
  renderPlan();
}
ff.scan.onApplying((a) => {
  const el = $(`[data-ri="${CSS.escape(a.id)}"] .ri-result`);
  if (el) {
    el.className = 'ri-result';
    el.textContent = `${ALABEL[a.action]}…`;
  }
});
ff.scan.onApplied((a) => {
  const card = $(`[data-ri="${CSS.escape(a.id)}"]`);
  if (!card) return;
  const el = card.querySelector('.ri-result');
  el.className = `ri-result ${a.ok ? 'ok' : 'err'}`;
  el.textContent = `${a.ok ? '✓' : '✗'} ${a.message}`;
  if (a.ok) {
    const seg = card.querySelector('.seg');
    if (seg) seg.remove();
    const st = card.querySelector('.ri-status');
    if (st) st.textContent = STLABEL[a.status] || a.status;
  }
});
async function applyResults(choices) {
  if (applying) return;
  applying = true;
  const requested = { ...choices };
  $$('#resList .seg').forEach((s) => s.classList.add('locked'));
  $$('#resList input, #resBulk button').forEach((el) => { el.disabled = true; });
  $('#resApply').disabled = true;
  $('#resApply').textContent = 'Working…';
  $('#resPlan').textContent = Object.values(requested).every((a) => a === 'delete') ? `Deleting ${Object.keys(requested).length} threat(s)…` : 'Applying your choices…';
  try {
    const r = await ff.scan.apply(requested);
    if (!r.results) throw new Error(r.message || 'Couldn’t apply your choices.');
    RES = (await ff.scan.last()) || RES;
    renderResults();
    const ok = r.results.filter((x) => x.ok).length;
    const failed = r.results.length - ok;
    $('#resPlan').textContent = `${failed ? 'Needs attention' : 'Done'} — ${ok} of ${r.results.length} handled.${failed ? ` ${failed} failed; see the details and retry.` : ''}${r.reboot ? ' A locked file will be removed at the next restart.' : ''}`;
    $('#resLater').textContent = 'Close';
    const refreshed = await Promise.allSettled([refreshScan(), refreshChanges(), refreshFix()]);
    if (refreshed.some((x) => x.status === 'rejected')) toast('Actions finished. Some status panels could not refresh.');
  } catch (err) {
    $('#resPlan').textContent = `Couldn’t finish: ${err.message || err}. You can retry.`;
    toast($('#resPlan').textContent, 5000);
  } finally {
    applying = false;
    $$('#resList .seg').forEach((s) => s.classList.remove('locked'));
    $$('#resList input, #resBulk button').forEach((el) => { el.disabled = false; });
    $('#resApply').disabled = false;
    $('#resApply').textContent = 'Do it';
    $('[data-bulk="delete"]').disabled = !RES.items.some((i) => !i.done && ['real', 'unsure', 'pua', 'test'].includes(i.verdict) && i.actions.includes('delete'));
  }
}
$('#resApply').onclick = () => applyResults(CHOICE);
$('#resExport').onclick = async () => {
  const r = await ff.scan.exportReport();
  if (r.ok) toast('Report saved.', 4000);
  else if (!r.canceled) toast(r.message || 'Couldn’t save the report.');
};
$('#resLater').onclick = () => $('#scanModal').classList.add('hidden');
$('#resClose').onclick = () => $('#scanModal').classList.add('hidden');

/* ---------- Windows animations (Settings) ---------- */
async function refreshAnim(st) {
  st = st || (await ff.anim.get());
  const sw = $('#animSwitch');
  sw.checked = st.want ? st.want === 'on' : st.on;
  const now = st.on ? 'all on' : st.off ? 'all off' : 'some on, some off';
  $('#animLine').textContent = st.want ? `Right now: ${now}. FrameForge keeps them ${st.want} — even if another tool or Windows Settings changes them.` : `Right now in Windows: ${now}. Flip the switch and FrameForge takes over.`;
  if (st.want === 'on' && !st.on && st.details) {
    const missing = st.details.filter((d) => d.group !== 'separate' && !d.on).map((d) => d.name);
    if (missing.length) $('#animLine').textContent += ` Still off or unavailable: ${missing.join(', ')}.`;
  }
}
$('#animSwitch').addEventListener('change', async (e) => {
  const on = e.target.checked;
  e.target.disabled = true;
  try {
    const r = await ff.anim.set(on);
    toast(r.ok ? (on ? 'Windows animations and window dragging effects are on.' : 'Windows animations and window dragging effects are off.') : r.message || 'Windows didn’t accept every part of the change.', 5000);
    await refreshAnim(r);
    refreshChanges();
  } catch (err) {
    toast(`Couldn’t change Windows animations: ${err.message || err}`, 5000);
    refreshAnim().catch(() => {});
  } finally {
    e.target.disabled = false;
  }
});
ff.anim.onChanged(() => refreshAnim());

/* ---------- Cleaner ---------- */
let CL = null; // last scan: { cats, groups, found, at }
let clBusy = null; // 'scan' | 'clean' | null
let clDiskInfo = null;
let clAutoScanned = false; // the first visit scans by itself — scanning only reads
let clLast = null; // result of the last delete
const clPick = new Map(); // category id -> picked (whole categories)
const clFiles = new Map(); // category id -> Set of file ids (the user's own files, picked one by one)

const clSize = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1)} GB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`);
const clAge = (t) => {
  const d = Math.floor((Date.now() - t) / 86400000);
  return d < 1 ? 'today' : d < 60 ? `${d} days old` : d < 730 ? `${Math.round(d / 30)} months old` : `${Math.round(d / 365)} years old`;
};
const clCat = (id) => (CL ? CL.cats.find((c) => c.id === id) : null);

function setCleanResult(res, fresh) {
  CL = res;
  for (const c of res.cats) {
    if (c.perFile) {
      const keep = fresh ? new Set() : clFiles.get(c.id) || new Set();
      clFiles.set(c.id, new Set([...keep].filter((id) => c.items.some((f) => f.id === id))));
    } else if (fresh || !clPick.has(c.id)) clPick.set(c.id, c.selected);
    if (!c.selectable && !c.perFile) clPick.set(c.id, false);
  }
}

/** What's ticked right now: { sel for the main process, bytes, places, list for the confirm dialog }. */
function cleanSelection() {
  const sel = { cats: [], files: {} };
  const list = [];
  let bytes = 0;
  for (const c of CL ? CL.cats : []) {
    if (!c.selectable) continue;
    if (c.perFile) {
      const ids = [...(clFiles.get(c.id) || [])];
      if (!ids.length) continue;
      const size = c.items.filter((f) => ids.includes(f.id)).reduce((n, f) => n + f.size, 0);
      sel.files[c.id] = ids;
      list.push({ c, size, what: `${ids.length} file${ids.length === 1 ? '' : 's'}` });
      bytes += size;
    } else if (clPick.get(c.id)) {
      sel.cats.push(c.id);
      list.push({ c, size: c.size, what: `${c.count.toLocaleString()} file${c.count === 1 ? '' : 's'}` });
      bytes += c.size;
    }
  }
  return { sel, bytes, list };
}

function renderCleanDisk() {
  const d = clDiskInfo;
  if (!d || !d.total) return ($('#clDisk').innerHTML = '');
  const lvl = d.usePct >= 90 || d.free < 15 * 1024 ** 3 ? 'bad' : d.usePct >= 75 ? 'warn' : 'ok';
  const verdict = { bad: 'Almost full — that makes Windows, updates and games slow. Cleaning helps.', warn: 'Getting full. Keep at least 15–20% free so Windows stays quick.', ok: 'Plenty of room.' }[lvl];
  $('#clDisk').innerHTML = `<div class="cl-disk-in ${lvl}">
    <div class="cl-disk-top"><b>Drive ${esc(d.drive)}</b><span>${clSize(d.free)} free of ${clSize(d.total)}</span><span class="cl-verdict">${verdict}${CL && CL.junk ? ` FrameForge found ${clSize(CL.junk)} of junk.` : ''}</span></div>
    <div class="bar"><i style="width:${Math.min(100, Math.max(0, d.usePct))}%"></i></div>
  </div>`;
}

function renderCleanRun(p) {
  $('#clRun').classList.toggle('hidden', !clBusy);
  $('#clScanBtn').disabled = !!clBusy;
  $('#clScanBtn').textContent = clBusy === 'scan' ? 'Checking…' : 'Junk files only';
  if (!clBusy || !p) return;
  if (p.phase === 'clean') {
    $('#clRunTitle').textContent = 'Deleting…';
    $('#clRunPhase').textContent = `${p.name} — ${(p.done || 0).toLocaleString()} of ${(p.total || 0).toLocaleString()} files · ${clSize(p.freed || 0)} freed`;
    $('#clFill').style.width = `${p.total ? Math.round((p.done / p.total) * 100) : 0}%`;
  } else {
    $('#clRunTitle').textContent = 'Looking for junk…';
    $('#clRunPhase').textContent = `${p.name}${p.total ? ` (${Math.min(p.index + 1, p.total)} of ${p.total})` : ''} · ${(p.looked || 0).toLocaleString()} files looked at · ${(p.files || 0).toLocaleString()} found, ${clSize(p.bytes || 0)}`;
    $('#clFill').style.width = `${p.total ? Math.round((p.index / p.total) * 100) : 0}%`;
  }
  $('#clCurrent').textContent = p.current || '';
}

function renderCleanBar() {
  $('#clBar').classList.toggle('hidden', !CL);
  if (!CL) return;
  const { bytes, list } = cleanSelection();
  $('#clSelSize').textContent = clSize(bytes);
  $('#clSelText').textContent = list.length ? `selected in ${list.length} place${list.length === 1 ? '' : 's'}` : 'selected — tick what you want gone';
  $('#clDelete').disabled = !!clBusy || !list.length;
  $('#clDelete').textContent = list.length ? `Delete selected (${clSize(bytes)})` : 'Delete selected';
  $('#clPickSafe').disabled = $('#clPickNone').disabled = !!clBusy;
  for (const c of CL.cats) {
    const box = $(`#clGroups [data-clpick="${CSS.escape(c.id)}"]`);
    if (!box || !c.perFile) continue;
    const n = (clFiles.get(c.id) || new Set()).size;
    box.checked = n > 0 && n === c.items.length;
    box.indeterminate = n > 0 && n < c.items.length;
  }
}

function cleanRow(c) {
  const dis = !c.selectable || clBusy ? 'disabled' : '';
  const picked = c.perFile ? false : clPick.get(c.id);
  const tags = [
    c.level === 'safe' ? '<span class="tag safe">Safe to delete</span>' : '<span class="tag review">Check first</span>',
    c.method === 'trash' ? '<span class="tag">Goes to Recycle Bin</span>' : '',
    c.status === 'running' ? '<span class="tag admin">App is open</span>' : '',
    c.status === 'admin' ? '<span class="tag admin">Needs admin</span>' : '',
  ].join('');
  const last = c.last ? `<p class="cl-res ${c.last.failed || c.last.skipped || c.last.inUse ? 'warn' : 'ok'}">${esc(c.last.message)}</p>` : '';
  const files = c.perFile && c.items.length
    ? `<div class="cl-files">${c.items.map((f) => `<div class="cl-file">
        <label><input type="checkbox" data-clfile="${esc(c.id)}|${esc(f.id)}" ${(clFiles.get(c.id) || new Set()).has(f.id) ? 'checked' : ''} ${dis} />
        <span class="cl-fn"><b>${esc(f.name)}</b><small>${esc(f.dir)}</small></span></label>
        ${f.cloud ? '<span class="tag" title="Also stored in OneDrive — deleting it removes it there too">OneDrive</span>' : ''}
        ${f.dup ? '<span class="tag review" title="A file with the same name and size is in another folder too — one copy is usually enough">Also somewhere else</span>' : ''}
        <span class="cl-fs"><b>${clSize(f.size)}</b><small>${clAge(f.at)}</small></span>
        <button class="ghost small" data-clshow="${esc(f.id)}">Show</button>
      </div>`).join('')}</div>`
    : '';
  const where = !c.perFile && c.roots.length
    ? `<details><summary>Where (${c.roots.length + c.moreRoots} place${c.roots.length + c.moreRoots === 1 ? '' : 's'})</summary><ul class="ch-exact">${c.roots.map((r) => `<li><code>${esc(r)}</code></li>`).join('')}${c.moreRoots ? `<li>…and ${c.moreRoots} more</li>` : ''}</ul></details>`
    : '';
  return `<div class="cl-item ${c.level} ${c.status}" data-clcat="${esc(c.id)}">
    <label class="cl-check"><input type="checkbox" data-clpick="${esc(c.id)}" ${picked ? 'checked' : ''} ${dis} aria-label="${esc(c.name)}" /></label>
    <div class="cl-main">
      <h3>${esc(c.name)}${tags}</h3>
      <p>${esc(c.desc)}</p>
      ${c.note ? `<p class="cl-note">${esc(c.note)}</p>` : ''}
      ${last}${files}${where}
    </div>
    <div class="cl-size"><b>${clSize(c.size)}</b><small>${c.count.toLocaleString()} file${c.count === 1 ? '' : 's'}</small></div>
  </div>`;
}

function renderClean() {
  renderCleanRun();
  renderCleanDisk();
  if (!CL) return renderCleanBar();
  $('#clGroups').innerHTML = CL.groups
    .map((g) => {
      const cats = CL.cats.filter((c) => c.group === g.id && c.status !== 'missing');
      if (!cats.length) return '';
      const shown = cats.filter((c) => c.status !== 'empty' || c.last);
      const clean = cats.filter((c) => c.status === 'empty' && !c.last);
      const size = cats.reduce((n, c) => n + c.size, 0);
      return `<h2 class="fix-sub">${esc(g.name)} <span class="counts">${size ? `<span class="cnt warn"><b>${clSize(size)}</b>found</span>` : '<span class="cnt on">all clean</span>'}</span></h2>
        <div class="cl-list">${shown.map(cleanRow).join('')}</div>
        ${clean.length ? `<p class="cl-clean">Already clean: ${clean.map((c) => esc(c.name)).join(', ')}</p>` : ''}`;
    })
    .join('');
  renderCleanBar();
}

function renderCleanDone(r) {
  const el = $('#clDone');
  if (!r) return el.classList.add('hidden');
  const bits = [];
  if (r.inUse) bits.push(`${r.inUse.toLocaleString()} file${r.inUse === 1 ? ' was' : 's were'} in use and left alone — close your apps and scan again to get ${r.inUse === 1 ? 'it' : 'them'} too.`);
  if (r.trashed) bits.push(`${r.trashed === 1 ? 'One of your own files' : `${r.trashed} of your own files`} went to the Recycle Bin (${clSize(r.trashedBytes || 0)}) — empty it to free that space too.`);
  if (r.skippedCats && r.skippedCats.length) bits.push(`Skipped because the app is open: ${r.skippedCats.join(', ')}.`);
  if (r.failed) bits.push(`${r.failed.toLocaleString()} file${r.failed === 1 ? '' : 's'} couldn’t be deleted.`);
  if (r.cancelled) bits.push('Stopped before the end.');
  el.className = `cl-done ${r.failed || r.cancelled ? 'warn' : ''}`;
  el.innerHTML = `<div class="cl-done-ico">${r.failed || r.cancelled ? ICONS.warn : ICONS.done}</div>
    <div><b>${r.deleted || r.trashed ? `Freed ${clSize(r.freed || 0)}` : 'Nothing was deleted'}</b>${r.deleted ? ` — ${r.deleted.toLocaleString()} file${r.deleted === 1 ? '' : 's'} deleted.` : '.'}
    ${bits.length ? `<ul>${bits.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
    ${clDiskInfo ? `<small>Drive ${esc(clDiskInfo.drive)} now has ${clSize(clDiskInfo.free)} free.</small>` : ''}</div>`;
}

async function refreshClean(autoScan) {
  const st = await ff.clean.state();
  clDiskInfo = st.disk;
  clBusy = st.busy;
  if (st.result) setCleanResult(st.result, !CL || st.result.at !== CL.at);
  if (st.programs) PG = st.programs;
  if (st.estimates) CK_EST = st.estimates;
  if (st.drives) DRV = st.drives;
  if (st.virus) {
    VIRUS.running = st.virus.running;
    VIRUS.last = st.virus.last;
  }
  renderClean();
  renderCheck();
  renderPrograms();
  if (st.busy && st.progress) renderCleanRun(st.progress);
  if (autoScan && !clAutoScanned && !st.result && !st.busy && !CK.step) {
    clAutoScanned = true;
    startCleanScan('quick');
  }
}

async function startCleanScan(mode = 'quick') {
  if (clBusy) return;
  clAutoScanned = true;
  clBusy = 'scan';
  clLast = null;
  renderCleanDone(null);
  renderClean();
  renderCheck();
  renderCleanRun({ phase: 'scan', name: 'Getting ready', index: 0, total: 0 });
  try {
    const r = await ff.clean.scan(mode);
    if (!r.ok) toast(r.message || 'Couldn’t scan.');
    else setCleanResult(r.result, true);
    if (r.disk) clDiskInfo = r.disk;
  } catch (err) {
    toast(`Scan failed: ${err.message || err}`, 5000);
  } finally {
    clBusy = null;
    renderClean();
    renderCheck();
  }
}

async function runClean() {
  if (clBusy) return;
  const { sel, list } = cleanSelection();
  if (!list.length) return;
  $('#clModal').classList.add('hidden');
  clBusy = 'clean';
  renderClean();
  renderCleanRun({ phase: 'clean', name: 'Starting', done: 0, total: 0, freed: 0 });
  try {
    const r = await ff.clean.run(sel);
    if (!r.ok) toast(r.message || 'Couldn’t delete.', 5000);
    else {
      setCleanResult(r.result, false);
      clLast = r;
    }
    if (r.disk) clDiskInfo = r.disk;
  } catch (err) {
    toast(`Deleting failed: ${err.message || err}`, 5000);
  } finally {
    clBusy = null;
    renderClean();
    renderCleanDone(clLast);
    refreshChanges().catch(() => {});
  }
}

function askClean() {
  const { list, bytes } = cleanSelection();
  if (!list.length || clBusy) return;
  const trash = list.some((x) => x.c.method === 'trash');
  const bin = list.some((x) => x.c.id === 'recycle');
  $('#clmTitle').textContent = `Delete ${clSize(bytes)}?`;
  $('#clmText').textContent = [
    'Junk files and caches are deleted for good — apps make new ones when they need them.',
    trash ? 'Your own files go to the Recycle Bin, so you can still get them back.' : '',
    bin ? 'Emptying the Recycle Bin can’t be undone.' : '',
    'Files that are in use are skipped.',
  ].filter(Boolean).join(' ');
  $('#clmList').innerHTML = list.map((x) => `<li><span>${esc(x.c.name)}<small>${esc(x.what)}${x.c.method === 'trash' ? ' → Recycle Bin' : ''}</small></span><b>${clSize(x.size)}</b></li>`).join('');
  $('#clModal').classList.remove('hidden');
  $('#clmYes').focus();
}

/* Quick / full check: junk and big files → startup and background programs → viruses (Defender's quick/full scan) */
let CK = { mode: null, step: null, steps: {} }; // step: 'junk' | 'programs' | 'virus' | null (finished)
let CK_EST = null; // virus scan time estimates
let PG = null; // { startup, heavy, at }
let DRV = null; // every drive: SSDs, hard drives, external drives, USB sticks
const VIRUS = { running: null, last: null, done: null };

/** Drives in this PC, with what the last full check covered on each. */
function renderDrives() {
  const el = $('#ckDrives');
  const list = DRV || [];
  $('#ckDrvLine').textContent = list.length ? `Checks: ${list.map((d) => `${d.letter} ${d.kind}`).join(' · ')}` : '';
  if (!list.length) return (el.innerHTML = '');
  const big = CL && CL.mode === 'full' ? (CL.cats.find((c) => c.id === 'big_files') || {}).coverage || [] : [];
  const v = VIRUS.done || VIRUS.last;
  const vDrives = v && v.type === 'full' && !v.cancelled && v.drives ? v.drives.map((x) => x.toUpperCase()) : [];
  const rows = list.map((d) => {
    const used = d.size ? Math.round(((d.size - d.free) / d.size) * 100) : 0;
    const bad = /warning|unhealthy/i.test(d.health);
    const cov = big.find((c) => String(c.label).toUpperCase() === d.root);
    const bits = [];
    if (!d.readable) bits.push('<span class="dv-chk warn">Can’t be read (locked with BitLocker, or no disk in it) — not checked</span>');
    else {
      if (d.bigFiles) bits.push(cov ? `<span class="dv-chk ${cov.denied && !cov.files ? 'warn' : cov.partial ? 'warn' : 'ok'}" title="Windows, installed programs and games are skipped — their files aren’t yours to delete">Big files: ${cov.denied && !cov.files ? 'couldn’t open it' : `${cov.files.toLocaleString()} file${cov.files === 1 ? '' : 's'} looked at${cov.partial ? ' (stopped part-way)' : ''}`}</span>` : `<span class="dv-chk">Big files: ${CL && CL.mode === 'full' ? 'not looked at' : 'run a full check'}</span>`);
      else bits.push('<span class="dv-chk">Big files: not on USB sticks or memory cards (they have no Recycle Bin)</span>');
      bits.push(vDrives.includes(d.root) ? '<span class="dv-chk ok">Virus scan: every file</span>' : '<span class="dv-chk">Virus scan: run a full check</span>');
    }
    return `<div class="dv-item ${bad ? 'bad' : used >= 90 ? 'warn' : ''}" data-drive="${esc(d.letter)}">
      <b class="dv-letter">${esc(d.letter)}</b>
      <div class="dv-main">
        <h3>${esc(d.label || d.kind)}<span class="tag">${esc(d.kind)}</span>${d.system ? '<span class="tag">Windows</span>' : ''}${d.health ? `<span class="tag ${bad ? 'no' : 'safe'}">${esc(d.health)}</span>` : ''}</h3>
        <small>${esc([d.model, d.size ? `${clSize(d.free)} free of ${clSize(d.size)}` : '', d.fs, d.wear != null ? `${d.wear}% worn` : '', d.temp ? `${d.temp} °C` : ''].filter(Boolean).join(' · '))}</small>
        ${d.size ? `<div class="bar"><i style="width:${used}%"></i></div>` : ''}
        ${bad ? '<p class="cl-note">Windows reports this drive as failing. Back up your files now — a failing drive makes the whole PC slow and can lose your data.</p>' : used >= 90 ? '<p class="cl-note">Almost full — that slows the drive down. Delete what you don’t need below.</p>' : ''}
        <div class="dv-chks">${bits.join('')}</div>
      </div>
    </div>`;
  });
  el.innerHTML = `<h2 class="fix-sub">Drives in this PC <span class="counts">${cnt(list.length, list.length === 1 ? 'drive' : 'drives', 'on')}</span><button class="ghost small ck-again" id="dvAgain" title="Plugged in a drive? Look again">Look again</button></h2><div class="dv-list">${rows.join('')}</div>`;
}
const CK_NAME = { quick: 'Quick check', full: 'Full check' };

async function startCheck(mode) {
  if (CK.step || clBusy) return;
  CK = { mode, step: 'junk', steps: { junk: 'running', programs: 'pending', virus: 'pending' }, startedAt: Date.now(), note: '' };
  VIRUS.done = null;
  renderCheck();
  if (mode === 'full') {
    DRV = await ff.clean.drives(true).catch(() => DRV); // a drive plugged in just now is included
    renderDrives();
  }
  await startCleanScan(mode);
  CK.steps.junk = CL ? (CK.cancelled ? 'stopped' : 'done') : 'failed';
  if (CK.cancelled) return finishCheck();
  CK.step = 'programs';
  CK.steps.programs = 'running';
  renderCheck();
  await refreshPrograms();
  CK.steps.programs = PG && PG.ok !== false ? 'done' : 'failed';
  if (CK.cancelled) return finishCheck();
  CK.step = 'virus';
  CK.steps.virus = 'running';
  renderCheck();
  let r;
  try {
    r = await ff.scan.start(mode);
  } catch (err) {
    r = { ok: false, message: err.message || String(err) };
  }
  if (r && r.busy) CK.note = 'A virus scan was already running, so the check uses that one.';
  else if (r && r.ok === false) {
    CK.steps.virus = 'failed';
    CK.note = r.message || 'The virus scan couldn’t start.';
    return finishCheck();
  }
  renderCheck(); // the rest arrives through ff.scan.onProgress / onDone
}

function finishCheck() {
  CK.step = null;
  CK.endedAt = Date.now();
  renderCheck();
  if (CK.steps.virus !== 'done' && CK.steps.virus !== 'found') return;
  const open = VIRUS.done && VIRUS.done.open;
  toast(`${CK_NAME[CK.mode]} finished${open ? ` — ${open} threat${open === 1 ? '' : 's'} to remove` : ''}.`, 5000);
}

async function stopCheck() {
  if (!CK.step) return;
  CK.cancelled = true;
  if (CK.step === 'junk') await ff.clean.cancel();
  if (CK.step === 'virus') await ff.scan.cancel();
  renderCheck();
}

async function refreshPrograms() {
  try {
    PG = await ff.clean.programs();
  } catch (err) {
    PG = { ok: false, message: err.message || String(err), startup: [], heavy: [] };
  }
  renderPrograms();
}

function stepLine(id, title, detail) {
  const s = CK.steps[id] || 'pending';
  const ico = s === 'done' ? ICONS.done : s === 'running' ? ICONS.running : s === 'failed' || s === 'stopped' || s === 'found' ? ICONS.warn : '<span class="ck-dot"></span>';
  return `<li class="ck-step ${s}" data-step="${id}"><span class="ck-ico">${ico}</span><div><b>${title}</b><small>${esc(detail)}</small></div></li>`;
}

function renderCheck() {
  const busyNow = !!(CK.step || clBusy);
  $$('#ckCards [data-check]').forEach((b) => (b.disabled = busyNow || !!VIRUS.running));
  $('#ckCards').classList.toggle('busy', busyNow);
  if (CK_EST) {
    $('#ckEstQuick').textContent = `about ${mins(Math.round(CK_EST.quick.sec + 20))}`;
    $('#ckEstFull').textContent = `about ${mins(Math.round(CK_EST.full.sec + 60))}`;
  }
  const box = $('#ckSteps');
  box.classList.toggle('hidden', !CK.mode);
  if (CK.mode) {
    const startN = PG && PG.startup ? PG.startup.filter((s) => s.on).length : 0;
    const v = VIRUS.running;
    const d = VIRUS.done;
    const cov = CL && CL.mode === 'full' ? ((CL.cats.find((c) => c.id === 'big_files') || {}).coverage || []).filter((c) => c.files || c.denied) : [];
    const covText = cov.length ? ` · ${cov.reduce((n, c) => n + c.files, 0).toLocaleString()} files on ${cov.filter((c) => /^[A-Z]:\\$/i.test(c.label)).length} drive(s) looked at` : '';
    const junkDetail = CK.steps.junk === 'running' ? (CK.mode === 'full' ? 'Looking through every folder of every drive…' : 'Looking through your folders…') : CL ? `${clSize(CL.junk || 0)} of junk${covText}${CL.cats.filter((c) => c.perFile).reduce((n, c) => n + c.count, 0) ? ` · ${CL.cats.filter((c) => c.perFile).reduce((n, c) => n + c.count, 0)} big or old files of yours to check` : ''}` : CK.steps.junk === 'pending' ? 'Waiting' : 'Didn’t finish';
    const pgDetail = CK.steps.programs === 'running' ? 'Reading startup programs and measuring what runs…' : CK.steps.programs === 'done' ? `${startN} start${startN === 1 ? 's' : ''} with Windows · ${PG.heavy.length} using a lot right now` : CK.steps.programs === 'failed' ? (PG && PG.message) || 'Couldn’t read them' : 'Waiting';
    const vDetail = CK.steps.virus === 'running'
      ? v ? `${v.phaseText || 'Scanning…'}${v.filesTotal ? ` · ${(v.filesDone || 0).toLocaleString()} of ${v.filesTotal.toLocaleString()} files` : ''}${v.etaSec != null && v.filesTotal ? ` · about ${mins(v.etaSec)} left` : ''}${v.found ? ` · ${v.found} found so far` : ''}` : 'Starting…'
      : (CK.steps.virus === 'done' || CK.steps.virus === 'found') && d ? (d.open ? `${d.open} threat${d.open === 1 ? '' : 's'} to remove` : 'No viruses found') + ` · ${(d.filesChecked || 0).toLocaleString()} files checked`
      : CK.steps.virus === 'failed' ? CK.note || 'The virus scan couldn’t run' : CK.steps.virus === 'stopped' ? 'Stopped' : 'Waiting';
    $('#ckTitle').textContent = `${CK_NAME[CK.mode]}${CK.step ? ' — checking…' : CK.cancelled ? ' — stopped' : ' — finished'}`;
    $('#ckStop').classList.toggle('hidden', !CK.step);
    $('#ckList').innerHTML = stepLine('junk', 'Junk and big files', junkDetail) + stepLine('programs', 'Startup and background programs', pgDetail) + stepLine('virus', 'Viruses and harmful files', vDetail);
    $('#ckBar').classList.toggle('hidden', !(CK.step === 'virus' && v));
    if (v) $('#ckBar i').style.width = `${Math.round((v.pct || 0) * 100)}%`;
    $('#ckNote').classList.toggle('hidden', !CK.note);
    $('#ckNote').textContent = CK.note || '';
  }
  renderVirus();
  if (!VIRUS.running || !$('#ckDrives').innerHTML) renderDrives(); // not on every scan progress tick
}

function renderVirus() {
  const el = $('#ckVirus');
  const v = VIRUS.running;
  const d = VIRUS.done || VIRUS.last;
  if (!v && !d) return (el.innerHTML = '');
  let body;
  if (v) {
    body = `<div class="ck-vrow"><span class="spin"></span><div><b>${esc(SCANNAME[v.type] || 'Virus scan')} running${v.paused ? ' — paused' : ''}</b><small>${esc(v.phaseText || '')}</small></div>
      <span class="ck-vnum ${v.found ? 'bad' : ''}"><b>${v.found || 0}</b>found so far</span></div>`;
  } else {
    const open = d.open || 0;
    body = `<div class="ck-vrow ${open ? 'bad' : 'ok'}"><span class="ck-ico">${open ? ICONS.warn : ICONS.done}</span>
      <div><b>${open ? `${open} virus${open === 1 ? '' : 'es'} or harmful file${open === 1 ? '' : 's'} to remove` : 'No viruses or harmful files found'}</b>
      <small>${esc(SCANNAME[d.type] || 'Scan')} · ${(d.filesChecked || 0).toLocaleString()} files checked${d.endedAt ? ` · ${esc(ago(d.endedAt))}` : ''}${d.cancelled ? ' · stopped early' : ''}</small></div>
      <button class="${open ? 'primary heat' : 'ghost'} small" id="ckReview">${open ? 'Review and remove' : 'See results'}</button></div>`;
  }
  el.innerHTML = `<h2 class="fix-sub">Viruses and harmful files</h2>${body}
    <p class="muted ck-lead">Microsoft Defender’s engine looks for viruses, trojans, crypto-miners (they make games lag), spyware and unwanted programs. Each find is checked for false alarms; then you pick Quarantine, Delete or Keep.</p>`;
}

function renderPrograms() {
  const el = $('#ckPrograms');
  if (!PG) return (el.innerHTML = '');
  if (PG.ok === false && !(PG.startup || []).length) return (el.innerHTML = `<h2 class="fix-sub">Programs that slow your PC</h2><p class="cl-note">${esc(PG.message || 'Couldn’t read them.')}</p>`);
  const tag = (s) => (s.advice === 'keep' ? '<span class="tag safe">Keep on</span>' : s.advice === 'maybe' ? '<span class="tag review">Your choice</span>' : '<span class="tag rec">Can be turned off</span>');
  const onCount = PG.startup.filter((s) => s.on).length;
  const canOff = PG.startup.filter((s) => s.on && s.advice === 'off').length;
  const rows = PG.startup.map((s) => `<div class="cl-item pg ${s.advice} ${s.on ? '' : 'is-off'}" data-pg="${esc(s.id)}">
      <label class="switch" title="${s.on ? 'Starts with Windows' : 'Doesn’t start with Windows'}"><input type="checkbox" data-pgstart="${esc(s.id)}" ${s.on ? 'checked' : ''} aria-label="${esc(s.name)} starts with Windows" /><span></span></label>
      <div class="cl-main">
        <h3>${esc(s.name)}${s.on ? tag(s) : '<span class="tag">Turned off</span>'}${s.running ? '<span class="tag">Running now</span>' : ''}</h3>
        <p>${esc([s.desc && s.desc !== s.name ? s.desc : '', s.company].filter(Boolean).join(' · ') || s.exe)} · ${esc(s.srcLabel)}</p>
        ${s.on ? `<p class="${s.advice === 'keep' ? 'cl-res ok' : 'cl-note'}">${esc(s.adviceText)}</p>` : `<p class="cl-res ok">Off — Windows won’t start it. FrameForge keeps it off, even if the app tries to switch itself back on.</p>`}
        ${!s.on && s.running ? `<p class="cl-note">It’s still open right now. <button class="ghost small" data-pgclose="${esc(s.id)}">Close it now</button></p>` : ''}
        <details><summary>What it runs</summary><ul class="ch-exact"><li><code>${esc(s.cmd)}</code></li></ul></details>
      </div>
      <div class="cl-size"><b>${s.running ? clSize(s.mem) : '—'}</b><small>${s.running ? `memory${s.cpu >= 1 ? ` · ${s.cpu}% CPU` : ''}` : 'not running'}</small></div>
    </div>`).join('');
  const heavy = PG.heavy.map((h) => `<div class="cl-item hv" data-hv="${esc(h.key)}">
      <span class="hv-cpu ${h.cpu >= 15 ? 'bad' : ''}"><b>${Math.round(h.cpu)}%</b>CPU</span>
      <div class="cl-main">
        <h3>${esc(h.name)}${h.count > 1 ? `<span class="tag">${h.count} processes</span>` : ''}</h3>
        <p>Uses ${Math.round(h.cpu)}% of your processor and ${clSize(h.mem)} of memory right now — that’s taken away from your games. Close it before you play.</p>
        <details><summary>File</summary><ul class="ch-exact"><li><code>${esc(h.path)}</code></li></ul></details>
      </div>
      <div class="cl-size"><button class="ghost small stop" data-hvclose="${esc(h.key)}">Close it</button></div>
    </div>`).join('');
  el.innerHTML = `<h2 class="fix-sub">Programs that start with Windows <span class="counts">${cnt(onCount, 'on', 'warn')}${cnt(canOff, 'can be turned off', 'on')}</span><button class="ghost small ck-again" id="pgAgain">Check again</button></h2>
    <p class="muted ck-lead">Each one starts when you turn on the PC, makes start-up slower and keeps running in the background while you play. Switching one off doesn’t uninstall it — it waits until you open it.</p>
    <div class="cl-list">${rows || '<div class="fix-ok">Nothing starts with Windows.</div>'}</div>
    <h2 class="fix-sub">Using a lot right now <span class="counts">${cnt(PG.heavy.length, 'program' + (PG.heavy.length === 1 ? '' : 's'), 'warn')}</span></h2>
    <div class="cl-list">${heavy || '<div class="fix-ok">Nothing is using a lot of processor or memory right now.</div>'}</div>`;
}

$$('#ckCards [data-check]').forEach((b) => b.addEventListener('click', () => startCheck(b.dataset.check)));
$('#ckStop').onclick = () => stopCheck();
$('#ckDrives').addEventListener('click', async (e) => {
  const b = e.target.closest('#dvAgain');
  if (!b) return;
  b.disabled = true;
  b.textContent = 'Looking…';
  DRV = await ff.clean.drives(true).catch(() => DRV);
  renderDrives();
});
$('#ckVirus').addEventListener('click', (e) => {
  if (e.target.closest('#ckReview')) openResults();
});
$('#ckPrograms').addEventListener('change', async (e) => {
  const box = e.target.closest('[data-pgstart]');
  if (!box) return;
  const id = box.dataset.pgstart;
  const on = box.checked;
  box.disabled = true;
  try {
    const r = await ff.clean.startupSet(id, on);
    toast(r.message, 5000);
    const it = PG.startup.find((s) => s.id === id);
    if (r.ok && it) {
      it.on = r.on;
      if (typeof r.running === 'boolean') it.running = r.running;
    } else box.checked = !on;
  } catch (err) {
    box.checked = !on;
    toast(`Couldn’t change it: ${err.message || err}`, 5000);
  }
  renderPrograms();
  refreshChanges().catch(() => {});
});
let hvPending = null;
$('#ckPrograms').addEventListener('click', (e) => {
  if (e.target.closest('#pgAgain')) {
    e.target.closest('#pgAgain').disabled = true;
    e.target.closest('#pgAgain').textContent = 'Checking…';
    return refreshPrograms();
  }
  const sc = e.target.closest('[data-pgclose]');
  if (sc) {
    const s = PG.startup.find((x) => x.id === sc.dataset.pgclose);
    if (!s) return;
    hvPending = { kind: 'startup', id: s.id };
    $('#hvTitle').textContent = `Close ${s.name} now?`;
    $('#hvText').textContent = `Everything of ${s.name} that’s running is closed. Anything unsaved in it is lost. It won’t start with Windows any more; you can still open it yourself.`;
    $('#hvModal').classList.remove('hidden');
    return $('#hvYes').focus();
  }
  const b = e.target.closest('[data-hvclose]');
  if (!b) return;
  const h = PG.heavy.find((x) => x.key === b.dataset.hvclose);
  if (!h) return;
  hvPending = { kind: 'heavy', key: h.key };
  $('#hvTitle').textContent = `Close ${h.name}?`;
  $('#hvText').textContent = `All ${h.count > 1 ? `${h.count} of its processes` : 'of it'} will be closed. Anything unsaved in it is lost. It opens again the next time you start it${PG.startup.some((s) => s.on && s.exe.toLowerCase() === h.key) ? ' or turn on the PC' : ''}.`;
  $('#hvModal').classList.remove('hidden');
  $('#hvYes').focus();
});
$('#hvNo').onclick = () => $('#hvModal').classList.add('hidden');
$('#hvYes').onclick = async () => {
  const p = hvPending;
  hvPending = null;
  $('#hvModal').classList.add('hidden');
  if (!p) return;
  const r = p.kind === 'startup' ? await ff.clean.closeStartup(p.id) : await ff.clean.closeApp(p.key);
  toast(r.message, 5000);
  if (r.ok && p.kind === 'heavy') PG.heavy = PG.heavy.filter((x) => x.key !== p.key);
  if (r.ok && p.kind === 'startup') {
    const s = PG.startup.find((x) => x.id === p.id);
    if (s) Object.assign(s, { running: false, mem: 0, cpu: 0 });
    PG.heavy = PG.heavy.filter((h) => !s || !(h.path.toLowerCase() === s.exe.toLowerCase()));
  }
  renderPrograms();
};
ff.clean.onStartupFixed((list) => {
  for (const f of list || []) {
    const s = PG && PG.startup.find((x) => x.id === f.id);
    if (s) s.on = false;
  }
  renderPrograms();
  toast(`${(list || []).map((f) => f.name).join(', ')} switched ${list && list.length === 1 ? 'itself' : 'themselves'} back on to start with Windows — FrameForge switched ${list && list.length === 1 ? 'it' : 'them'} off again.`, 6000);
  refreshChanges().catch(() => {});
});
ff.scan.onProgress((p) => {
  if (!p) return;
  VIRUS.running = p;
  renderCheck();
});
ff.scan.onDone((d) => {
  VIRUS.running = null;
  if (d && d.ok) VIRUS.done = d;
  if (CK.step === 'virus') {
    CK.steps.virus = d && d.ok ? (d.cancelled || CK.cancelled ? 'stopped' : d.open ? 'found' : 'done') : 'failed';
    if (d && !d.ok) CK.note = d.message || 'The virus scan couldn’t run.';
    finishCheck();
  } else renderCheck();
});

$('#clScanBtn').onclick = () => startCleanScan('quick');
$('#clStop').onclick = () => ff.clean.cancel();
$('#clDelete').onclick = () => askClean();
$('#clmNo').onclick = () => $('#clModal').classList.add('hidden');
$('#clmYes').onclick = () => runClean();
$('#clPickSafe').onclick = () => {
  for (const c of CL ? CL.cats : []) {
    if (c.perFile) clFiles.set(c.id, new Set());
    else clPick.set(c.id, c.selectable && c.level === 'safe');
  }
  renderClean();
};
$('#clPickNone').onclick = () => {
  for (const c of CL ? CL.cats : []) c.perFile ? clFiles.set(c.id, new Set()) : clPick.set(c.id, false);
  renderClean();
};
$('#clGroups').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.clpick) {
    const c = clCat(t.dataset.clpick);
    if (!c) return;
    if (c.perFile) {
      clFiles.set(c.id, new Set(t.checked ? c.items.map((f) => f.id) : []));
      $$(`#clGroups [data-clfile^="${CSS.escape(c.id)}|"]`).forEach((b) => (b.checked = t.checked));
    } else clPick.set(c.id, t.checked);
  } else if (t.dataset.clfile) {
    const [cid, fid] = t.dataset.clfile.split('|');
    const s = clFiles.get(cid) || new Set();
    if (t.checked) s.add(fid);
    else s.delete(fid);
    clFiles.set(cid, s);
  }
  renderCleanBar();
});
$('#view-clean').addEventListener('click', (e) => {
  const show = e.target.closest('[data-clshow]');
  if (show) return ff.clean.show(show.dataset.clshow);
  const go = e.target.closest('[data-clgoto]');
  if (go) $(`.nav-item[data-view="${go.dataset.clgoto}"]`).click();
});
ff.clean.onProgress((p) => {
  if (clBusy) renderCleanRun(p);
});

/* ---------- Boot ---------- */
(async () => {
  INFO = await ff.info();
  const LINUX = !!(INFO && INFO.linux);
  if (LINUX) document.body.classList.add('linux');
  S = await ff.settings();
  TWEAKS = await ff.tweaks();
  PRESETS = await ff.presets();
  await refreshAi();
  await loadChatHistory();
  if (LINUX) {
    initLinuxPage();
    showView('linux');
    await refreshLinux();
    lxScanCaches(); // fill the space card without making the user press Scan first
  } else {
    await refreshFix();
    setInterval(() => {
      if (document.hasFocus()) refreshFix();
    }, 15000); // the Fix view is not visible while a game or another app has focus
    window.addEventListener('focus', () => refreshFix().catch(() => {}));
    refreshScan().catch(() => {});
    refreshAnim().catch(() => {});
  }
  slide = Math.max(0, PRESETS.findIndex((p) => p.id === S.preset));
  renderPresets();
  await refreshChanges();
  $('#sideVersion').textContent = `v${INFO.version}${INFO.demo ? ' · demo' : LINUX ? ' · Linux' : ''}`;
  $('#verLine').textContent = `FrameForge ${INFO.version}`;
  $('#adminBadge').classList.toggle('hidden', INFO.admin || LINUX);
  const r = await ff.rig();
  if (r) {
    if (LINUX) renderLinuxRig(r);
    else renderRig(r);
  }
  if (!LINUX) await refreshProfile();
  renderSettings();
  renderAuto(S.autoMode, INFO.active);
  const u = await ff.updateState();
  if (u) receiveUpdate(u);
  if (S.updateSource) $('#updSource').value = S.updateSource;
  overlayButtons(true);
  const st = await ff.autoState();
  if (st && st.busy) {
    busy = true;
    showRun(true);
    lever.classList.add('busy');
  }
})();

