# FrameForge

**Automatic gaming performance for Windows 10/11 — AMD, NVIDIA and Intel.**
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
  Chromium’s sandbox and adds FrameForge to your applications menu.
- **Other distributions:** download **FrameForge-Linux-x.x.x-x86_64.AppImage**, make it executable
  (`chmod +x FrameForge-Linux-x.x.x-x86_64.AppImage`) and run it.

On Linux FrameForge opens in demo mode: the whole app runs — Home, Tweaks, the Controller tab, the FPS
limiter, Cleaner, Virus scan and the AI chat — but the Windows tuning, scans and overlays are shown as a
demo and do not change your Linux PC. Demo mode also uses FrameForge’s sample PC (a Ryzen 7 7800X3D and
a Radeon RX 7900 XT) and sample temperatures and FPS, so Home and the AI chat are not describing your
Linux machine. The Controller tab reads a real pad through the Gamepad API and WebHID. Many Linux
desktops have no tray icon, so closing the window quits FrameForge by default; “Keep running in the tray
when closed” in Settings turns that back on.

The AppImage updates itself from this page in the app; a `.deb` install is updated by installing the
next release’s `.deb`. If an AppImage refuses to start on Ubuntu 24.04 (Chromium’s sandbox is
restricted there), install the `.deb` instead or start the AppImage with `--no-sandbox`.

## ⚠️ Beta

This is an early version. It has been tested in a sample setup but not yet on many real PCs. The Linux
build runs the app in demo mode and is meant for trying FrameForge, not for tuning a Linux PC.
If something goes wrong, use **Undo all changes**, or Windows System Restore with the restore point
"FrameForge - before optimizing". Chris Titus tweaks are undone with his tool's own Undo button
(Fix mode → Open Chris Titus tool).

For developers: see [DEVELOPING.md](DEVELOPING.md).

Found a bug? [Open an issue](https://github.com/toer15/frameforge/issues) or tell TwicyTom on Discord.
