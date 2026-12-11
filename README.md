Batman Theme (Batman Edition)
=============================

A BetterDiscord desktop theme plugin - a Batman Edition derivative of Dat Theme
4.2.1-beta.17. Charcoal near-black surfaces, silver accents, a hosted Batman/moon wallpaper,
and automatic time-locked Catwoman and Joker windows that run on their own at night.

Version: 4.2.1-beta.17.batman.4
Plugin file name: dat-theme-batman.plugin.js
Install path: %APPDATA%\BetterDiscord\plugins\dat-theme-batman.plugin.js
Settings are stored next to the plugin in %APPDATA%\BetterDiscord\plugins\Dat Theme.config.json

FEATURES
--------
* Batman preset (dark, moon-silver accent) with the Batman/moon WebP hosted separately.
* Time-locked Catwoman window (00:00-01:00 local time) and Joker window (02:00-03:00).
  Both are hard-locked: while a window is active it overrides manual, system and scheduled
  appearance as well as any per-server or per-DM assignment, and it releases automatically.
  The windows cannot be edited, disabled, picked manually or pinned to a channel.
  If a daylight-saving change skips the hour a window starts in, the window runs at the first
  valid local hour instead (for example 03:00-04:00) and keeps its full length.
* Bat-signal flash and cape-sweep transition effects when a window opens
  (reduced-motion and performance-mode aware, cleaned up on teardown).
* Short synthesized theme sounds (joker, catwoman, bat-signal, Alfred) with a volume slider,
  a mute toggle and a configurable mute shortcut (default Ctrl+Shift+M). No audio bytes
  are embedded.
* Alfred-style notices for this plugin's own messages only, with the hosted Alfred portrait.
  Discord's own notifications are never intercepted, and the setting can be turned off to go
  back to standard toasts.
* Everything the original theme had: automatic appearance modes (manual / system / scheduled),
  per-context profile assignments, custom wallpapers with a strict HTTPS/DNS/image policy,
  profile share codes, preset command palette, backup/restore and safe mode.

QUICK START
-----------
1. Copy `release/dat-theme-batman.plugin.js` into your BetterDiscord `plugins` folder.
2. Open Discord, then open the theme settings with Alt+Shift+T (Mac: Option+Shift+T).
3. Pick the Batman preset, and use "Preview Catwoman (6s)" / "Preview Joker (6s)" to see the
   locked modes without waiting for midnight.
4. Leave Discord running across the window you want to see - the switch is automatic.

Shortcuts
---------
Alt+Shift+T          open settings (reassignable)
Ctrl+Alt+Shift+D     toggle the theme on/off
Ctrl+Shift+M         mute/unmute theme sounds (reassignable in settings)
Ctrl+Shift+F12      emergency safe mode
Ctrl+Shift+P         preset command palette (optional)

REPOSITORY LAYOUT
-----------------
src/dat-theme-batman.js      the plugin (single file, no build step)
release/                     deployable plugin file + release notes
docs/batmanplan.txt          the original plan, the status note and Phase 9 (this release)
assets/                      where the Joker and Alfred artwork goes (see ASSETS.md)
baseline/                    the untouched beta.17 intermediate the Batman Edition was derived from
tests/                       the verification suite (see below)

VERIFICATION
------------
tests/static_checks.py        static contract checks (run from an LF checkout, PYTHONUTF8=1)
tests/asset_tests.py          local artwork checks; --live checks all five runtime image URLs
tests/lifecycle_tests.py      disable/re-enable wallpaper race, in real Chromium
tests/locked_window_boundary_tests.py timer-driven Catwoman/Joker boundary checks in real Chromium
tests/cancellation_tests.py   request/decode cancellation and timer release
tests/profile_cancel_tests.py profile switches, pagehide and teardown
tests/run_matrix.py           wallpaper source matrix and offline fallback
tests/viewport_check.py       wallpaper sizing and settings contrast at several viewports
tests/perf_budget.py          cold-Chromium batman.3 vs current startup, paint, idle and heap gate

The latest integrated run from tests/run_all.sh is in tests/results/ (see SUMMARY.txt,
PERF_BUDGET.txt and the LIVE_*.txt evidence files). The older Windows verification is in
tests/results/local-run-2026-12-08/.

HOSTED ARTWORK
-------------
The Joker wallpaper and Alfred portrait are committed under `assets/` and published from this
repository, so the exact URLs used by the plugin resolve without another plugin update. The
asset test checks both local files and, with `--live`, the production URLs. See
`assets/ASSETS.md` for filenames, dimensions, hashes, and replacement steps.

Catwoman is palette-only by design: there is no Catwoman artwork, so the 00:00-01:00 window uses
the same built-in dark background as Midnight and only the black/copper palette changes.

ATTRIBUTION
-----------
Batman Theme is an unofficial derivative of Dat Theme 4.2.1-beta.17 by the Dat Theme author.
