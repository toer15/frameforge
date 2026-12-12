**FrameForge 1.24.0: Windows only**

- **Linux support is gone.** The Linux page, tuning engine, sensors, helpers, build files and AppImage/.deb packaging have been removed. FrameForge is a Windows 10/11 app only, and the release page now contains just the Windows installer and its update files.
- **Existing Windows installs are unchanged.** The cleaner, virus scan with its false-positive check, live FPS tab, RTSS limiter, controller tab, AI chat and Auto Mode work exactly as in 1.23.0.
- Windows users update normally from 1.23.0. Linux copies have no 1.24.0 build and will not update.

## Previous release
**FrameForge 1.23.0: a sharper virus check and a truly live FPS limiter**

- **Virus check:** the quick check now looks first where malware actually runs — running programs, startup, browser add-ons, Downloads, Desktop, Temp, AppData, your own program folders and loose files on each drive — and runs Defender’s memory and startup check while it counts files. The full check still reads every file on every drive, but counts drives at the same time and runs Defender’s own quick check alongside the file scan, so it finishes sooner without skipping anything.
- **Real viruses versus false alarms:** signed and known-good files, and Defender’s generic heuristic hits, are marked **False alarm**. Unsigned files in risky folders stay **Real virus**. Defender “Unwanted” programs are labelled **Not a virus** and are kept by default. Unclear cases say **Check this**, and every result shows Microsoft’s own severity rating. Failed and skipped files are counted honestly instead of being hidden.
- **FPS counter:** a game that presents through more than one swapchain is no longer added together, so the number is the real frame rate, not an inflated one. Home and the overlay still update four times a second, and a missing-administrator-rights message now explains a blank counter instead of blaming the engine.
- **FPS tab is live:** it now shows current FPS, 1% low, frame time, GPU and CPU temperatures and loads, video memory, power/fan readings, the game name, your cap and a live FPS graph — the same readings as the overlay, updating in real time.
- **Limiter:** FrameForge now notices when RTSS learns a new game profile and re-applies the cap without waiting for a manual apply, checks again as soon as a game starts, and warns you if a game keeps running above your cap for ten seconds (RTSS is not hooked into it — try borderless mode or restart the game).
- This release focuses on Windows. The Linux work from 1.20–1.22 stays as shipped.

## Previous release
**FrameForge 1.22.1: Auto Mode owns the sign-in entry, and Restart PC really restarts**

- **Fixed in 1.22.1: Linux autostart actually runs.** The 1.22.0 build treated Linux as the Windows demo path when syncing the sign-in entry, so the entry was never installed or removed. It now uses the real Linux path. The hidden-launch smoke test caught this before the Linux assets were published.
- **The hidden sign-in entry now exists only while Auto Mode has tuning to put back.** Auto Mode must be on and “Put the tuning back after a reboot” must be on. Turning either off (or pressing Undo all) removes `~/.config/autostart/frameforge.desktop`; a stale entry left by an old build is checked before a hidden window is created, and cleaned up at the next start. FrameForge no longer starts hidden with nothing to do.
- **Restart PC now goes all the way through.** It asks logind for a normal reboot first, then tries `shutdown -r now`, `reboot -f`, and one password prompt through pkexec or sudo. If an app is holding the shutdown, FrameForge says so and offers an explicit **Force restart** button — it does not kill unsaved work on its own. If the PC is still running twenty seconds after a forced restart, the window comes back with the reason instead of sitting on “Restarting…” forever. Every command has a timeout, so a dismissed or hidden password dialog cannot freeze the page, and the modal tells you to approve the prompt if Linux asks.
- **The tuning comes back after the restart.** Auto Mode stays on across a reboot; with “Put the tuning back after a reboot” also on, the hidden entry opens FrameForge at sign-in and re-applies the saved tuning. There is no separate autostart switch to leave on by mistake.
- **All of it stays reversible.** One password prompt for the batch, every old value saved, exact before → after in the change list, and **Undo all** restores the old values.
- **Verified on Linux in CI:** restart ordering and the explicit force path, autostart gating, the real engine against a sandboxed `/sys` and `/proc`, the renderer boot, and the packaged AppImage and `.deb` under Xvfb — including a stale entry that cannot start a hidden window and a fresh install that leaves no sign-in entry.
- **Downloads:** **FrameForge-Linux-1.22.1-x86_64.AppImage** and **FrameForge-Linux-1.22.1-amd64.deb** are on this release page. Windows is unchanged.

## Previous release

**FrameForge 1.21.0: every Linux setting, and the 1-second hitches**

- **Optimize for gaming now really applies everything.** It no longer skips the run when the values already look right: it checks and re-applies **every setting this Linux PC offers**, reads each value back, and tells you how many were checked, changed and already correct. If your PC offers 23 settings and all 23 are already in place, it says so instead of doing nothing.
- **13 new Linux tweaks aimed at the one-second hitches.** A new **1-second hitches** section at the top of the Linux page covers the kernel work that can freeze a frame: synchronous huge-page defrag, aggressive dirty-page writeback, dirty-memory limits, watermark boosting, background memory compaction, the memory-stat interval, VFS cache pressure, automatic NUMA migration, KSM scanning, USB autosuspend, SSD queue overhead, SATA link power saving, and a larger network backlog with no slow-start-after-idle.
- **Built to finish, not to abort on one device.** Extra drives, USB devices and SATA hosts that refuse a value are reported as optional refusals; everything that did change is still recorded and undoable, and the run can still finish.
- **A Restart PC button appears after Optimize.** It uses Linux’s own restart path (logind, then one administrator fallback), shows a countdown you can cancel, and the page explains that the values are already live — the restart is for a clean driver/firmware start.
- **The tuning comes back after the restart.** A standard `~/.config/autostart` entry (on by default, switch it off in Settings → Linux) starts FrameForge hidden when you sign in and re-applies Auto Mode, so a reboot does not leave the kernel at its defaults while you game. The entry is removed when you turn the switch off, and FrameForge never deletes an autostart file it did not write.
- **Honest about limits:** these settings remove hitches caused by the kernel. They cannot fix shader-compilation stutter, a game’s own bug or a broken driver; the Smoothness card covers what an app cannot change.
- **All of it stays reversible.** One password prompt for the batch, every old value saved, exact before → after in the change list, and **Undo all** restores the old values. A refused value is never counted as applied.
- **Verified on Linux in CI:** 27-setting catalog, one-prompt apply, optional-refusal handling, restart routing, the real engine against a sandboxed `/sys` and `/proc`, the renderer boot, and the packaged AppImage and `.deb` under Xvfb.
- **Downloads:** **FrameForge-Linux-1.21.0-x86_64.AppImage** and **FrameForge-Linux-1.21.0-amd64.deb** are on this release page. Windows is unchanged.

## Previous release

**FrameForge 1.20.0: real Linux gaming tuning**

- **Linux is now a real target, not demo mode.** The new **Linux** page reads your actual machine from `sysfs`, `procfs` and DRM and changes it for gaming — the Windows tuning, scan and overlay pages are hidden there instead of pretending. The 1.19 Linux build was a preview; this one tunes the PC.
- **What it sets:** `performance` CPU governor and energy-perf bias (Intel and AMD), CPU boost on, the ACPI platform profile and power-profiles-daemon set to performance, NMI watchdog off, `swappiness` 10, `max_map_count` raised for Proton/DXVK, transparent hugepages in `madvise` mode, `none` for NVMe and `mq-deadline` for SATA drives, AMD GPU DPM on `high`, PCIe ASPM on `performance`, NVIDIA persistence mode, and BBR + `fq` for the network stack.
- **One password prompt per batch** of kernel and device values through `pkexec` or `sudo` — NVIDIA persistence is folded into the same script, and the desktop’s power daemon may use its own permission prompt. FrameForge writes only under `/sys` and `/proc/sys`, saves every old value before writing, lists the exact before → after change, and **Undo all** restores them exactly. A value the kernel or a tool refuses is reported, never counted as success; a setting your kernel does not offer is shown as unavailable instead of guessed.
- **Real Linux Game Booster.** It finds the game itself through `SteamAppId`, `SteamGameId`, `GAMEID` and `UMU_ID` in the process environment — including Proton and UMU titles — and pushes only background apps (browsers, launchers, sync clients, indexers, encoders) to `SCHED_IDLE`, nice 19 and idle I/O. Voice chat, streaming, music players and anti-cheat are never touched, and every app’s original CPU priority and scheduling policy come back when the game closes (I/O returns to normal best-effort).
- **Cleaner on Linux** frees thumbnails, the trash, package caches, `/var/tmp` and old journal logs, and deliberately keeps shader caches and anything inside a game folder — deleting shader caches causes stutter.
- **A Smoothness card** for the things an app cannot change: whether you are on Wayland, your real refresh rate, the exact KWin/GNOME variable-refresh steps, and the `gamemoderun mangohud %command%` Steam launch line. FrameForge itself now uses native Wayland, GPU rasterization and zero-copy where the driver supports them.
- **Real hardware and sensors on Linux:** CPU model, cores and threads, GPU and VRAM, RAM, resolution, refresh rate and laptop/desktop from the kernel; live CPU/GPU temperature and load from `hwmon` and `drm`.
- **AI chat on Linux:** an installed Ollama is found, started and used for model downloads through its API. If it is not installed, FrameForge gives the official install command instead of faking an install.
- **Tests in CI:** a new Ubuntu job runs the Linux engine against a sandboxed `/sys` and `/proc` tree (write whitelist, one-prompt batching, backup/undo, refused writes, game detection, cleaner) and checks that every page element exists and Windows-only pages stay hidden. The packaged AppImage and `.deb` are smoke-tested under Xvfb, including that the window really opens in Linux mode with the Linux page showing.
- **Downloads:** **FrameForge-Linux-1.20.0-x86_64.AppImage** and **FrameForge-Linux-1.20.0-amd64.deb** are on this release page. The AppImage updates itself in the app; the `.deb` is updated by installing the next release.
- **Windows is unchanged** in this release.

## Previous release

**FrameForge 1.19.0: FrameForge on Linux**

- FrameForge now ships a Linux build beside the Windows installer: **FrameForge-Linux-1.19.0-x86_64.AppImage** and **FrameForge-Linux-1.19.0-amd64.deb** (Ubuntu/Debian) are on this release page.
- The Linux build opens the full app — Home, Tweaks, Controller, FPS limiter, Cleaner, Virus scan and the AI chat. It runs in demo mode: the Windows tuning, scans and overlays are shown but do not change your Linux PC, and Home shows FrameForge’s sample PC (Ryzen 7 7800X3D / Radeon RX 7900 XT) with simulated temperatures and FPS instead of your own hardware.
- The Controller tab works with a real pad on Linux through the Gamepad API and WebHID.
- Closing the window quits FrameForge on Linux by default, because many Linux desktops show no tray icon. “Keep running in the tray when closed” in Settings turns it back on.
- On Windows the only change: with “Keep running in the tray when closed” switched off, closing the window now quits FrameForge instead of leaving it running in the background.

## Previous release

**FrameForge 1.18.0: live FPS everywhere, hardware that always detects right**

- The FPS counter now shows live FPS in lobbies, menus and loading screens as well as in matches. It no longer waits for a match to be recognised as “a game”: every app that presents frames is measured.
- The game you are actually playing wins over browsers, Steam/Epic/EA/Ubisoft/Battle.net launchers and Discord, and a live app beats one that stopped drawing — alt-tabbing no longer freezes the counter on old numbers.
- The last real reading is held for five seconds across a lobby → match switch or a loading screen, marked “last reading” on Home; after that the counter shows a dash instead of a stale number.
- PresentMon is restarted by FrameForge if it exits, instead of leaving FPS blank until the app is restarted.
- Hardware detection was rebuilt on Windows’ own WMI: CPU, every graphics chip, 64-bit VRAM, display resolution and current refresh rate, RAM type/speed/sticks, Windows release and motherboard, in about 1.5 seconds instead of ten. Dedicated cards are never mistaken for integrated graphics, and PCs where the old sensor library returned no graphics or display data now still show their full rig.
- CPU and GPU names are cleaned of ®/™ clutter, and the FPS limiter recommendation uses the real current refresh rate.

## Previous release

**FrameForge 1.17.9: lower background overhead**

- Frame timing now trims old samples without shifting the full frame array, and refreshes the 1% low once per second while live FPS stays at four updates per second.
- The Home screen pauses its periodic Fix-list refresh while FrameForge is unfocused, then refreshes as soon as it regains focus.

## Previous release

**FrameForge 1.17.8: keep the driver app closed before restart**

- Auto Mode skips opening AMD Software, the NVIDIA app or Intel Graphics Software while a PC restart is pending. You can open it manually after restarting.

## Previous release

**FrameForge 1.17.7: restart control at the top**

- Moved **Restart PC to finish** into the Home screen’s top Auto Mode card, beneath its status, so it appears where the restart action is needed.

## Previous release

**FrameForge 1.17.6: clearer FPS stability status**

- The red FPS stability status now says “Not consistent.”

## Previous release

**FrameForge 1.17.5: FPS stability switch**

- Added a direct FPS stability graph switch to the FPS limiter tab. It stays in sync with the overlay’s “What it shows” option.

## Previous release

**FrameForge 1.17.4: live FPS stability**

- Added an optional FPS stability box to the overlay. Turn it on or off with the **FPS stability** chip under FPS limiter → What it shows → Frames.
- Its live trace compares current FPS with the recent baseline. It stays green within 5% (or 3 FPS) and turns red when FPS shifts beyond that range.

## Previous release

**FrameForge 1.17.2: fix blank live FPS**

- The FPS reader now normalizes PresentMon CSV headers before parsing, including UTF-8 markers, quotes and whitespace.
- This prevents valid game-frame samples from being dropped, leaving a dash instead of the measured FPS.
