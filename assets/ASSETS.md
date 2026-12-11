Batman Theme - asset manifest
=============================

The plugin never embeds image bytes. Every wallpaper, overlay and portrait is loaded over
HTTPS from a separate repository, so the images can be replaced without shipping a new
plugin build.

WHERE EACH ASSET LIVES
----------------------
| Asset                         | Repository / path                                                       | Status on 2026-12-10 |
|-------------------------------|-------------------------------------------------------------------------|----------------------|
| batman-moon.webp              | vk56de2019tt-create/discord-bg @ d4d028b5 (commit-pinned URL)           | present (11,644 B)  |
| desktop.jpeg                  | vk56de2019tt-create/discord-bg @ main                                    | present (510,848 B) |
| bat-signal-flash-16x9.svg     | vk56de2019tt-create/discord-bg @ main                                    | present (4,261 B)   |
| joker-gotham-cinematic.webp   | vk56de2019tt-create/batman-theme @ main, assets/                         | present (49,440 B)  |
| catwoman-gotham-cinematic.webp| vk56de2019tt-create/batman-theme @ main, assets/                         | not used by batman.4 |
| alfred-pennyworth-comic-portrait.webp | vk56de2019tt-create/batman-theme @ main, assets/                  | present (46,492 B)  |

HOW THE PLUGIN REFERENCES THEM
------------------------------
`src/dat-theme-batman.js`, near the top of the file:

    const BATMAN_WALLPAPER_URL   = '.../discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp';
    const LEGACY_LIGHT_WALLPAPER_URL = '.../discord-bg/main/desktop.jpeg';
    const BAT_SIGNAL_URL         = '.../discord-bg/main/bat-signal-flash-16x9.svg';
    const JOKER_WALLPAPER_URL    = '.../batman-theme/main/assets/joker-gotham-cinematic.webp';
    const CATWOMAN_WALLPAPER_URL = '.../batman-theme/main/assets/catwoman-gotham-cinematic.webp';
    const ALFRED_PORTRAIT_URL    = '.../batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp';

The Batman wallpaper is pinned to a full commit SHA so the displayed image cannot change
without a plugin update. The Joker wallpaper and Alfred portrait are published from `main`.
The current batman.4 branch no longer requests Catwoman artwork; Catwoman is palette-only.

PUBLISHING OR REPLACING THE FILES
--------------------------------
The Joker wallpaper and Alfred portrait are committed under `assets/` and published from `main`.
To replace either image later, keep the exact filenames above, commit the changed file to
`main`, and verify both production URLs:

       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/joker-gotham-cinematic.webp
       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp

No plugin update is needed because the plugin references these stable filenames.

ALTERNATIVE LOCATION
--------------------
If you would rather publish the two files in the `discord-bg` repository instead, push
them there under the same names and change the two constants above to
`https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/<file>`. That is a
one-line change per asset and needs a plugin update, which is why the theme repository is
the default.

WHAT HAPPENS WHILE A FILE IS MISSING
------------------------------------
* Missing Joker wallpaper: the request fails, the wallpaper loader keeps the previous
  image in place and the theme itself (palette, lock, effects, sound) still works.
* Missing Alfred portrait: the `<img>` element fires `error` and hides itself; the Alfred
  notice card still appears with its title, message and dismiss button.
* No crash, no console error spam, no broken layout.

IMAGE REQUIREMENTS ENFORCED BY THE LOADER
------------------------------------------
* HTTPS only, public hostnames only (no IP literals, no local/reserved names, no nonstandard
  ports), up to three individually verified redirects, no cookies and no referrer headers.
* Max 8 MiB per download, 15-second total limit, dimensions limited to 8,192 px per side and
  16 megapixels.
* Static PNG, single-frame GIF, non-animated WebP, BMP, JPEG and eligible AVIF. Animated
  PNG/APNG, multi-frame GIF, animated WebP and AVIF sequences are rejected.
* The Alfred portrait is used as a small square thumbnail, so a roughly square crop works best.
  The Joker wallpaper should be large enough to look good at 3440x1440.
