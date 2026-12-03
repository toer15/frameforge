# FrameForge

Automatic PC best gaming performance assistant for Windows 10/11 — AMD, NVIDIA and Intel rigs.

Flip **Automatic PC Best Gaming Performance Assistance** on the Home tab and FrameForge:

1. Scans your PC (or uses the parts you picked under *Choose parts myself*)
2. Builds a profile for that exact PC and picks the boosts that fit it
3. Saves a Windows restore point
4. Applies the boosts, one by one, with every step shown live
5. Downloads the free helper tools it needs (if you allow it in Settings)
6. Opens AMD Software / the NVIDIA app and shows the driver checklist for your card
7. If overclocking is on: raises the NVIDIA power limit and shows your card's own auto-tuner steps

Flip it off and every change is put back exactly how it was.

## Windows performance mode (1.12.0)

Settings > Windows saves `windowsPerformanceMode` independently of Auto Mode and existing tuning options. The settings IPC handler validates a boolean and reconfigures `Sensors` immediately. Enabled monitoring polls every 3 seconds, limits NVIDIA fallback launches to once every 6 seconds, and requests BelowNormal Windows priority only for its two owned PowerShell sensor helpers. Disabled monitoring returns to 1-second polling and normal helper priority. Main-process telemetry continues reading the cache each second, preserving heat/game detection and scheduled-scan behavior.

`Sensors.start(vendor, { performanceMode })` is idempotent for an unchanged configuration. A generation token excludes completions from stopped readers, one in-flight fallback poll prevents overlap, and cache expiry follows the sampling interval. Priority or helper-start failures retain other available sources and produce a warning; the mode does not promise an FPS improvement or remove hardware/driver limitations.

Checks: `node --test --test-concurrency=1` (47 passing tests), including `tests/sensors-performance.test.js` and an isolated demo UI relaunch in `tests/windows-performance-ui.test.js`. A separate real-Windows smoke check verified the owned helpers' BelowNormal/Normal priorities. The release workflow runs the focused sensor tests before packaging.

## Install

Run `FrameForge-Setup-<version>.exe`. Because the app isn't code-signed yet, Windows SmartScreen will say
"Windows protected your PC" — click **More info → Run anyway**. FrameForge asks for administrator
rights because power plans, GPU scheduling and restore points need them.

## What it changes (all undoable)

| Boost | What it does |
|---|---|
| Restore point | Safety net before anything else |
| Ultimate Performance power plan | Stops CPU clocks dropping and cores parking |
| Windows Game Mode | Game gets priority; updates hold off |
| Xbox background recording off | Frees GPU encoder and disk (OBS unaffected) |
| Hardware-accelerated GPU scheduling | Needed for DLSS Frame Gen / AMD Fluid Motion Frames |
| Game task priority | Higher CPU/GPU priority for the "Games" task class |
| Raw mouse aim | Turns off "Enhance pointer precision" |
| Power throttling off | Desktops only |
| Performance visual effects | Older or low-RAM PCs only |
| Clear temp files | One-time cleanup |
| GPU power limit to max (overclock, NVIDIA) | Uses the max limit the card itself allows |

Backups are stored in `%APPDATA%\FrameForge\backup.json`.

## Cleaner tab

`src/cleaner.js` (IPC `clean:state|scan|run|cancel|show`, events `clean:progress`). The first visit to the tab scans
by itself (scanning only reads). `DEFS` lists every category: `roots(b)` (folders that exist), filters (`minAge` by
the newest of creation/last-write time, `match`, `minSize`, `maxDepth`, `skipDir`), `level` safe (pre-ticked) or
review, `procs` (skipped while that app runs), `perFile` + `method: 'trash'` for the user's own files (Recycle Bin via
`shell.trashItem`), `pre` (Delivery Optimization's cmdlet).

- Scan: walks each root without following junctions/symlinks; a folder belongs to one category only. Big-file search
  stops after 25 s (`partial`). Your-files candidates get one attribute read: OneDrive online-only files are left out,
  synced ones get a OneDrive tag.
- Clean: only files from the last scan, by id — the renderer never sends paths. Each file is re-checked (still a
  regular file inside the category's roots, same size and write time) before deleting; read-only files are retried
  after chmod; locked or changed files count as in use and stay listed. Emptied folders are removed up to (not
  including) the category roots. The Recycle Bin is emptied before the user's files are moved into it.
- After a clean: a non-undoable entry in changes.json, `cleanStats` in settings, and Fix mode's disk check is refreshed.
- Demo mode: everything lives in a sandbox — `FRAMEFORGE_CLEAN_SANDBOX`, or `<userData>/cleaner-demo` seeded with
  harmless files. `FRAMEFORGE_DEMO_RUNNING=msedge.exe,…` fakes open apps, `FRAMEFORGE_CLEAN_BIG` sets the big-file size;
  "Recycle Bin" moves stay inside the sandbox.
- Prefetch is deliberately not cleaned (Windows uses it to start apps faster). Malware is the Virus scan's job.
- **Quick / Full check** (1.10.0, renderer `startCheck` in app.js): `cleaner.scan({ mode })` → `clean:programs`
  (`src/startup.js`) → `ff.scan.start(mode)` (the Virus scan's own job, so its progress, results window and history
  are shared; a scan that is already running is reused). `CK.steps` tracks junk/programs/virus; Stop cancels the
  step that runs. Mode `full` merges each DEF's `full` overrides: Downloads at any depth, and big files on every fixed
  drive (`b.drives`) plus your own profile — drive tops skip Windows, Program Files, ProgramData, Users (other people's
  files are never listed) and other categories' folders; `pagefile/hiberfil/swapfile` are skipped. `skipPrograms`
  (`looksInstalled`) skips folders of installed games/programs: `.egstore`, `steam_appid.txt`, Unity/UE markers,
  `Paks`/`romfs`, and any non-user folder holding .exe/.dll files. Same name + size twice → `dup`.
- `src/startup.js`: one PowerShell pass reads Run / Run32 keys (HKCU, HKLM, WOW6432Node) and both Startup folders
  (.lnk targets resolved), their `StartupApproved` state (first byte even = on, odd = off), file company/description,
  then samples processes in the user's session for 2 s (CPU from TotalProcessorTime, working set). `set()` writes
  StartupApproved like Task Manager (02… on, 03 + FILETIME off) and reads it back; HKLM entries need admin. `close()`
  stops only the PIDs from the last sample that still run the same file. Heavy = ≥ 8 % CPU or ≥ 1 GB, excluding
  Windows, FrameForge and game libraries. Advice (`keep`/`maybe`/`off`) only from names: security, sound/input
  helpers, peripherals/RGB, cloud sync. Startup changes are listed in changes.json while off.
- 1.11.0 — startup switches: 1.10.0 passed `-Value [byte[]](…)` to New-ItemProperty in argument mode, so every real
  write failed and the switch flipped back (demo mode hid it). `WRITE_PS` now builds the bytes in a variable, `set()`
  reads the first byte back. Choices to keep off are saved in `settings.startupOff`; `startupWatch()` (main.js, at
  start and every minute) calls `startup.enforce()`, which switches re-enabled entries off again (changes.json entry +
  `clean:startupFixed` event) and drops entries whose Run value / startup file is gone. `belongs()`/`appDir()` match a
  program's processes by its file or its own folder (Discord's Update.exe → app-x\Discord.exe), never a shared folder;
  `closeStartup()` stops them. `FRAMEFORGE_STARTUP_TEST_ROOT` points the real code at a scratch HKCU key
  (`tests/startup-registry.test.js` copies PING.EXE as a harmless "startup app"); `FRAMEFORGE_TEST_STARTUP_WATCH` /
  `FRAMEFORGE_TEST_STARTUP_TAMPER` drive the keep-off path in the demo UI.
- 1.11.0 — drives: `src/drives.js` lists every lettered drive (Win32_LogicalDisk types 2 and 3) and maps it to its
  physical disk through WMI associations (Get-Partition missed one of two identical NVMe disks unelevated), then
  Get-PhysicalDisk for SSD/HDD (SpindleSpeed as fallback), bus and HealthStatus; wear/temperature need admin.
  `bigFiles` = fixed drives (they have a Recycle Bin), `virus` = every readable drive. The virus full scan
  (`scanjob.allDrives`) now includes USB sticks/memory cards and records `drives` in the result. The full big-file walk
  has no time limit; `rootStats` → `driveCoverage()` gives files/folders looked at per drive (your own folder counts
  toward its drive). Demo: drives C:–F:, with sandbox folders `drives\D` and `drives\E` as extra drives.
- Tests: `tests/cleaner.test.js` (also full mode, coverage and startup in demo), `tests/startup-registry.test.js`
  (real registry, scratch key), `tests/check-ui.test.js` (quick check, startup switch, Close it now, keep-off) and
  `tests/full-check-ui.test.js` (four drive types). Read-only on this PC: C: and D: (two Kingston NVMe SSDs) both
  listed and looked through completely. Not yet run against real startup entries or a real failing/USB drive.
- Tests: `node --test tests/cleaner.test.js tests/cleaner-ui.test.js` (sandbox files: locked file, junction out of
  Temp, file changed after the scan, open app, browser data next to its cache, confirm dialog, Recycle Bin move).
  A read-only scan of this PC worked (9.2 GB found in 1.5 s, unelevated); deleting on a real PC has only been run
  against the sandbox.

## Controller tab

- Sidebar > **Controller**. A dropdown (`controllerType`: auto, xbox-series, xbox-elite2, xbox-one, xbox-360, dualsense,
  dualsense-edge, dualshock4, switch-pro, joycon-pair, joycon-l, joycon-r, generic) picks the drawing; Automatic uses
  the pad that is plugged in. Old values `xbox` / `playstation` still work.
- `renderer/controller.js` draws each model (SVG), lights up pressed buttons, fills the analog triggers, and moves the stick
  dots and touchpad points. The drawing stays fixed on screen; motion sensors only feed the Live input tilt and turning-speed rows.
- Input sources: **WebHID** for Sony and Nintendo pads (main.js `allowPadHid` grants HID only for vendors 054C/057E).
  FrameForge parses the raw reports itself: DualSense/Edge 0x01 (USB) / 0x31 (BT), DualShock 4 0x01 / 0x11, Switch
  0x30 (it sends the full-report and IMU-on subcommands). No driver needed. Other pads (Xbox, generic) use the
  Gamepad API (buttons, sticks, triggers; no motion).
- Motion: Mahony filter (gyro + gravity) in a shared frame (x right, y out of the face, z toward the player; Switch axes
  are converted like SDL does). It feeds the Live input tilt/turning-speed rows; the drawing does not rotate or follow the
  pad. **Re-centre motion** resets the tilt reference used by the readout.
  Verified on a real DualSense Edge over USB (reports, gravity 1.0 g, sticks); Switch pads and the motion directions
  have not been checked on hardware.
- `src/controllers.js` still reports what Windows hands games (XInput pad = Xbox) for the status line.
- Analog triggers: the trigger fill and the moving `pad-trig` dot use the exact 0–1 value, so a slow partial press follows the physical trigger. `gamepadButton()` keeps LT/RT analog under the Gamepad API instead of letting `pressed` snap them to 1; WebHID Sony reports were already analog, and Switch triggers are digital. The trigger label shows the live percentage (e.g. `LT 37%`) through `triggerLabel()`, and the marker sits on the lower edge so it does not cover the text.
- Stick tuning: `padDeadzoneL` / `padDeadzoneR` (0–40 % of full travel, default 8), `padDeadzoneShape` (`'circle'`, `'cross'` or `'square'`, default `'square'`) and separate `padCurveL` / `padCurveR` (0 = linear, 100 = full cubic, default 60). Older settings with one `padCurve` are copied to both sticks by `settings.get()`; older settings with no shape fall back to square. `shapeStick()` applies the selected shape: **square** uses `axialDeadzone()` per axis (the original scaled square), **circle** uses the combined radius and keeps the direction while clamping diagonals to the circle, and **cross** uses a small circular centre plus straight cardinal arms that lock a near-straight press to its dominant axis; true diagonals still use the per-axis scaled deadzone. The cubic aim curve (`applyCurve`) then softens the result, and full travel still reaches the edge. `paint()` uses it for the stick dots and the Live input numbers, so the controls change what you feel while testing. The yellow stick graphic is a `<path>` drawn by `deadzonePath()` as the matching circle, plus or square; it grows with `ringRadius()` and is hidden at 0 %. Values save with the other settings, the shape is validated in `settings:set`, and Windows has no system-wide controller deadzone, so FrameForge applies the setting to its own live reading; games and Steam Input have their own deadzone fields and need the same numbers. Per-trigger deadzones use `triggerShaped()` (`padTriggerDeadzoneL` / `padTriggerDeadzoneR`, 0–40 %, default 0) on the `lt` / `rt` values before drawing, so the trigger fill, marker, percentage and Live input all show the shaped pull; 0 % leaves the raw analog value untouched. They, too, are FrameForge's own live reading rather than a system-wide controller change. Macros use `macroOn` / `macroPick` (`rapid-rt`, `rapid-lt`, `combo-ab`, `combo-ba`; default off/rapid-rt) and `macroStep()` in `paint()`: rapid fire pulses the held trigger at 8 Hz, while combos fire one step sequence on the rising edge and keep running if the trigger is released. The macro overlay only changes the drawing and Live input; the physical pad and games are untouched. `syncTriggerMap()` labels and sizes the trigger preview bars for the selected controller; `syncTriggerPulls()` fills each bar with the live physical pull on every paint frame and updates the paired `pull N%` readout beside `dz N%`, while the shaded width remains the ignored part and the bright edge marks its threshold.
- Aim curve preview: the graph in the Controller tab (`#padCurvePathL/R`, `#padCurveDotL/R`) is drawn by `curveOutput()`/`curvePath()` from the same cubic as `shapeAxis()`; blue is the left stick, yellow the right. `previewCurve(axis)` starts a 900 ms sweep on either slider change; `animateCurve()` runs from `paint()` and eases each drawn curve toward its saved value, so the lines morph and both dots follow their responses. Tests: `node --test tests/controller-input.test.js` covers the deadzone/cubic shaping, the curve math, the legacy single-curve fallback and the slider markup; `tests/controller-ui.test.js` (Windows demo) checks the sliders, saved values, the yellow ring and both animated curve lines.
- Demo mode: `FRAMEFORGE_DEMO_PAD=playstation|xbox:1|nintendo|none` fakes the detected pad.

## FPS limiter

- **FPS limiter tab** (`fpsLimitOn`, `fpsLimit`, 20–1000). It has its own nav item; the old Settings > Overlay row is
  gone. The tab shows whether RTSS is installed, whether its background helper is running, the cap RTSS is actually
  applying and how many game profiles are covered, plus **Set up and apply** for a retry. **Install RTSS automatically**
  (`limiter:install`) installs through winget without changing the cap, so the required program can be installed before
  the switch is turned on; its error stays visible on the tab for a retry. **Recommended for your PC** comes from
  `src/fpsrec.js` using the detected GPU class and display refresh rate, with **Use recommended** filling the editable
  target; slower cards get a lower target instead of the display maximum.
- A game can only be capped from inside its own process, so `src/fplimit.js` drives RivaTuner Statistics Server
  (RTSS): it writes `FramerateLimit` through `RTSSHooks64.dll` (LoadProfile / SetProfileProperty / SaveProfile /
  UpdateProfiles), reads the value back and starts RTSS. RTSS is installed from winget (`Guru3D.RTSS`) the first
  time, automatically. Missing winget is reported with the fix (install App Installer) instead of a generic failure.
- **Global and every game (1.15.0).** The RTSS SDK's global profile is the unnamed profile, so the bridge uses
  `LoadProfile("")` / `SaveProfile("")`; the `"Global"` profile is only a template and changing it did not affect
  games. The cap is also written to every existing profile in `<RTSS>\Profiles\*.cfg` that has no limit of its own —
  a cap the user set inside RTSS is never overwritten. The capped profile names come back in
  `settings.fpsLimitProfiles`, so switching the limiter off puts back exactly those and nothing else.
- **RTSS's own limiter is switched back on (1.15.0).** Some installs/tools set `RTSSHOOKSFLAG_LIMITER_DISABLED`
  (`4`) in RTSS's hooks flags, which makes `FramerateLimit` do nothing. The bridge clears only that bit
  (`SetFlags(0xFFFFFFFB, 0)`), reads it back with `GetFlags`, and notifies the RTSS GUI. It repeats this through the
  32-bit `RTSSHooks.dll` as well, because the flag lives per hook context.
- `limiterWatch()` (main.js) re-checks every minute and after start; if RTSS was closed or the number changed it puts
  the cap back. A failure is retried after 2, 4, 8, 16, then every 30 minutes — it is never abandoned. If applying
  fails when the user flips the switch, the switch turns back off and says why.
- `tools.resolveWinget()` finds `winget.exe` at `%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe` when it is not on
  the PATH an elevated process inherits (measured on the owner's PC: `Get-Command winget` empty, the alias present),
  and every winget install goes through it.
- Demo mode simulates RTSS in memory. The bridge's 64-bit and 32-bit PowerShell compilation and missing-DLL paths are
  tested; hooking a real game and a lobby has not been run against a physical RTSS install.

## FPS counter and temperatures

- **FPS**: uses PresentMon by Intel (open source). Works with DirectX, Vulkan and OpenGL. The overlay shows
  on top of games in *borderless* or *windowed* mode — not exclusive fullscreen.
- **Everywhere, always live**: menus, lobbies and matches all present frames, so all of them are
  measured; the counter no longer waits for `gamewatch` to call something a game. The app that is actually
  drawing wins: a game beats browsers, launchers and Discord, and a live app beats one that stopped presenting
  (so alt-tabbing does not freeze the number). `FpsReader.read()` marks a reading `live: false` when its last
  frame is more than 1.2 s old and holds that last real reading for 5 s across a loading screen or a lobby →
  match switch; after that it returns null (a dash) instead of inventing a number.
- **Self-healing engine**: `telemetryTick()` calls `fps.ensure()` every second while the counter is on, so a
  PresentMon that exited (driver update, ETW session reset) starts again without restarting FrameForge.
  `FpsReader` restarts with 4→8→16→30 s backoff, resets it once frames flow, ignores a stop it made itself,
  and keeps PresentMon's stderr in `lastError` (shown by Home as “The FPS engine stopped — retrying”).
- **FPS math**: counted from the frame times themselves over the last second (the same method as
  RTSS / MSI Afterburner). 1% low = the slowest 1% of frames over the last 10 seconds.
- **Hardware detection**: one Windows WMI pass (`Win32_Processor`, `Win32_VideoController`,
  `Win32_PhysicalMemory`, `Win32_OperatingSystem`, `Win32_BaseBoard`, the display mode and the graphics
  driver's 64-bit `HardwareInformation.qwMemorySize`) is the primary source — about 1.6 s, the data Task
  Manager shows. `systeminformation` is only started when WMI is broken or a class is empty; it serializes its
  own PowerShell calls, so it is the slow fallback. Every call is time-boxed, `scan()` always returns a complete
  rig, and names are cleaned (`Intel(R)`/`(TM)`/`GenuineIntel`). CPU threads and base clock, RAM type/speed/
  sticks, display resolution/refresh, Windows build (`24H2`…) and laptop/desktop all come from the same pass.
- **Temperatures**: only real sensors. NVIDIA GPU temps come straight from the NVIDIA driver. CPU temps
  and AMD GPU temps come from LibreHardwareMonitor (AMD: Tdie/Tctl die sensor, Intel: CPU Package).
  Windows' own "thermal zone" reading is deliberately not used — it's a motherboard sensor that is often
  20–30 °C off. Each number on Home says where it came from.
- With several graphics chips (e.g. Ryzen built-in graphics + a Radeon card) a dedicated card always beats
  processor graphics (Intel Arc A/B counts as dedicated, Iris/UHD and “Intel Arc Graphics” as integrated),
  then the card with the most video memory. WMI's 32-bit `AdapterRAM` is never used for VRAM (it wraps at 4 GB);
  the driver registry's 64-bit value is. Tests: `tests/fps.test.js`, `tests/hardware.test.js`.
- Toggle the overlay in-game with **Ctrl+Shift+F** (changeable on the FPS limiter tab).

## The overlay and its studio (1.17.0)

- **One renderer, three users.** `renderer/overlay-core.js` turns a `stats` message plus the `overlay*` settings into
  an HTML string (`FFOverlay.html`). The overlay window (`renderer/overlay.html`), the live preview on the FPS
  limiter tab and `tests/overlay.test.js` all call it, with `renderer/overlay.css` (every class starts `ffo-`).
  `normalize()` is the single place that decides what a valid setting is; `settings:set` in `main.js` runs every
  incoming `overlay*` value through it, so nothing invalid reaches `settings.json`.
- **Styles**: `panel`, `list`, `bar`, `mini`. **Items** (`overlayItems`): fps, low, frametime, graph, stability, cap, game,
  gpuTemp, gpuLoad, vram, gpuPower, gpuFan, gpuClock, cpuTemp, cpuLoad, cpuPower, ram, meters, time. Look:
  `overlayAccent` (#rrggbb), `overlayScale` (60–200 %), `overlayOpacity` (0–100 %, under 15 % draws text only),
  `overlayFont` (orbitron | rajdhani | mono), `overlayCorner` (notch | round | square), `overlayMargin` (0–300 px),
  `overlayPosition` (six spots). `fpsCounter` and `tempMonitor` still decide whether the FPS half and the hardware
  half exist at all.
- **FPS stability** is an optional `overlayItems` toggle, also available as a direct switch in the FPS limiter tab. Its short live trace compares FPS with the recent median; it is green within 5% (or 3 FPS) and red beyond that tolerance.
- **No invented numbers.** `model()` adds a row only when its reading is a finite number, so a card that reports no
  fan speed simply has no fan line. A fan at 0 RPM is a reading and is shown. With no game presenting, FPS is “—”.
- **New readings.** `src/sensors.js` now also picks, for the main graphics card, `gpuPower`, `gpuFan`, `gpuClock`,
  `gpuMemClock`, `vramUsed`, `vramTotal`, and `cpuPower`, from the same LibreHardwareMonitor query (the WMI filter
  and the web-server flattening were widened; `nvidia-smi` adds memory and power as a fallback). `main.js` adds
  `ramUsed` / `ramTotal` from Windows itself and `cap` (the limiter's number while it is on).
- **Window.** The overlay page measures its drawing and sends `overlay:size`; `main.js` resizes the click-through
  window to exactly that and places it (`placeOverlay`), then shows it. It is never animated and only redraws when a
  `stats` message arrives.
- **Studio** (`#overlayGroup` on the FPS limiter tab, `renderOverlayStudio()` in `renderer/app.js`). The FPS counter,
  hardware readings and shortcut controls moved here from Settings (which keeps a button to this tab). Sliders and
  the colour picker update the preview while dragging and save on release. The preview uses this PC's live readings;
  only the FPS numbers are examples while no game is running. Chips for readings this PC doesn't report are shown
  faded, and a hint offers PresentMon or LibreHardwareMonitor when one is missing.
- Tests: `tests/overlay.test.js` (drawing rules), `tests/sensors-extra.test.js` (sensor picking; on Windows it also
  parses the helper script with Windows PowerShell), `tests/overlay-ui.test.js` (the real app in demo mode: the
  switches' new home, every control reaching the real overlay window, and the window fitting its content).
- Not yet seen on real hardware: the extra sensor names on a physical NVIDIA, AMD and Intel card (they follow
  LibreHardwareMonitor's naming), and the overlay over an actual game.

## Presets (the slideshow on Home)

Pick a goal, then flip Auto Mode on. FrameForge applies that preset — adjusted to the PC it runs on
(a laptop never gets the battery-draining power boosts, an old graphics card never gets GPU scheduling).

| | Competitive | Best performance | Balanced | Best graphics | Extreme Performance |
|---|---|---|---|---|---|
| Power plan, game priority, Game Mode, games on fast GPU | ✓ | ✓ | ✓ | ✓ | ✓ |
| No power throttling, plain Windows visuals, Chris Titus tweaks | ✓ | ✓ | | | ✓ |
| No notifications / Sticky Keys pop-ups | ✓ | | | | ✓ |
| Raw mouse aim | ✓ | ✓ | ✓ | | ✓ |
| Auto HDR | | | | ✓ | |
| Driver checklist | Reflex/Anti-Lag, V-Sync off | Low latency, perf upscaling | Quality upscaling | High-quality textures, sharpening | Max power limit + Reflex/Anti-Lag |
| Windows Search indexing off | | | | | ✓ |
| Delivery optimization off | | | | | ✓ |
| Diagnostics & telemetry off | | | | | ✓ |
| Memory compression off | | | | | ✓ |
| SysMain (Superfetch) off | | | | | ✓ |
| Game process priority boost | | | | | ✓ |
| Timer resolution, core parking, menu delay | | | | | ✓ |

Switching preset while Auto Mode is on moves the PC over right away, undoing boosts the new preset doesn't use.

## What FrameForge changed

Every change is saved to `%APPDATA%\FrameForge\changes.json` with the time, preset, a plain summary and the
exact before → after value (registry key, power plan, games, etc.), and listed on Home — still there after a
restart. After a PC restart Auto Mode switches itself off and the changes stay active. Turning Auto Mode
off asks: **Keep my changes** or **Undo everything**. "Undo all changes" puts everything back any time.

## The assistant (Auto Mode)

Auto Mode runs as a list of steps in the background. It changes settings directly — it never takes
over your mouse or keyboard — so you can keep using your PC while it works.

- **Stop** any time with the Stop button, by flipping the switch, or from the tray icon. It finishes the
  step it's on (so nothing is left half-changed) and keeps what's done. Use "Undo all changes" to undo it all.
- Downloads come only from verified sources: Microsoft's winget store (hash-checked) and the official
  GitHub pages of PresentMon (Intel) and LibreHardwareMonitor. If a vendor has no verified automatic
  install (AMD's driver app), FrameForge opens the official download page instead.
- It finds your Steam and Epic games and sets each one to run on the high-performance graphics card.
- **Chris Titus Tech's Windows Utility**: downloads winutil from Chris Titus's official GitHub release and
  runs his Minimal / Standard / Advanced preset in winutil's own headless mode (no window). Pick the preset in
  Settings. These tweaks are NOT undone by turning Auto Mode off — use the restore point FrameForge makes
  first, or winutil's own Undo (Settings › "Open Chris Titus tool").

## Game Booster and the FPS plan (1.14.0)

- `src/booster.js` — the Tweaks switch `game_priority_boost` used to save a flag and nothing else. `Booster.tick()` is
  called from `telemetryTick()` once a second. While a game runs (PresentMon's app name, or — with the FPS counter
  off — an installed game's .exe once the graphics card has been busy for 20 s) one PowerShell pass sets the game to
  High and the processes in `BACKGROUND` (browsers, launcher web helpers, file sync, Widgets) from Normal to Below
  Normal. It re-runs once a minute to catch new helper processes, and restores every PID it changed (same name,
  still at the priority FrameForge set) when the game is gone, the switch goes off, or FrameForge quits. Never
  Realtime; never voice chat, streaming, music or anti-cheat; nothing is touched when no game is found. Process
  names are whitelisted by `cleanName()` before they reach a script. Home shows the state (`stats.boost`, `boost`
  event). `tests/booster.test.js` covers the logic with a simulated PC and, on Windows, runs the real scripts
  against copies of PING.EXE — that test is part of the release build.
- `src/frameplan.js` — `plan(rig, { on })` builds "Biggest FPS gains for your PC" on Home from the detected parts:
  driver frame generation (Smooth Motion on RTX 40/50, AFMF 2 on RX 6000+ and Radeon 700M/800M), the upscaler the
  card has, Resizable BAR for Arc, RAM below its rated speed, the Intel fast-core tweak, Game Booster and a frame cap
  3 FPS under the refresh rate. Gains are worded as the ranges makers and reviews report; nothing is measured or
  promised. Items FrameForge can do carry a button (`ff.tw.set`), the rest say where to click.
- New tweaks in `src/tweaks.js`: `hybrid_pcores` (powercfg SCHEDPOLICY / SHORTSCHEDPOLICY = 2, vetoed on non-hybrid
  CPUs), `edge_bg_off`, `chrome_bg_off`, `widgets_off`, `suggestions_off`, `start_web_off`, `folder_discovery_off`,
  and two that are never recommended or part of a preset: `mpo_off` and `vbs_off` (Memory Integrity; switching it
  back on without a backup is left to Windows Security, which checks drivers first).
- UI: the 1.14 look is one layer at the end of `renderer/styles.css`. Home's bars use transforms and the Auto Mode
  switch no longer animates forever (Home went from ~36 layouts a second to ~2); hidden or minimized windows get
  `stats` every 5 s. Sparklines are canvases drawn once a second while Home is visible. Tweaks has a search box
  and On / Off / Recommended filters (`applyTwFilter`).
- `.github/workflows/test.yml` runs the tests on Windows for every branch and pull request.
- Not yet run on real hardware: the new registry tweaks (they use the same `registryTweak` path as the others),
  and Game Booster against a real anti-cheat game.

## Fix mode by itself (1.14.1)

- `src/bgfix.js` holds the rules, `backgroundFix()` in `main.js` applies them. A problem is tried when its moment is
  right (`bg`: `game` any time, `quiet` no game, `idle` 5+ minutes away) and it is due: never tried, or 5 minutes
  after the first failed attempt, 30 after the second, 6 hours after every later one. Fixed or vanished problems
  are forgotten. Before 1.14.1 the wait was a flat 6 hours, it started even when the run was skipped because
  something else was busy, and the immediate retry of a failed tweak also started it.
- It runs at start (8 s), every 2 minutes, 6 s after Auto Mode finishes and when the Fix tab asks for its list. If
  Auto Mode, a repair or another fix is running it comes back every 15 s (up to 20 times).
- `whenFixed()` gives every item `when: { kind: 'soon' | 'wait' | 'you', text }`, shown under the problem.
- Since 1.14.2 (the owner's decision: everything in the list is done for the user) these have a `bg` too:
  `security` and `threats` (`quiet`; only verdict `real` is quarantined, and it can be restored), `insight_laptop`
  (`game`), and `vendor_app` for AMD (`idle`, only with “Download performance tools” on). What stays without `bg`:
  steps skipped for missing admin rights, and AMD's driver app when downloads are off — the tab calls those
  “One click fixes it”, not “Fixes itself”.
- `restartNeededFor()` asks the tweak's current definition, so a tweak marked `reboot: false` stops asking for a
  restart even if an older version recorded one.

## Game detection (1.14.3)

- `src/gamewatch.js` — `gameRunning()` used to be true whenever the FPS reader saw any frame, and with the FPS
  counter on something always draws (browser, Discord, Spotify), so every `quiet`/`idle` background fix, the
  scheduled scans and auto-restart waited forever. `GameWatch` counts a game only when an app that is not a known
  desktop app presents 20+ FPS for 10 s in a row, or — with no FPS data — the GPU is at 70 %+ for 20 s; it stays
  “running” for 60 s after it was last seen. The Game Booster only gets an app name that passes the same test.
- Fix tab: items are grouped (handled by FrameForge / “Only you can do these” / “Not available on this PC”), the
  nav badge counts only the first group, and `fix:list` returns `activity` (what the background fixer tried, with
  the result) and `game` (what it is holding back for).
- A Tweaks-tab tweak that still fails on the third background attempt is set aside with `markUnavailable()`.

## Fix mode that really fixes (1.14.4)

- `isAdmin()` (`src/util.js`) asked `net session`, which also fails when the Server (LanmanServer) service is not
  running — common on gaming PCs. The app then believed it had no rights, so `backgroundFix()` returned before
  trying anything and the Fix list never went down. It now reads the process token
  (`WindowsPrincipal.IsInRole(Administrator)`), falling back to `net session` only if PowerShell itself is unusable.
- A registry tweak value may be marked `optional: true` (`registryTweak` in `src/optimizer.js`): it is written
  best-effort, never decides `isOn()` and never fails `apply`/`revert`. `widgets_off` uses it for the machine policy
  (`HKLM\SOFTWARE\Policies\Microsoft\Dsh` — Windows can refuse it even to administrators) and adds the per-user
  values `HKCU\Software\Policies\Microsoft\Dsh\AllowNewsAndInterests` and `...\Explorer\Advanced\TaskbarDa`, so the
  tweak really turns Widgets off either way. This is what the owner's PC had stuck as “Access is denied.”
- With “Fix problems by itself” on, Fix mode may download the tools a fix needs even when “Download performance
  tools” is off: a missing tool is part of the fix (`dlOk = autoDownloadTools || autoFix` in `fixList()`).
- A problem other than a tweak that failed three times now records `settings.setAside[id] = { n, at, message }`; the
  Fix tab repeats Windows' own reason (“Windows said: …”) and keeps retrying at the 6-hour cadence instead of
  promising a fix forever with no visible progress (`whenFixed()` in `src/bgfix.js`). Entries vanish when the
  problem does.
- New tests: `tests/fplimit.test.js` (profile discovery), `tests/bgfix.test.js` (the “still here” wording).

## The “it fixes itself” label, and current-only scan results (1.15.0)

- **The Fix tab only says “Fixes itself” when the background fixer really gets a turn.** `bgfix.autoFixable()`
  requires a fix strategy **and** a `bg` level; `not_admin` is now `bg:false` because it needs a click. A restart is
  automatic only when `autoRestart` is on **and** FrameForge has pending restart changes of its own — a Windows-update
  restart stays manual. Before this, `strategies.length > 0` or merely having the restart setting on marked manual
  problems as automatic, so they sat in the list forever.
- **The results popup lists only this scan.** `scanjob` no longer merges Defender's history, and `unseen()` removes a
  current detection that was handled before. `markHandled()` records quarantine/delete/keep/allow; restoring a file
  clears its handled mark so it appears again. Kept and allowed detections stay out of later scans.
- Tests: `tests/bgfix.test.js` covers the auto-fix policy, `tests/fix-recovery.test.js` proves the background run
  retries a failed step, and `tests/scan-new.test.js` covers the handled/restored filter.

## Tweaks tab

42 tweaks in five groups (input lag, CPU, graphics & games, network, Windows & background), each a switch
with a short explanation, a "recommended for your PC" flag and the exact settings it changes. Switches read
the real state from Windows (registry, powercfg, services, MMAgent) — language-independent, so it works on any
Windows language. Switching on saves the previous values first; switching off restores them, or sets the
Windows default if Windows already had it on. All tweaks share Auto Mode's undo, change list and Fix mode.

`src/tweaks.js` defines them. Power-plan tweaks change the active plan's plugged-in (AC) values only.

## Fix mode

A built-in fixer (no AI service or key — offline logic). `fixList()` in main.js detects problems: failed Auto Mode
steps, display below its max refresh rate, tweaks Windows reverted, drive C: almost full, missing tools or driver
app, hot CPU/GPU (sustained 30 s, per-CPU limits), RAM at the slow default, a single RAM stick, pending restarts,
not running as admin.
Each problem has **strategies** (fixes tried in order — after each one the problem list is rebuilt to check it's
really gone) and/or **manual** steps from `src/guides.js`, tailored to the motherboard brand and CPU/GPU vendor.
"Fix everything automatically" streams a live report (`fixall` events). If admin rights are missing it restarts
elevated last and resumes by itself (`resumeFixAll`). Repair tools: clear shader caches, reset network,
DISM + SFC, turn on System Protection.

- **Background fixing** (`backgroundFix`, setting `autoFix`): runs 25 s after start and after every 2-minute
  re-check. Each problem has a `bg` level — `game` (safe mid-game), `quiet` (not while a game runs), `idle`
  (user away 10+ min) — and is tried at most once per 6 hours. Games are detected from PresentMon FPS or
  sustained GPU load; idle time from `powerMonitor.getSystemIdleTime()`.
- **Restarts** (`restartCountdown`, setting `autoRestart`): countdown modal (Restart now / Cancel), then
  `shutdown /r /t 0` (no `/f`, so unsaved work can block it). Before restarting, a `FrameForge Resume` logon task
  (highest rights) or HKCU RunOnce starts FrameForge with `--resume-fix` to finish. At most one automatic restart
  per 3 hours. In the background only for FrameForge's own pending changes, after 20 min idle with no game.
- **Restart into BIOS**: `shutdown /r /fw /t 0`; the RAM speed is saved first (`biosCheck`) and compared after.
- **Chris Titus**: `runWinutil` attributes real errors to the tweak that was running (`failedIds`); the
  `ctt_isolate` fix adds them to `cttSkip` (or tests tweaks one by one) and runs the rest.
- **Hot NVIDIA GPU**: `gpu_cool` sets the power limit to 90 % of default (re-applied at start; NVIDIA resets it on
  reboot). **AMD Software**: `tools.amdDriverInstall` reads the download link from AMD's page for the card, downloads
  from drivers.amd.com (Referer required), checks the Authenticode signature is AMD's, and starts AMD's installer.

## Virus scan

`src/scanner.js` + `src/scanjob.js`. The engine is Microsoft Defender's, driven through `MpCmdRun.exe` (newest copy
under `ProgramData\Microsoft\Windows Defender\Platform\<version>`):

- **Quick**: files from running processes, Run/RunOnce keys, scheduled tasks and services (outside `C:\Windows`),
  plus Downloads, Desktop, Temp, AppData\Roaming, Startup, Public and browser extension folders; then Defender's
  own quick scan (`-ScanType 1`) for memory/boot/registry. **Full**: every fixed drive (`Win32_LogicalDisk`
  DriveType 3). **Custom**: one folder.
- Files are counted first (`walk`, skipping junctions/symlinks and cloud placeholders) and split into scan jobs
  (`planChunks`, ~120 jobs). Each job is `MpCmdRun -Scan -ScanType 3 -File <path> -DisableRemediation` (detect only:
  nothing is changed; detections are printed and parsed by `parseMp`). Progress and ETA come from the counted
  files and a learned files-per-second rate (`settings.scanRate`).
- **False-positive check** (`verdict`): signature (Get-AuthenticodeSignature), CIRCL hashlookup of the SHA-256
  (NSRL + Windows builds; setting `scanHashLookup`), detection name (named family vs generic/`!ml`), file location.
  Verdicts: real, unsure, pua (unwanted), fp (false positive), test (EICAR).
- **Results are only this scan (1.15.0).** Defender's history is no longer merged, so a detection that has already gone
  or was handled cannot come back on every run. A detection the user already handled (quarantine, delete, keep &
  allow, leave in quarantine) is remembered in `scan-seen.json` (`markHandled()`), and `unseen()` drops it from the
  current scan too. Restoring a file clears the handled mark. A quarantined or deleted file that is active on disk
  again is shown again. The results window lets the user pick per item:
  quarantine (FrameForge's own: XOR-encoded in `ProgramData\FrameForge\Quarantine`, SYSTEM/Admins only), delete
  (running copies stopped first; locked files via `PendingFileRenameOperations`), keep, keep & allow (Defender
  exclusion for that exact file), or for Defender-quarantined items leave/restore.
- **Delete all** immediately calls the shared renderer `applyResults()` with only unfinished, deletable
  real/unsure/PUA/test detections. It does not apply other choices (including false-positive actions or restores).
  Other per-item choices still use **Do it**. Both paths lock controls while working, refresh the result list,
  preserve failed-item messages and permit retries. `scanjob.apply()` skips completed detections, so a stale
  request cannot delete a replacement file at an already handled path. `node --test tests/scan-results.test.js`
  runs the Electron demo UI against harmless real files in isolated user data, including a deliberate deletion
  failure and retry. Set `FRAMEFORGE_TEST_ARTIFACTS` to choose where test data is kept.
- Protection checks (`checks`/`fixCheck`): real-time protection, Defender-off policies, risky exclusions, hosts-file
  hijacks, proxy, firewall, UAC, plus Defender features (behaviour monitoring, IOAV/script/archive scanning, cloud
  protection `MAPSReporting`, PUA blocking, Tamper Protection, optional Controlled folder access). Also shown in Fix
  mode (`security`, `threats`). The protection banner on the tab is computed in `renderProtBanner()` (app.js) from the
  engine status, these checks, open detections and the age of the last scan.
- **Pause / resume** (`pause`, `resume`, `autoPause` in scanjob.js): workers stop picking new jobs (running ones finish);
  paused time is left out of elapsed time and the speed estimate. main.js auto-pauses a *background* scan every 15 s
  while a game runs or the user is active (idle < 1 min). The scan holds a `powerSaveBlocker` so Windows doesn't sleep.
- **Live feed**: `snapshot().recent` has the newest 6 detections. **History**: `scan-history.json` (40 newest scans,
  `scanjob.history()`); **report**: `scanjob.report()` → text saved from the results window (`scan:export`).
- Custom scan takes a folder, a drive (`scan:drives`) or one file (`scan:pickFile` → one scan job).
- **Scheduled scans** (`autoScanTick` in main.js, every 2 min): settings `scanSchedule` (quick: off/daily/weekly/biweekly/
  monthly; `autoScan === false` from older versions also means off) and `scanFullSchedule` (full). Needs 10+ min idle,
  no game, charger plugged in, no Auto Mode/Fix run; a due full scan covers the quick scan; after an attempt nothing
  starts again for 6 hours. Background scans use 1–2 scan processes at below-normal priority. Independent of Fix mode.
- Known-software lookup returns `listed | notlisted | off | failed | nohash` (`knownLookup`); only real answers are cached.


**Tweaks that can't be verified.** A tweak may define `available()` (power-plan tweaks do: the setting must be readable in the active plan) — if it's false the tweak is reverted quietly and set aside in `lockedTweaks` (`settledOff`/`markUnavailable` in main.js). Fix actions that switch tweaks on go through `applyAndVerify` (re-reads the real state; unverifiable → set aside). Tweaks with `reboot: true` aren't listed as reverted until the restart after they were applied. `mem_compression` runs Enable/Disable-MMAgent through `mmAgent()`, which starts SysMain temporarily when it is disabled.

**Notes from the full audit (1.3.3).** `visual_effects` writes the real switches (UserPreferencesMask best-performance value, DragFullWindows, MinAnimate, ListviewShadow/AlphaSelect, TaskbarAnimations) and calls `UpdatePerUserSystemParameters` so it applies live. `game_gpu` uses `games.findGames()` (Steam, Epic, GOG/Ubisoft/EA/Battle.net registry entries, X:\XboxGames, X:\Riot Games, X:\GOG Games, X:\Games) and `isOn()` reads the whole UserGpuPreferences key with one `reg query` (`registry.list`), using a 10-minute cached game list. Helper-tool downloads are checked against the `digest` GitHub gives each release asset. `setStartWithWindows` / `registerHotkey` return whether Windows accepted the change; `settings:set` then returns `_error` and the UI shows it.
## Windows animations

`src/animations.js`: SystemParametersInfo (via a small C# helper run with PowerShell `Add-Type`) for minimize/
maximize animation, client-area "Animation effects", menu/tooltip/combo/list animations and fades, UI effects;
plus TaskbarAnimations, MinAnimate, VisualFXSetting=3 and the DWM `DisallowAnimations` policy. Setting
`animations` ('on'/'off'); `enforceAnimations()` re-applies it at start, after Auto Mode and whenever `animWatch()` (main.js, every 8 s) sees the registry fingerprint from `animations.fingerprint()` change — plus a full check every minute; after 5 re-applies in 5 minutes it checks once a minute only. Animations On also drops the `visual_effects` boost (`dropVisualEffectsBoost`).

In 1.3.4 the switch also applies and reads `SPI_SET/GETDRAGFULLWINDOWS`, so dragging shows live window contents
when On and an outline when Off. On restores the other Performance Options effects (shadows, font smoothing,
selection effects and thumbnails). Off leaves these static effects alone. Transparency stays under its separate
tweak. Native SPI getters report an unknown value on failure; `get().on` requires all controlled animations and
effects plus an unblocked policy, while `get().off` requires every controlled animation and dragging to be off.
`set()` checks command success and native readback, returns per-effect details, and failed changes are logged as
needing attention. Auto Mode skips the conflicting visual-effects boost while animations are On. SPI changes
use save-and-broadcast flags; Explorer settings receive WM_SETTINGCHANGE notifications (some shell effects
still need sign-out). Apps with their own visual effects can have separate settings.

Regression checks: `node --test tests/animations.test.js` covers missing dragging effects, enforcing the saved
choice, both toggle directions, native failures and demo tampering. Native tests on this PC verified animation,
dragging and visual-effect readback and restored the original snapshot. Changing the protected animation
policy could not be verified from the unelevated development shell; installed FrameForge requests elevation.

## AI chat

In 1.5.0, `aiUninstallBtn` is grouped with the local installed badge and uses red text. It is shown for a ready
Ollama model and disabled during replies or model operations. IPC `ai:uninstall` refuses an active AI request;
`localAi.uninstall()` locks model operations, resolves only the selected name/tag from `/api/tags`, unloads it
with `/api/generate` (`keep_alive: 0`), deletes it with `DELETE /api/delete`, then verifies it no longer appears.
The operation preserves other tags/models, Ollama itself, settings and chat history. The UI refreshes to Install
after success. List-read failures and a still-present model are errors, not successful removal. Tests cover
the API sequence/failure/locking with simulated responses and install-uninstall-reinstall in the demo UI;
real installed-model removal has not been tested on this PC.

In 1.4.0, user text messages have stable UUIDs (legacy history is migrated on read). `chatView()` exposes the
IDs only on user bubbles; each bubble has a three-dot details menu for edit/delete. Inline edits save in place
without regenerating replies; delete removes only that user's visible message. IPC `ai:edit`/`ai:delete` checks
the user-message ID and refuses changes while `aiAbort` is active. Whitespace-only edits are refused.

`ai.changeMessage()` saves atomically to chat.json. A deleted turn retains only an empty content array and
deletion metadata, so its original text is removed while existing assistant/tool-use/result turns remain valid.
`ai.modelHistory()` strips local IDs/metadata and substitutes a short deleted-message marker for either provider.
Failed or stopped requests keep the user's sent message. `ai:start` events supply the persisted ID to the
optimistic user bubble. `extra.presetOff` is initialized before startup checks, allowing immediate AI requests.
`tests/chat-history.test.js` covers persistence and tool-pair preservation; `tests/chat-message-menu.test.js`
exercises the Electron UI and a localhost simulated Ollama response, including busy guards and failure recovery.

A chat tab powered by Claude (Anthropic) with your own API key from console.anthropic.com (stored
encrypted with Windows DPAPI), or a free local model through Ollama. The model menu at the top right of the chat
lists both; for a local model that isn't there yet an **Install** button appears. `src/localai.js` installs Ollama
(winget `Ollama.Ollama`, or the GitHub release checked against GitHub's SHA-256 digest), starts it, and pulls the
model through Ollama's `/api/pull` with live progress. Every message carries a live snapshot
of the PC — hardware, sensors, preset, every change with exact before/after values, and the Fix mode list.
With Claude it can also act — switch preset, run or undo Auto Mode, fix a problem, run a repair, open the
Chris Titus tool — and every action that changes the PC shows an **Allow / Don't allow** card first.

## In-app updates

In 1.3.6, `src/updater.js` handles ready-update quit events itself, always using
`quitAndInstall(true, true)` and explicitly setting `autoRunAppAfterInstall`. The library's default
auto-install-on-quit path is disabled because it does not request relaunch. Before installing,
`src/update-relaunch.js` writes a one-use target-version handoff in user data (expires after 24 hours).
The new version consumes it, or recognizes NSIS's `--updated`, and overrides `--hidden`. It shows and focuses
the main window at both ready-to-show and did-finish-load to handle Windows launchers that suppress the first
show request. Early second-instance requests are saved until the window exists. Ordinary hidden startup is
unchanged. Installer errors clear the handoff and leave the app usable.

`build/installer.nsh` additionally relaunches silent `--updated` installs without `--force-run`, covering older
versions' quit-time installs. It uses the existing installer launch link and passes `--updated`; the normal
forced-run path still handles itself. Unit tests cover quit/install flags and marker lifetime; Windows demo
tests inspect the real window visibility for hidden startup, update flags, hidden launchers and saved handoffs:
`node --test tests/update-relaunch.test.js tests/update-window.test.js`.

The **Auto update** switch sits directly below the Settings update card and uses the existing
`autoCheckUpdates` preference, preserving users' saved choices. When On, installed copies check
`toer15/frameforge` at startup, every five minutes while focused (30 minutes while inactive), and on return
with a one-minute minimum gap. Enabling the switch checks immediately. Off stops automatic checks and
automatic renderer popups; manual checks and downloads remain available. A newer release downloads in the background, is checked against its SHA-512 fingerprint (a
tampered file is thrown away), and a popup offers **Update now** — a silent install that reopens the app in
about 10 seconds. When the app is hidden in the tray, a Windows notification appears instead. If the user
picks **Later**, the update installs when FrameForge quits.

The renderer keeps the latest update state and announces each version once per session while the document
is visible and focused. Updates found in the tray are announced on return. Later/Escape do not reopen the
same version for download progress or completion; an already open popup still receives progress updates.
Explicit manual checks can show a popup with Auto update Off. `tests/auto-update.test.js` verifies polling
cadence with a simulated clock and exercises the persisted toggle and popup policy in the Electron demo.

**Publishing a new version**
1. Raise `"version"` in `package.json` (e.g. `1.0.5`).
2. Write what's new in `release-notes.md` — it's shown in the update popup and on the release page.
3. Push to `main`.

`.github/workflows/release.yml` sees the new version, builds the installer on GitHub's Windows servers and
publishes the release with `latest.yml` attached. Every installed copy then picks it up by itself.

## Develop

```
npm install
npm start          # real mode on Windows and Linux; demo mode with sample data on macOS
npm run dist       # builds dist/FrameForge-Setup-<version>.exe
npm run dist:linux # builds the AppImage and the .deb into dist/
```

Set `FRAMEFORGE_DEMO=1` to try the UI without touching the system. On Linux the demo flag intentionally
does not apply to the Linux engine: `src/linux.js` still reads the real machine, and its tests use a
sandboxed `/sys` and `/proc` tree instead of a fake mode.

## Code map

- `main.js` – app window, tray, overlay, Auto Mode flow, settings
- `src/optimizer.js` – every boost, with apply + undo
- `src/profile.js` – picks boosts for each PC, finds bottlenecks, overclocking plan
- `src/hardware.js` – CPU/GPU/RAM/display detection
- `src/fps.js` – PresentMon FPS reader
- `src/sensors.js` – temperatures and load
- `src/tools.js` – downloads PresentMon and LibreHardwareMonitor from their GitHub releases, runs winutil,
  winget installs, verified big downloads (SHA-256 / Authenticode), AMD Software installer
- `src/localai.js` – installs and starts Ollama and downloads local AI models for the chat
- `src/scanner.js`, `src/scanjob.js` – virus scan (Defender engine), false-positive check, quarantine, protection checks
- `src/cleaner.js` – Cleaner tab: finds junk and big old files, deletes only what the user ticked
- `src/startup.js` – Cleaner checks: programs that start with Windows (on/off, kept off) and programs using a lot right now
- `src/drives.js` – every drive (SSD, HDD, external, USB) with type and health, for the Full check and the virus full scan
- `src/animations.js` – the Windows animations switch
- `src/linux.js` – real Linux engine: hardware/sensors from `sysfs`/`procfs`/`hwmon`, the 27-setting
  tuning catalog (including the 1-second-hitch set), optional per-device refusal handling, restart routing
  with bounded fallbacks, Auto-Mode-owned autostart gating, backup/undo, the Linux Game Booster and the
  cache cleaner
- `src/booster.js` – Game Booster: game priority up, background apps down, while a game runs
- `src/frameplan.js` – the hardware-specific “Biggest FPS gains for your PC” list on Home
- `src/guides.js` – step-by-step instructions for what no app can do (BIOS, cables, dust)
- `src/updater.js` – update checks, download, fingerprint check, popup events
- `src/games.js` – finds installed Steam and Epic games
- `.github/workflows/release.yml` – builds and publishes a release when the version in package.json changes
- `renderer/` – the UI
