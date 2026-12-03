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
