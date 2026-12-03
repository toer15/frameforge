# FrameForge

**Automatic gaming performance for Windows 10/11 and Linux — AMD, NVIDIA and Intel.**
Made by TwicyTom.

### ⬇️ [Download the latest version](https://github.com/toer15/frameforge/releases/latest) &nbsp;·&nbsp; 🌐 [Website](https://toer15.github.io/frameforge/)
Click **FrameForge-Setup-x.x.x.exe** under *Assets*. Updates arrive inside the app after that.
On Linux, download the **AppImage** or **.deb** from the same release — see [Linux](#linux).

![FrameForge tuning a PC](images/running.png)

---

## What it does

Pick a goal — **Competitive**, **Best performance**, **Balanced** or **Best graphics** — and flip
**Auto Mode** on. FrameForge scans your PC and applies only the tweaks that fit your hardware:

- Ultimate Performance power plan, Game Mode, game CPU/GPU priority
- **Windows performance mode** in Settings: reduces FrameForge's sensor polling from once a second to once every three seconds and lowers its own Windows sensor helpers' priority. Slow reads cannot overlap. Turn it off to restore standard monitoring; existing tuning and protection choices stay in place. It reduces the app's background load, without promising a lag-free PC.
- Every Steam and Epic game set to run on your fastest graphics card
- Xbox background recording off, raw mouse aim, no pop-ups mid-match (Competitive)
- Chris Titus Tech's Windows Utility tweaks (Standard preset)
- A **Tweaks tab** with 28 switches — reduce input lag, use all CPU cores, keep USB awake, Nagle off and more — each explained, showing its real state, and fully undoable
- A driver checklist for AMD Software / the NVIDIA app made for your goal
- FPS counter with 1% lows, real CPU and GPU temperatures, and an in-game overlay (Ctrl+Shift+F) in four styles that you can customize on the FPS limiter tab
- A **Controller tab** that draws your pad with live buttons, sticks, triggers and motion — plus separate deadzone and cubic aim-curve sliders for each stick, an animated response graph for both curves, a Circle/Cross/Square deadzone selector whose yellow shape on the drawing changes as you pick and slide, separate left/right trigger deadzones with live, controller-labelled preview bars and paired deadzone/pull percentages, and a macro manager with a red/green switch and preset rapid-fire/combo macros
- **Analog LT/RT** on the controller drawing fill and track the exact partial press, with a live percentage on the trigger label and a bright marker that follows the trigger position instead of snapping on or off
- **Fix mode** that fixes problems by itself — in the background, without a click (display refresh rate, reverted tweaks, failed steps, a hot graphics card, missing tools, full drive…). It restarts the PC itself when a fix needs it (with a countdown you can cancel) and finishes afterwards. For what no app can reach it gives exact steps, like the BIOS menu for XMP/EXPO on your motherboard, with a one-click **Restart into BIOS**
- **Virus scan** — Quick, Full and Custom scans with Microsoft Defender's engine, a time estimate and live file count, a **false-positive check** for every detection (real threats vs. false positives, with the reasons), and a results window where you pick Quarantine, Delete or Keep for each one. Plus checks for things malware switches off (real-time protection, exclusions, hosts file, firewall)
- **Windows animations switch** — all Windows animations off for a snappier PC (or all on), kept that way even if another tool changes it
- **AI chat** that knows your PC and what was changed — Claude (your own API key) or free models that run on your PC: pick one and press **Install**, FrameForge sets it up

![FrameForge home — pick a goal, then flip Auto Mode on](images/home.png)

Every change is listed with its exact before → after value, and **Undo all changes** puts your PC back.
FrameForge makes a Windows restore point before it changes anything.

![Fix mode](images/fixmode.png)

![Virus scan results](images/virusscan.png)

## Installing

1. Run the installer. Windows will say **"Windows protected your PC"** because the app isn't
   code-signed yet — click **More info → Run anyway**.
2. Say **Yes** to the administrator prompt. Power plans, GPU scheduling and restore points need it.

## Linux

Every release carries a Linux build next to the Windows installer:

- **Ubuntu / Debian / Linux Mint:** download **FrameForge-Linux-x.x.x-amd64.deb** and install it:
  `sudo apt install ./FrameForge-Linux-x.x.x-amd64.deb`. This is the recommended way — the package sets up
  Chromium’s sandbox, adds FrameForge to your applications menu and makes the window use the native
  Wayland/X11 path.
- **Other distributions:** download **FrameForge-Linux-x.x.x-x86_64.AppImage**, make it executable
  (`chmod +x FrameForge-Linux-x.x.x-x86_64.AppImage`) and run it.

**Linux is a real target, not a demo.** FrameForge reads your actual machine from `sysfs`, `procfs` and
DRM, and its **Linux** page tunes it for gaming:

- **CPU and power:** `performance` governor, `performance` energy-perf bias on Intel and AMD, CPU boost on,
  the ACPI platform profile (when the firmware offers one) and power-profiles-daemon set to performance.
- **1-second hitches:** a dedicated set for the kernel work that can freeze a frame — huge-page defrag set
  to `defer`, less frequent dirty-page writeback, earlier background flushing, no watermark boost, quiet
  proactive compaction, a longer memory-stat interval, lower VFS cache pressure, no automatic NUMA
  migration, no KSM scanning, USB devices kept awake, no request merging or I/O statistics on SSDs, SATA
  links at `max_performance`, and a larger network backlog with no slow-start-after-idle.
- **Kernel and latency:** NMI watchdog off (fewer lockups in fast games), `swappiness` 10 (keeps game memory
  in RAM), `max_map_count` raised for Proton and DXVK, transparent hugepages in `madvise` mode so they are
  never compacted mid-frame.
- **Storage and PCIe:** `none` for NVMe and `mq-deadline` for SATA SSDs/HDDs, AMD GPU DPM on `performance`,
  PCIe ASPM on `performance` (no link-state latency spikes), NVIDIA persistence mode, and BBR + `fq` for
  the network stack.
- **Optimize for gaming checks every setting this PC offers**, not only the ones that look off, and reports
  how many were checked, changed and already right. A **Restart PC** button appears afterwards; the values
  are already live, the restart is for a clean driver/firmware start. While Auto Mode and Settings → Linux →
  “Put the tuning back after a reboot” are on, FrameForge adds a standard `~/.config/autostart` entry so it
  starts hidden after the reboot and re-applies the tuning. Turning either off removes that entry, so
  FrameForge never starts hidden with nothing to do.
- **Restart PC really restarts:** it asks logind for a normal reboot, falls back to `shutdown -r now` and
  `reboot -f`, then one password prompt. If an app holds the shutdown, it offers an explicit **Force
  restart** button rather than killing unsaved work; a forced restart that is accepted but does not happen
  brings the window back after twenty seconds instead of sitting on “Restarting…”.
- **One password prompt** covers a whole batch of kernel and device values (NVIDIA persistence is folded
  into the same script), through `pkexec` or `sudo`; the desktop’s power daemon may use its own permission
  prompt. FrameForge
  writes only under `/sys` and `/proc/sys`, saves every old value first, lists the exact before → after
  change, and **Undo all** puts the machine back. Settings your kernel does not offer are shown as
  unavailable — never guessed or faked. Optional per-device values that refuse (a read-only queue knob, an
  unusual USB controller) are reported without aborting everything that did succeed.
- **Game Booster** finds the game itself through Steam/Proton/UMU app ids and pushes only background apps
  (browsers, launchers, sync clients, indexers, encoders) to `SCHED_IDLE`, nice 19 and idle I/O. Voice
  chat, streaming, music and anti-cheat are never touched; every app’s original CPU priority and
  scheduling policy come back when the game closes, and its I/O class returns to normal best-effort.
- **Cleaner** frees thumbnails, the trash, package caches, `/var/tmp` and old journal logs. Shader caches
  and anything inside a game folder are deliberately kept — deleting them causes stutter.
- **Smoothness card:** checks whether you are on Wayland, shows the real refresh rate, and gives the exact
  KWin/GNOME variable-refresh steps plus the `gamemoderun mangohud %command%` launch line. The app itself
  uses native Wayland, GPU rasterization and zero-copy where the driver supports it.
- **Real hardware and sensors:** CPU model, cores and threads, GPU and VRAM, RAM, resolution, refresh rate
  and chassis from the kernel; live CPU/GPU temperature and load from `hwmon` and `drm`.
- **AI chat on Linux:** if Ollama is installed, FrameForge starts it and downloads models through its API;
  if it is not, it gives the official install command instead of pretending.

The Windows-only pages (Home, Tweaks, Fix, virus scan and the FPS limiter) are hidden on Linux. The Linux
page, Game Booster, cleaner, Controller tab and AI chat are the Linux app. The Controller tab reads a real
pad through the Gamepad API and WebHID. Many Linux desktops have no tray icon, so closing the window quits
FrameForge by default; “Keep running in the tray when closed” in
Settings turns that back on.

The AppImage updates itself from this page in the app; a `.deb` install is updated by installing the
next release’s `.deb`. If an AppImage refuses to start on Ubuntu 24.04 (Chromium’s sandbox is
restricted there), install the `.deb` instead or start the AppImage with `--no-sandbox`.

## ⚠️ Beta

This is an early version. It has been tested in a sample setup but not yet on thousands of real PCs.
The Linux tuning is real and every value it changes is saved before it is written, but distributions and
kernels differ: if a setting is not offered on your machine it is shown as unavailable rather than
forced. If something goes wrong, use **Undo all changes**, or Windows System Restore with the restore
point "FrameForge - before optimizing". Chris Titus tweaks are undone with his tool's own Undo button
(Fix mode → Open Chris Titus tool).

For developers: see [DEVELOPING.md](DEVELOPING.md).

Found a bug? [Open an issue](https://github.com/toer15/frameforge/issues) or tell TwicyTom on Discord.
