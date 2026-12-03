<!-- FrameForge — instructions for coding agents. -->
# FrameForge — agent notes

## Releasing: after every change to the app

The owner wants the release shipped, not just the code. After any change that ships to users:

1. Raise the version in `package.json` and `package-lock.json`:
   `npm version <x.y.z> --no-git-tag-version`
2. Put what's new at the **top** of `release-notes.md`, above `## Previous release`. Keep the old entries.
3. Run the checks that cover the change: `node --check` on edited JS, plus the relevant
   `node --test tests/<name>.test.js` files (the whole non-UI suite is a good default). For anything on
   the Linux side also run `node --test tests/linux.test.js tests/renderer-dom.test.js`; those tests build
   a sandboxed `/sys` and `/proc` and never touch the machine they run on.
4. Commit everything and `git push origin main`.
5. The `Release` GitHub Actions workflow builds the NSIS installer on `windows-latest` and the AppImage
   and `.deb` on `ubuntu-latest`, then publishes them to one GitHub release. It only runs when
   `package.json` changed on `main`; its assets are `FrameForge-Setup-<version>.exe`, `latest.yml` and the
   blockmap from Windows, plus `FrameForge-Linux-<version>-x86_64.AppImage`, `FrameForge-Linux-<version>-amd64.deb`
   and `latest-linux.yml` from Linux.
6. Watch it with `gh run list --workflow=release.yml` / `gh run watch <run-id>`, then confirm the release and
   assets with `gh release view v<version> --repo toer15/frameforge`.

The in-app updater reads that GitHub release, so the release is what makes existing installs see the update.
Never leave a shipped change committed but unreleased.

## Tests

- Versions that matter for the release: the workflow runs the Game Booster, Fix Mode, sensor, overlay and
  gamewatch tests on a real Windows runner before building, and `tests/linux.test.js` plus
  `tests/renderer-dom.test.js` on a real Ubuntu runner.
- Linux: the engine (`src/linux.js`) is tested against a temporary `/sys` and `/proc` tree with a real
  `/bin/sh`, so the write whitelist, one-prompt batching, the 27-setting catalog (including the
  1-second-hitch set), optional per-device refusals, backup/undo, restart ordering, autostart gating,
  game detection and the cache cleaner are
  all exercised without changing the host. `tests/renderer-dom.test.js` checks that every element the UI
  reaches for exists and that Windows-only pages stay hidden on Linux; the Restart PC action is checked
  there and in the packaged-window smoke test. The smoke test also checks that a fresh install with Auto
  Mode off leaves no hidden sign-in entry; the entry is managed from Auto Mode and has no separate switch.
- The packaged Linux app is smoke-tested under Xvfb: `build/linux-smoke.js` asks the real window whether
  it is in Linux mode, showing the Linux page with the Windows pages hidden. `build/linux-hidden-smoke.js`
  launches the packaged AppImage with a deliberately stale autostart entry and `--hidden`, then requires it
  to exit on its own and remove the entry when Auto Mode is off.
- Demo mode: `FRAMEFORGE_DEMO=1 npm start`; it needs the Electron binary from `npm ci` (do not use
  `--ignore-scripts` for a build).
