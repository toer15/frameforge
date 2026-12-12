const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

test('the FPS tab shows live frames, frame time, temperatures and the cap', { skip: process.platform !== 'win32', timeout: 45000 }, async () => {
  const repo = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(process.env.FRAMEFORGE_TEST_ARTIFACTS || os.tmpdir(), 'frameforge-fps-live-ui-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ autoFix: false, autoCheckUpdates: false, fpsCounter: true, tempMonitor: true, fpsLimitOn: true, fpsLimit: 200 }));
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  const env = { ...process.env, FRAMEFORGE_DEMO: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  // Not hidden: the main process sends the 4 Hz FPS stream only to a visible window, exactly like a player using it.
  const child = spawn(path.join(repo, 'node_modules/electron/dist/electron.exe'), ['.', `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { cwd: repo, env, windowsHide: true });
  child.stdout.resume(); child.stderr.resume();
  let socket;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    let page;
    for (let i = 0; i < 100; i++) {
      try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((p) => p.url.endsWith('/index.html')); } catch {}
      if (page) break;
      if (child.exitCode !== null) throw Error('Demo app exited');
      await delay(100);
    }
    assert.ok(page);
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject); });
    let id = 0;
    const pending = new Map();
    const exceptions = [];
    socket.addEventListener('message', ({ data }) => {
      const event = JSON.parse(data);
      if (event.method === 'Runtime.exceptionThrown') exceptions.push(event.params.exceptionDetails.text);
      if (pending.has(event.id)) { pending.get(event.id)(event); pending.delete(event.id); }
    });
    const command = (method, params = {}) => new Promise((resolve) => { pending.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => {
      const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.error || result.result.exceptionDetails) throw Error(JSON.stringify(result));
      return result.result.result.value;
    };
    const waitFor = async (expression) => {
      for (let i = 0; i < 240; i++) { if (await evaluate(expression)) return; await delay(50); }
      throw Error('Timed out: ' + expression);
    };
    await command('Runtime.enable');
    await waitFor('typeof S !== "undefined" && !!S && !!lastStats');
    await evaluate('document.querySelector("[data-view=limiter]").click()');
    await waitFor('!document.querySelector("#view-limiter").classList.contains("hidden")');

    // The FPS number and frame time arrive on the 250 ms stream, not only on the once-a-second sensor tick.
    await waitFor('Number(document.querySelector("#limFps").textContent) > 0');
    const fps = Number(await evaluate('document.querySelector("#limFps").textContent'));
    assert.ok(fps >= 100 && fps <= 165, `demo FPS ${fps}`);
    assert.match(await evaluate('document.querySelector("#limFpsSub").textContent'), /1% low \d+ · [\d.]+ ms average/);
    const frame = Number(await evaluate('document.querySelector("#limFrame").textContent'));
    assert.ok(Math.abs(frame - 1000 / fps) < 1.5, `frame time ${frame} for ${fps} FPS`);
    assert.match(await evaluate('document.querySelector("#limLiveState").textContent'), /Live frames|Last real reading/);

    // Temperatures, load, video memory and fan/power come from the same telemetry as the overlay.
    await waitFor('Number(document.querySelector("#limGpuTemp").textContent) > 0');
    await waitFor('Number(document.querySelector("#limCpuTemp").textContent) > 0');
    assert.match(await evaluate('document.querySelector("#limGpuSub").textContent'), /Load \d+%/);
    assert.match(await evaluate('document.querySelector("#limCpuSub").textContent'), /Load \d+%/);
    assert.match(await evaluate('document.querySelector("#limVram").textContent'), /GB/);

    // The cap shown is the one FrameForge is keeping in place, and the live graph fills in.
    await waitFor('document.querySelector("#limCap").textContent === "200"');
    assert.equal(await evaluate('document.querySelector("#limLiveWarn").classList.contains("hidden")'), true);
    await waitFor('!!document.querySelector("#limGraph svg.ffo-graph polyline")');
    assert.deepEqual(exceptions, []);
  } finally {
    if (socket) socket.close();
    child.kill();
    if (child.exitCode === null) await new Promise((resolve) => child.once('exit', resolve));
  }
});
